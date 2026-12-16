import crypto from 'crypto';
import { getCandlesWithLiveFallback } from '../market/market.service';
import { computeIndicatorSnapshot } from '../analysis/quant-indicators.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { analyzeLiquidity } from '../analysis/liquidity.service';
import { detectSmcZones } from '../analysis/smc-zones.service';
import { listSignals } from '../strategies/signal-manager.service';
import { detectMarketRegime } from './regime-detector.service';
import { computeConfluenceScore, TimeframeAnalysisSlice } from './confluence-engine.service';
import {
  AiAuditLogEntry,
  AiCopilotRequest,
  AiCopilotResponse,
  AiMarketSummary,
  CopilotCitation
} from './ai.types';
import { LlmProviderAdapter } from './ai-provider.adapter';

const auditLog: AiAuditLogEntry[] = [];
const conversationHistory = new Map<string, Array<{ role: 'user' | 'assistant'; content: string; timestamp: number }>>();
const rateLimitMap = new Map<string, { count: number; windowStart: number }>();

const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
const STALE_THRESHOLD_MS = 24 * 3600 * 1000;

export function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(clientKey);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitMap.set(clientKey, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return false;
  }
  entry.count++;
  return true;
}

export function validateCopilotResponse(text: string): { valid: boolean; reason?: string } {
  if (!text || text.trim().length === 0) {
    return { valid: false, reason: 'Empty response' };
  }
  const forbidden = [/guaranteed\s+profit/i, /100%\s+win/i, /execute\s+live\s+order/i];
  for (const pat of forbidden) {
    if (pat.test(text)) {
      return { valid: false, reason: `Forbidden claim matched: ${pat.source}` };
    }
  }
  return { valid: true };
}

const summaryCache = new Map<string, { summary: AiMarketSummary; cachedAt: number }>();

export async function buildAiMarketSummary(
  instrument: string,
  primaryTimeframe = '15m',
  timeframes = ['1d', '4h', '1h', '15m', '5m']
): Promise<AiMarketSummary> {
  const cacheKey = `${instrument}:${primaryTimeframe}:${timeframes.join(',')}`;
  const cached = summaryCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < 4000) {
    return cached.summary;
  }

  const start = Date.now();
  const slices: TimeframeAnalysisSlice[] = [];
  let primaryPrice = 0;
  let dataStatus: AiMarketSummary['dataStatus'] = 'OK';
  let latestTimestamp = 0;

  const histories = await Promise.all(
    timeframes.map(async tf => ({ tf, history: await getCandlesWithLiveFallback(instrument, tf, 120) }))
  );

  for (const { tf, history } of histories) {
    const candles = history.candles;
    if (candles.length === 0) continue;

    const last = candles[candles.length - 1];
    if (tf === primaryTimeframe) {
      primaryPrice = last.close;
      latestTimestamp = last.timestamp;
    }

    const indicators = computeIndicatorSnapshot(instrument, tf, candles);
    const structure = detectMarketStructure(instrument, tf, candles);
    const liquidity = analyzeLiquidity(instrument, tf, candles, structure.swings);
    const zones = detectSmcZones(instrument, tf, candles, Date.now());
    slices.push({ timeframe: tf, indicators, structure, liquidity, zones });
  }

  if (slices.length === 0) {
    dataStatus = 'UNAVAILABLE';
  } else if (latestTimestamp > 0 && Date.now() - latestTimestamp > STALE_THRESHOLD_MS) {
    dataStatus = 'STALE';
  }

  const primary = slices.find(s => s.timeframe === primaryTimeframe) ?? slices[0];
  const signals = listSignals({ instrument });

  const regime = primary
    ? detectMarketRegime(instrument, primary.timeframe, primary.indicators, primary.structure, primaryPrice)
    : {
        instrument,
        timeframe: primaryTimeframe,
        regime: 'Uncertain or mixed conditions' as const,
        confidenceScore: 0,
        supportingEvidence: [],
        conflictingEvidence: ['Market data unavailable'],
        timestamp: Date.now(),
        modelVersion: 'regime-rules-v1.0.0',
        disclaimer: 'Data unavailable.'
      };

  const confluence = computeConfluenceScore(instrument, primaryTimeframe, slices, signals);
  const htfSlice = slices.find(s => s.timeframe === '1d') ?? slices.find(s => s.timeframe === '4h') ?? primary;

  const summary: AiMarketSummary = {
    instrument,
    timeframe: primaryTimeframe,
    dataStatus,
    regime,
    confluence,
    higherTimeframeTrend: htfSlice ? `${htfSlice.timeframe}: ${htfSlice.structure.trend}` : 'UNAVAILABLE',
    keyLevels: {
      pdh: primary?.indicators.levels.pdh ?? null,
      pdl: primary?.indicators.levels.pdl ?? null,
      pwh: primary?.indicators.levels.pwh ?? null,
      pwl: primary?.indicators.levels.pwl ?? null,
      vwap: primary?.indicators.vwap ?? null
    },
    liquiditySummary: primary
      ? primary.liquidity.levels.slice(0, 5).map(l => `${l.type} @ ${l.price.toFixed(4)} (${l.swept ? 'SWEPT' : 'ACTIVE'})`)
      : ['No liquidity data available'],
    structureSummary: primary
      ? primary.structure.events.slice(-4).map(e => `${e.eventType} (${e.direction}) @ ${e.priceLevel.toFixed(4)}`)
      : ['No structure events available'],
    activeZonesSummary: primary
      ? [
          ...primary.zones.orderBlocks.filter(z => !z.invalidated).slice(0, 3).map(z => `${z.direction} OB ${z.low.toFixed(4)}-${z.high.toFixed(4)}`),
          ...primary.zones.fvgs.filter(z => !z.invalidated).slice(0, 3).map(z => `${z.direction} FVG ${z.low.toFixed(4)}-${z.high.toFixed(4)}`)
        ]
      : ['No active SMC zones'],
    strategySignalsSummary: signals.slice(0, 5).map(s => `${s.strategyName}: ${s.direction} (${s.confirmationStatus})`),
    scenarios: {
      bullish: {
        bias: 'BULLISH',
        summary: `Bullish continuation if price holds above ${primary?.indicators.vwap?.toFixed(4) ?? 'key support'} with ${confluence.directionalBias} alignment.`,
        invalidationCondition: `Confirmed close below ${primary?.indicators.levels.pdl?.toFixed(4) ?? 'recent swing low'}`
      },
      bearish: {
        bias: 'BEARISH',
        summary: `Bearish continuation if price rejects ${primary?.indicators.levels.pdh?.toFixed(4) ?? 'resistance'} and breaks structure downward.`,
        invalidationCondition: `Confirmed close above ${primary?.indicators.levels.pdh?.toFixed(4) ?? 'recent swing high'}`
      },
      neutral: {
        bias: 'NEUTRAL',
        summary: `Range-bound consolidation if ADX remains below 20 and price oscillates around VWAP.`,
        invalidationCondition: 'Confirmed BOS/CHoCH with range expansion'
      }
    },
    generatedAt: Date.now()
  };

  auditLog.unshift({
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    timestamp: Date.now(),
    instrument,
    timeframe: primaryTimeframe,
    action: 'SUMMARY',
    usedFallback: false,
    validationPassed: true,
    latencyMs: Date.now() - start
  });

  summaryCache.set(cacheKey, { summary, cachedAt: Date.now() });
  return summary;
}

export async function askCopilot(req: AiCopilotRequest, clientKey = 'default'): Promise<AiCopilotResponse> {
  if (!checkRateLimit(clientKey)) {
    throw new Error('AI Copilot rate limit exceeded. Please wait before sending more requests.');
  }

  const start = Date.now();
  const sessionId = req.sessionId ?? `sess_${crypto.randomUUID().slice(0, 10)}`;
  const summary = await buildAiMarketSummary(req.instrument, req.timeframe);

  const citations: CopilotCitation[] = [
    {
      instrument: summary.instrument,
      timeframe: summary.timeframe,
      timestamp: summary.regime.timestamp,
      event: `Regime: ${summary.regime.regime} (${summary.regime.confidenceScore}/100)`
    },
    {
      instrument: summary.instrument,
      timeframe: summary.timeframe,
      timestamp: summary.confluence.evaluatedAt,
      event: `Confluence: ${summary.confluence.totalScore}/100 (${summary.confluence.directionalBias})`
    }
  ];

  const q = req.question.toLowerCase();
  let answer = '';
  if (summary.dataStatus === 'UNAVAILABLE') {
    answer = `Market data for ${req.instrument} (${req.timeframe}) is currently unavailable. Cannot compute verified indicators or structure.`;
  } else if (q.includes('regime') || q.includes('trending') || q.includes('ranging')) {
    answer = `${req.instrument} (${req.timeframe}) is currently classified as "${summary.regime.regime}" (alignment score ${summary.regime.confidenceScore}/100). Evidence: ${summary.regime.supportingEvidence.join('; ') || 'N/A'}.`;
  } else if (q.includes('liquidity')) {
    answer = `Key liquidity levels for ${req.instrument} (${req.timeframe}): ${summary.liquiditySummary.join(' | ')}.`;
  } else if (q.includes('structure') || q.includes('bos') || q.includes('choch')) {
    answer = `Higher-timeframe trend is ${summary.higherTimeframeTrend}. Recent structure events on ${req.timeframe}: ${summary.structureSummary.join(' | ') || 'None'}.`;
  } else if (q.includes('signal') || q.includes('reject')) {
    answer = `Recent strategy signals for ${req.instrument}: ${summary.strategySignalsSummary.join(' | ') || 'No signals recorded yet'}.`;
  } else {
    answer = `${req.instrument} (${req.timeframe}) — Regime: ${summary.regime.regime}; HTF: ${summary.higherTimeframeTrend}; Confluence: ${summary.confluence.totalScore}/100 (${summary.confluence.directionalBias}). Data status: ${summary.dataStatus}.`;
  }

  let providerUsed = 'ascentview-deterministic';
  let modelUsed = 'grounded-context-v1';
  let usedFallback = true;

  const llmAdapter = new LlmProviderAdapter();
  if (llmAdapter.hasCredentials()) {
    const llmRes = await llmAdapter.completeGroundedPrompt(
      'You are AscentView AI Copilot. Reference ONLY the verified platform JSON context below. Never invent prices, indicators, or profit guarantees.',
      JSON.stringify({ question: req.question, summary })
    );
    if (llmRes && validateCopilotResponse(llmRes.content).valid) {
      answer = llmRes.content;
      providerUsed = llmRes.provider;
      modelUsed = llmRes.model;
      usedFallback = false;
    }
  }

  const validation = validateCopilotResponse(answer);
  const history = conversationHistory.get(sessionId) ?? [];
  history.push({ role: 'user', content: req.question, timestamp: Date.now() });
  history.push({ role: 'assistant', content: answer, timestamp: Date.now() });
  conversationHistory.set(sessionId, history.slice(-20));

  auditLog.unshift({
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    timestamp: Date.now(),
    instrument: req.instrument,
    timeframe: req.timeframe,
    action: 'COPILOT',
    usedFallback,
    validationPassed: validation.valid,
    latencyMs: Date.now() - start
  });

  return {
    sessionId,
    answer,
    citations,
    usedFallback,
    provider: providerUsed,
    model: modelUsed,
    disclaimer: 'AI Copilot responses are grounded strictly in verified platform data and are for analytical/educational use only.',
    timestamp: Date.now()
  };
}

export function listAiAuditLogs(): AiAuditLogEntry[] {
  return auditLog.slice(0, 100);
}
