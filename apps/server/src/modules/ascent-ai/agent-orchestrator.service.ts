import crypto from 'crypto';
import { config } from '../../config';
import { getCandlesWithLiveFallback } from '../market/market.service';
import { buildAiMarketSummary } from '../ai/ai-intelligence.service';
import { sharedOllamaProvider, OllamaUnavailableError } from '../ai/providers/ollama.provider';
import { OllamaChatMessage, OllamaStreamEvent } from '../ai/providers/ollama.types';
import { sanitizeUntrustedContextText, validateAiOutputText } from '../ai/providers/ai-response-validator';
import { runBreakoutScan } from '../breakout/breakout-scanner.service';
import { buildOrderFlowSnapshot } from '../orderflow/orderflow-scanner.service';
import { getRiskDashboardSnapshot, activateKillSwitch, deactivateKillSwitch, submitPaperOrder } from '../risk-paper/paper-trading.service';
import { validateTradeProposal } from '../risk-paper/risk-manager.service';
import { AssetClassTab } from '../orderflow/orderflow.types';
import {
  AgentToolCallAudit,
  AscentAgentSettings,
  AscentAgentTask,
  AscentAgentType,
  AscentAIDecision
} from './ascent-ai.types';
import { AscentAiPersistence } from './agent-persistence.service';
import { AGENT_PROFILES, ASCENTAI_CORE_SYSTEM_PROMPT } from './agent-registry.service';
import { getWorkingMemory, searchHybridKnowledge, setWorkingMemory } from './agent-memory.service';
import { executeValidatedToolCall, getOllamaToolsForAgent } from './tools/agent-tool-registry';
import { championFor, recordFeatureSnapshotAndSetup, runRemotePrediction } from './learning-pipeline.service';

const automationTimers = new Map<string, NodeJS.Timeout>();
let cachedOpportunities: AscentAIDecision[] = [];

function detectAssetClass(symbol: string): AssetClassTab {
  const s = symbol.toUpperCase();
  if (s.includes('USDT') || s.includes('BTC') || s.includes('ETH') || s.includes('SOL')) return 'crypto';
  if (s.startsWith('FX:') || s.includes('XAU') || s.includes('EURUSD') || s.includes('GBPUSD') || s.includes('USDJPY')) return 'forex';
  return 'indian';
}

export async function analyzeInstrumentDecision(params: {
  tenantId: string;
  userId: string;
  instrument: string;
  timeframe: string;
  useOllama?: boolean;
}): Promise<AscentAIDecision> {
  const assetClass = detectAssetClass(params.instrument);
  const tf = params.timeframe || '15m';
  const workKey = `decision:${params.tenantId}:${params.instrument}:${tf}`;
  const cached = getWorkingMemory<AscentAIDecision>(workKey);
  if (cached && params.useOllama === false) return cached;

  const summary = await buildAiMarketSummary(params.instrument, tf, [tf, '1h', '1D']);
  const candlesRes = await getCandlesWithLiveFallback(params.instrument, tf, 120);
  const candles = candlesRes.candles;
  const lastCandle = candles[candles.length - 1];
  const lastClose = lastCandle?.close ?? 0;

  // Deterministic scan on matching breakout setups
  const scan = await runBreakoutScan({
    assetClass,
    timeframe: (['1m', '5m', '15m', '30m', '1h', '4h'].includes(tf) ? tf : '15m') as any,
    search: params.instrument.replace(/^NSE:|^FX:/, '')
  }).catch(() => null);
  const bestSetup = scan?.setups.find(s => s.symbol === params.instrument) ?? scan?.setups[0] ?? null;

  // Trained ML prediction ONLY if an approved Champion model exists (zero fake probabilities)
  const champion = championFor('AscentAI-Breakout', params.instrument, tf);
  let probability: number | null = null;
  let modelVersion: string | null = null;
  let calibrationStatus = 'UNAVAILABLE (no trained Champion model)';
  if (champion && candlesRes.dataSource !== 'SYNTHETIC' && candles.length >= 25) {
    const pred = await runRemotePrediction(champion, candles);
    if (pred) {
      probability = pred.probability;
      modelVersion = champion.version;
      calibrationStatus = pred.calibrationStatus;
    }
  }

  const missingData: string[] = [];
  if (candles.length < 30) missingData.push(`Insufficient historical bars (${candles.length} < 30)`);
  if (assetClass === 'forex') missingData.push('Spot Forex lacks centralized exchange volume; tick-activity proxy disclosed');
  missingData.push('L2 order-book depth unavailable from public OHLC feeds');

  const supportingEvidence: string[] = [
    `Regime: ${summary.regime.regime} (${summary.regime.confidenceScore}/100 alignment)`,
    `HTF: ${summary.higherTimeframeTrend}`,
    `Confluence: ${summary.confluence.totalScore}/100 (${summary.confluence.directionalBias})`
  ];
  if (bestSetup) {
    supportingEvidence.push(`Breakout ${bestSetup.strategyId} (${bestSetup.entryState}) score ${bestSetup.setupScore}/100`);
  }

  const conflictingEvidence: string[] = [...summary.regime.conflictingEvidence];
  if (bestSetup) conflictingEvidence.push(...bestSetup.conflictingEvidence);

  // Determine conservative action & entry/stop/targets from deterministic tools only
  let action: AscentAIDecision['action'] = 'NO_TRADE';
  let entryPrice: number | null = null;
  let stopLoss: number | null = null;
  let targets: number[] = [];
  let riskStatus: AscentAIDecision['riskStatus'] = 'NOT_EVALUATED';
  const rejectionReasons: string[] = [];

  if (summary.dataStatus !== 'OK' || !lastCandle || lastClose <= 0) {
    action = 'NO_TRADE';
    rejectionReasons.push(`Data status is ${summary.dataStatus}; refusing speculative trade decision`);
  } else if (bestSetup) {
    entryPrice = Number(lastClose.toFixed(4));
    stopLoss = bestSetup.exitPlan.stopLoss;
    targets = [bestSetup.exitPlan.target1, bestSetup.exitPlan.target2, bestSetup.exitPlan.target3].filter(v => Number.isFinite(v));

    const dash = getRiskDashboardSnapshot();
    const riskEval = validateTradeProposal({
      account: dash.account,
      proposal: {
        instrument: params.instrument,
        direction: bestSetup.direction === 'BEARISH' ? 'SHORT' : 'LONG',
        orderType: 'MARKET',
        entryPrice,
        stopLoss,
        takeProfit: targets[0] ?? entryPrice * 1.02,
        sizingMode: 'PERCENT_EQUITY',
        source: 'STRATEGY',
        strategyId: bestSetup.strategyId,
        priceTimestamp: Date.now()
      },
      config: dash.config,
      openPositions: dash.openPositions,
      pendingOrders: dash.pendingOrders,
      killSwitch: dash.killSwitch
    });

    riskStatus = riskEval.status;
    if (riskEval.status === 'REJECTED') {
      action = 'NO_TRADE';
      rejectionReasons.push(...riskEval.reasons);
    } else if (
      bestSetup.entryState === 'BREAKOUT_CONFIRMED' ||
      bestSetup.entryState === 'RETEST_CONFIRMED' ||
      bestSetup.entryState === 'ENTRY_READY'
    ) {
      action = bestSetup.direction === 'BEARISH' ? 'PAPER_SHORT_CANDIDATE' : 'PAPER_LONG_CANDIDATE';
    } else if (bestSetup.entryState === 'APPROACHING_LEVEL' || bestSetup.entryState === 'WAITING_FOR_CONFIRMATION' || bestSetup.entryState === 'WAITING_FOR_RETEST') {
      action = 'WAIT_FOR_CONFIRMATION';
    } else {
      action = 'WATCH';
    }
  } else {
    action = summary.regime.regime.includes('Uncertain') || summary.regime.regime.includes('Sideways') ? 'NO_TRADE' : 'WATCH';
    rejectionReasons.push('No qualifying confirmed setup met threshold; NO_TRADE / WATCH posture');
  }

  let explanation = `${params.instrument} (${tf}): Regime=${summary.regime.regime}, HTF=${summary.higherTimeframeTrend}, Action=${action}, Risk=${riskStatus}. ${rejectionReasons.join('; ')}`.trim();

  if (params.useOllama !== false) {
    try {
      const llm = await sharedOllamaProvider.chat({
        think: false,
        maxTokens: 220,
        dedupKey: `explain:${params.instrument}:${tf}:${action}:${bestSetup?.setupScore ?? 0}`,
        messages: [
          {
            role: 'system',
            content: `${ASCENTAI_CORE_SYSTEM_PROMPT}\nSummarize ONLY the supplied verified metrics in 2-3 crisp sentences.`
          },
          {
            role: 'user',
            content: JSON.stringify({
              instrument: params.instrument,
              timeframe: tf,
              action,
              marketRegime: summary.regime.regime,
              confluenceScore: summary.confluence.totalScore,
              setupScore: bestSetup?.setupScore ?? null,
              mlProbability: probability,
              entryPrice,
              stopLoss,
              targets,
              riskStatus,
              rejectionReasons,
              missingData
            })
          }
        ]
      });
      const v = validateAiOutputText(llm.content);
      if (v.valid) explanation = v.cleaned;
    } catch {
      explanation = `${explanation} [Local Ollama unavailable — quantitative engine metrics preserved without AI synthesis.]`;
    }
  }

  const decision: AscentAIDecision = {
    decisionId: `dec_${crypto.randomUUID().slice(0, 10)}`,
    instrument: params.instrument,
    assetClass,
    timeframe: tf,
    evaluatedAt: new Date().toISOString(),
    marketRegime: summary.regime.regime,
    strategyId: bestSetup?.strategyId ?? null,
    strategyVersion: 'v1.0.0',
    action,
    setupScore: bestSetup?.setupScore ?? null,
    prediction: {
      probability,
      outcomeDefinition: probability !== null ? `Breakout outcome over ${champion?.training?.horizonBars ?? 12} bars` : null,
      modelVersion,
      calibrationStatus
    },
    supportingEvidence,
    conflictingEvidence,
    missingData,
    entryPrice,
    stopLoss,
    targets,
    riskStatus,
    rejectionReasons,
    dataQuality: `${summary.dataStatus} (${candlesRes.source})`,
    sourceReferences: [`market:${candlesRes.source}`, 'quant-indicators', 'risk-manager', ...(bestSetup ? [`breakout:${bestSetup.strategyId}`] : [])],
    explanation
  };

  AscentAiPersistence.saveDecision(decision, params.tenantId, params.userId);
  setWorkingMemory(workKey, decision, 60_000);

  if (bestSetup) {
    await recordFeatureSnapshotAndSetup({
      tenantId: params.tenantId,
      userId: params.userId,
      instrument: params.instrument,
      assetClass,
      timeframe: tf,
      strategyId: bestSetup.strategyId,
      strategyVersion: 'v1.0.0',
      entryPrice: entryPrice ?? undefined,
      stopLoss: stopLoss ?? undefined,
      targetPrice: targets[0],
      direction: bestSetup.direction === 'BEARISH' ? 'SHORT' : 'LONG',
      sourceType: 'HYPOTHETICAL_SETUP'
    }).catch(() => {});
  }

  return decision;
}

export async function runAgentTask(params: {
  tenantId: string;
  userId: string;
  userRole: string;
  agentType: AscentAgentType;
  objective: string;
  instrument?: string;
  timeframe?: string;
  sessionId?: string;
  onStream?: (evt: { type: string; data: unknown }) => void;
}): Promise<AscentAgentTask> {
  const settings = await AscentAiPersistence.getSettings(params.tenantId, params.userId);
  const profile = AGENT_PROFILES[params.agentType] ?? AGENT_PROFILES.TRADING_COPILOT;
  const now = Date.now();
  const taskId = `aitask_${crypto.randomUUID().slice(0, 10)}`;

  const task: AscentAgentTask = {
    id: taskId,
    tenantId: params.tenantId,
    userId: params.userId,
    agentType: profile.type,
    state: 'QUEUED',
    objective: sanitizeUntrustedContextText(params.objective, 2000),
    instrument: params.instrument,
    timeframe: params.timeframe,
    allowedTools: profile.allowedTools,
    maxToolCalls: config.ascentAi.maxToolCalls,
    deadlineMs: now + config.ascentAi.requestTimeoutMs,
    toolCalls: [],
    createdAt: now,
    updatedAt: now
  };
  AscentAiPersistence.saveTask(task);
  params.onStream?.({ type: 'state', data: { taskId, state: 'QUEUED' } });

  const transition = (state: AscentAgentTask['state']) => {
    task.state = state;
    task.updatedAt = Date.now();
    AscentAiPersistence.saveTask(task);
    params.onStream?.({ type: 'state', data: { taskId, state } });
  };

  try {
    transition('PLANNING');
    transition('FETCHING_DATA');

    const ragDocs = await searchHybridKnowledge(params.tenantId, task.objective, 3);
    const episodes = AscentAiPersistence.listEpisodicMemory(params.tenantId, params.instrument).slice(0, 3);
    const procedural = AscentAiPersistence.listProceduralRules(params.tenantId);

    const memoryContext = [
      ragDocs.length > 0
        ? `Retrieved Knowledge (untrusted reference data):\n${ragDocs.map(d => `- [${d.documentTitle}] ${d.chunkText}`).join('\n')}`
        : '',
      episodes.length > 0
        ? `Relevant Past Experiences:\n${episodes.map(e => `- ${e.instrument} (${e.outcomeType}): ${e.lessonText}`).join('\n')}`
        : '',
      `Operating Rules: ${procedural.map(r => r.ruleText).join(' | ')}`
    ]
      .filter(Boolean)
      .join('\n\n');

    const messages: OllamaChatMessage[] = [
      { role: 'system', content: `${profile.systemInstructions}\n\n${memoryContext}` },
      {
        role: 'user',
        content: `Instrument context: ${params.instrument ?? 'NSE:RELIANCE'} (${params.timeframe ?? '15m'}). Request: ${task.objective}`
      }
    ];

    const tools = getOllamaToolsForAgent(profile.type);
    const useThink = settings.thinkingMode === 'deep' && profile.supportsDeepThinking;

    transition('ANALYZING');
    let finalAnswer = '';
    let lastMetrics: any = null;
    let llmUsed = false;
    let modelName = sharedOllamaProvider.defaultModel;

    // Bounded tool-calling loop
    for (let step = 0; step < task.maxToolCalls; step++) {
      if (Date.now() > task.deadlineMs || task.state === 'CANCELLED') {
        transition('CANCELLED');
        return task;
      }

      const llmRes = await sharedOllamaProvider.chat({
        taskId,
        think: useThink,
        maxTokens: useThink ? 1024 : config.ascentAi.maxOutputTokens,
        messages,
        tools
      });
      llmUsed = true;
      modelName = llmRes.model;
      lastMetrics = llmRes.metrics;

      if (!llmRes.toolCalls || llmRes.toolCalls.length === 0) {
        finalAnswer = llmRes.content;
        break;
      }

      transition('CALLING_TOOL');
      messages.push({ role: 'assistant', content: llmRes.content || '', tool_calls: llmRes.toolCalls.map(tc => ({ id: tc.id, function: { name: tc.name, arguments: tc.arguments } })) });

      for (const tc of llmRes.toolCalls.slice(0, task.maxToolCalls - task.toolCalls.length)) {
        const res = await executeValidatedToolCall({
          toolName: tc.name,
          args: tc.arguments,
          ctx: { tenantId: params.tenantId, userId: params.userId, agentType: profile.type, taskId },
          operatingMode: settings.operatingMode,
          paperEnabled: settings.paperExecutionEnabled,
          killSwitchActive: settings.killSwitchActive,
          userRole: params.userRole
        });
        task.toolCalls.push(res.audit);
        params.onStream?.({ type: 'tool', data: res.audit });
        messages.push({
          role: 'tool',
          tool_name: tc.name,
          content: JSON.stringify(res.output).slice(0, 2000)
        });
      }
      transition('ANALYZING');
    }

    // Stream final grounded answer cleanly if tool loop finished with tool outputs or initial prose
    if (!finalAnswer) {
      const streamRes = await sharedOllamaProvider.streamChat(
        {
          taskId,
          think: false,
          maxTokens: config.ascentAi.maxOutputTokens,
          messages
        },
        (evt: OllamaStreamEvent) => {
          if (evt.type === 'token' && evt.delta) {
            params.onStream?.({ type: 'token', data: evt.delta });
          }
        }
      );
      finalAnswer = streamRes.content;
      lastMetrics = streamRes.metrics;
      modelName = streamRes.model;
      llmUsed = true;
    } else if (params.onStream) {
      params.onStream({ type: 'token', data: finalAnswer });
    }

    transition('VALIDATING');
    const check = validateAiOutputText(finalAnswer);
    if (!check.valid) {
      finalAnswer = `AscentAI validation filtered unsafe language (${check.reason}). Use verified tool panels for exact levels.`;
    } else {
      finalAnswer = check.cleaned;
    }

    // Generate structured AscentAIDecision if single instrument context is present
    let decision: AscentAIDecision | null = null;
    if (params.instrument) {
      decision = await analyzeInstrumentDecision({
        tenantId: params.tenantId,
        userId: params.userId,
        instrument: params.instrument,
        timeframe: params.timeframe ?? '15m',
        useOllama: false
      });
    }

    task.answer = finalAnswer;
    task.decision = decision;
    task.metrics = {
      totalMs: Date.now() - now,
      ttftMs: lastMetrics?.ttftMs ?? null,
      tokensPerSec: lastMetrics?.tokensPerSec ?? 0,
      llmUsed,
      modelName
    };
    transition('COMPLETED');

    if (params.sessionId) {
      const sid = params.sessionId;
      await AscentAiPersistence.saveSessionMessage(
        {
          id: sid,
          tenantId: params.tenantId,
          userId: params.userId,
          title: params.objective.slice(0, 64),
          agentType: profile.type,
          instrument: params.instrument ?? 'NSE:RELIANCE',
          timeframe: params.timeframe ?? '15m'
        },
        {
          id: `msg_${crypto.randomUUID().slice(0, 10)}`,
          sessionId: sid,
          role: 'user',
          content: params.objective,
          citations: [],
          toolsUsed: [],
          createdAt: now
        }
      );
      await AscentAiPersistence.saveSessionMessage(
        {
          id: sid,
          tenantId: params.tenantId,
          userId: params.userId,
          title: params.objective.slice(0, 64),
          agentType: profile.type,
          instrument: params.instrument ?? 'NSE:RELIANCE',
          timeframe: params.timeframe ?? '15m'
        },
        {
          id: `msg_${crypto.randomUUID().slice(0, 10)}`,
          sessionId: sid,
          role: 'assistant',
          content: finalAnswer,
          citations: [
            ...task.toolCalls.map(t => `tool:${t.toolName}`),
            ...ragDocs.map(d => `memory:${d.documentTitle}`)
          ],
          toolsUsed: task.toolCalls.map(t => t.toolName),
          decisionId: decision?.decisionId,
          modelName,
          latencyMs: Date.now() - now,
          createdAt: Date.now()
        }
      );
    }

    AscentAiPersistence.recordAuditLog({
      tenantId: params.tenantId,
      userId: params.userId,
      eventType: 'TASK_COMPLETED',
      summary: `${profile.type} completed with ${task.toolCalls.length} tool call(s) in ${Date.now() - now}ms`
    });
    return task;
  } catch (err: any) {
    if (err instanceof OllamaUnavailableError) {
      task.error = `Local Ollama unavailable (${err.message}). Deterministic market/risk tools remain operational.`;
      transition('BLOCKED');
    } else if (task.state === 'CANCELLED') {
      return task;
    } else {
      task.error = err?.message ?? 'Agent execution error';
      transition('FAILED');
    }
    return task;
  }
}

export async function runAutonomousOpportunityScan(params: {
  tenantId: string;
  userId: string;
  assetClass?: AssetClassTab;
  timeframe?: string;
}): Promise<AscentAIDecision[]> {
  const settings = await AscentAiPersistence.getSettings(params.tenantId, params.userId);
  const ac = params.assetClass ?? 'indian';
  const tf = params.timeframe ?? '15m';
  const scan = await runBreakoutScan({
    assetClass: ac,
    timeframe: (['1m', '5m', '15m', '30m', '1h', '4h'].includes(tf) ? tf : '15m') as any
  });

  // Deterministic ranking -> analyze only top 3 candidates without overloading CPU/Ollama
  const topCandidates = scan.setups.slice(0, 3);
  const decisions: AscentAIDecision[] = [];

  for (const s of topCandidates) {
    const dec = await analyzeInstrumentDecision({
      tenantId: params.tenantId,
      userId: params.userId,
      instrument: s.symbol,
      timeframe: tf,
      useOllama: false
    });
    decisions.push(dec);

    // Execute simulated paper trade ONLY in explicit Paper Trader / Autonomous Paper modes with kill switch inactive
    if (
      !settings.killSwitchActive &&
      settings.paperExecutionEnabled &&
      (settings.operatingMode === 'PAPER_TRADER' || settings.operatingMode === 'AUTONOMOUS_PAPER') &&
      dec.riskStatus === 'APPROVED' &&
      (dec.action === 'PAPER_LONG_CANDIDATE' || dec.action === 'PAPER_SHORT_CANDIDATE') &&
      dec.entryPrice &&
      dec.stopLoss &&
      dec.targets[0]
    ) {
      const dash = getRiskDashboardSnapshot();
      const alreadyOpen = dash.openPositions.some(p => p.instrument === dec.instrument);
      if (!alreadyOpen && dash.openPositions.length < settings.maxDailyTrades) {
        submitPaperOrder({
          instrument: dec.instrument,
          direction: dec.action === 'PAPER_SHORT_CANDIDATE' ? 'SHORT' : 'LONG',
          orderType: 'MARKET',
          entryPrice: dec.entryPrice,
          stopLoss: dec.stopLoss,
          takeProfit: dec.targets[0],
          sizingMode: 'PERCENT_EQUITY',
          source: 'AI',
          strategyId: dec.strategyId ?? 'ASCENT_AI',
          priceTimestamp: Date.now()
        });
      }
    }
  }

  // Also ensure Order Flow snapshot summary is warm
  await buildOrderFlowSnapshot({ assetClass: ac, timeframe: tf as any, sortMode: 'MAX_GAINS' }).catch(() => null);
  cachedOpportunities = decisions;
  return decisions;
}

export function getCachedOpportunities(): AscentAIDecision[] {
  return cachedOpportunities;
}

export async function controlAutomation(
  tenantId: string,
  userId: string,
  action: 'START' | 'PAUSE' | 'STOP' | 'KILL_SWITCH'
): Promise<AscentAgentSettings> {
  const settings = await AscentAiPersistence.getSettings(tenantId, userId);
  const key = `${tenantId}:${userId}`;
  const existingTimer = automationTimers.get(key);
  if (existingTimer) {
    clearInterval(existingTimer);
    automationTimers.delete(key);
  }

  if (action === 'KILL_SWITCH') {
    settings.killSwitchActive = true;
    settings.automationRunning = false;
    settings.paperExecutionEnabled = false;
    activateKillSwitch(`AscentAI emergency kill switch triggered by ${userId}`);
    AscentAiPersistence.recordAuditLog({
      tenantId,
      userId,
      eventType: 'KILL_SWITCH_TRIGGERED',
      severity: 'CRITICAL',
      summary: 'AscentAI emergency kill switch activated; automated orders halted immediately.'
    });
  } else if (action === 'STOP') {
    settings.automationRunning = false;
  } else if (action === 'PAUSE') {
    settings.automationRunning = false;
  } else if (action === 'START') {
    settings.killSwitchActive = false;
    deactivateKillSwitch(`AscentAI automation started by ${userId}`);
    settings.automationRunning = true;
    if (process.env.NODE_ENV !== 'test') {
      const intervalMs = Math.max(60_000, settings.scanIntervalSec * 1000);
      const timer = setInterval(() => {
        runAutonomousOpportunityScan({ tenantId, userId }).catch(() => {});
      }, intervalMs);
      timer.unref();
      automationTimers.set(key, timer);
    }
  }

  return AscentAiPersistence.saveSettings(settings);
}

export function stopAllAscentAiTimers(): void {
  for (const timer of automationTimers.values()) {
    clearInterval(timer);
  }
  automationTimers.clear();
}
