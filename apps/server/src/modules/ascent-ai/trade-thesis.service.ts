import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { getInstrumentRiskSpec } from '../risk-paper/risk-manager.service';
import { isDatabasePersistenceEnabled, safePersistQuery } from '../persistence/pg-repository.service';
import { sharedOllamaProvider } from '../ai/providers/ollama.provider';
import { validateAiOutputText, validateNumbersGroundedInFacts } from '../ai/providers/ai-response-validator';
import { buildMarketOutlook } from './scenario-engine.service';
import {
  MarketOutlook,
  ProbabilityEvidence,
  ThesisVerdict,
  TradeThesisAssessment,
  TradeThesisInput
} from './advisor.types';

export interface StoredTradeThesisRow {
  id: string;
  userId: string;
  symbol: string;
  timeframe: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss: number;
  targets: number[];
  setupTag: string;
  userReason: string;
  verdict: ThesisVerdict;
  assessment: TradeThesisAssessment;
  outcomeStatus: 'PENDING' | 'TARGET_HIT' | 'STOP_HIT' | 'NEITHER';
  outcomeR: number | null;
  maturedAt: number | null;
  createdAt: number;
}

const memoryTheses: StoredTradeThesisRow[] = [];

function roundN(v: number, decimals = 4): number {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

function defaultEstimatedCostPct(assetClass: string): number {
  const ac = (assetClass || '').toUpperCase();
  if (ac === 'CRYPTO') return 0.1; // 10 bps round-trip taker estimate
  if (ac === 'FOREX' || ac === 'METAL') return 0.04;
  return 0.06; // Indian equities/futures round-trip STT/brokerage/slippage estimate
}

export async function evaluateTradeThesis(
  input: TradeThesisInput,
  options?: {
    userId?: string;
    asOf?: number;
    useOllama?: boolean;
    customCandles?: ICandle[];
    outlook?: MarketOutlook;
  }
): Promise<TradeThesisAssessment> {
  const asOf = options?.asOf ?? Date.now();
  const userId = options?.userId ?? 'local-admin';
  const outlook =
    options?.outlook ?? (await buildMarketOutlook(input.symbol, input.timeframe, asOf, options?.customCandles));

  const atr = Math.max(0.0001, outlook.atr14);
  const riskPerUnit = Math.abs(input.entry - input.stop);
  const primaryTarget = input.targets[0] ?? input.entry;
  const rewardPerUnit = Math.abs(primaryTarget - input.entry);

  const spec = getInstrumentRiskSpec(input.symbol);
  const costPct = defaultEstimatedCostPct(spec?.assetClass ?? 'EQUITY');
  const roundTripCost = input.entry * (costPct / 100);

  const grossRR = riskPerUnit > 0 ? roundN(rewardPerUnit / riskPerUnit, 2) : 0;
  const netRR = riskPerUnit > 0 ? roundN(Math.max(0, rewardPerUnit - roundTripCost) / (riskPerUnit + roundTripCost * 0.25), 2) : 0;

  // 1. Entry location relative to key levels
  const nearestLevel = outlook.context.keyLevels[0];
  let entryLocation: TradeThesisAssessment['entryLocation'] = 'MIDDLE_OF_NOWHERE';
  let entryLocationNote = 'Entry is not near a tracked key level.';
  if (nearestLevel) {
    const distFromEntryAtr = Math.abs(input.entry - nearestLevel.price) / atr;
    if (distFromEntryAtr <= 0.65) {
      entryLocation = 'AT_KEY_LEVEL';
      entryLocationNote = `Entry is within ${roundN(distFromEntryAtr, 2)} ATR of ${nearestLevel.label} (${nearestLevel.price}).`;
    } else if (distFromEntryAtr >= 1.8) {
      entryLocation = 'CHASING_EXTENDED';
      entryLocationNote = `Entry is ${roundN(distFromEntryAtr, 2)} ATR away from ${nearestLevel.label} (${nearestLevel.price}), which is extended.`;
    } else {
      entryLocation = 'MIDDLE_OF_NOWHERE';
      entryLocationNote = `Entry sits ${roundN(distFromEntryAtr, 2)} ATR from ${nearestLevel.label} (${nearestLevel.price}), between major levels.`;
    }
  }

  // 2. Stop quality
  const stopDistanceAtr = roundN(riskPerUnit / atr, 2);
  const nearLiquidityStopHunt = outlook.riskMap.liquidityPools.some(
    p => Math.abs(p.price - input.stop) <= atr * 0.35
  );
  const invalidSide =
    (input.side === 'LONG' && input.stop >= input.entry) ||
    (input.side === 'SHORT' && input.stop <= input.entry);

  const dirBias = input.side === 'LONG' ? 'BULLISH' : 'BEARISH';
  const matchedScenario =
    outlook.scenarios.find(s => s.direction === dirBias) ?? outlook.scenarios[0] ?? null;

  const beyondInvalidation = matchedScenario
    ? input.side === 'LONG'
      ? input.stop <= matchedScenario.invalidationPrice
      : input.stop >= matchedScenario.invalidationPrice
    : false;

  let stopNote = `Stop distance is ${stopDistanceAtr} ATR.`;
  if (invalidSide) {
    stopNote = 'Stop is on the wrong side of entry for this trade direction.';
  } else if (stopDistanceAtr < 0.4) {
    stopNote = `Stop is very tight (${stopDistanceAtr} ATR) and vulnerable to normal bar noise.`;
  } else if (nearLiquidityStopHunt) {
    stopNote = `Stop (${input.stop}) sits within 0.35 ATR of a liquidity pool where sweeps often occur.`;
  } else if (beyondInvalidation) {
    stopNote = `Stop (${input.stop}) sits safely beyond the ${matchedScenario?.invalidationPrice} scenario invalidation.`;
  }

  // 3. First obstacle before target
  let firstObstacleLevel: number | null = null;
  let distanceToObstacleR: number | null = null;
  if (!invalidSide && riskPerUnit > 0) {
    const obstacles = outlook.context.keyLevels
      .filter(l =>
        input.side === 'LONG'
          ? l.price > input.entry + atr * 0.15 && l.price < primaryTarget
          : l.price < input.entry - atr * 0.15 && l.price > primaryTarget
      )
      .sort((a, b) =>
        input.side === 'LONG' ? a.price - b.price : b.price - a.price
      );
    if (obstacles.length > 0) {
      firstObstacleLevel = obstacles[0].price;
      distanceToObstacleR = roundN(Math.abs(firstObstacleLevel - input.entry) / riskPerUnit, 2);
    }
  }

  // 4. HTF & Regime agreement
  const htfAgreement: TradeThesisAssessment['htfAgreement'] =
    outlook.context.htfBias === 'NEUTRAL'
      ? 'MIXED'
      : outlook.context.htfBias === dirBias
        ? 'AGREES'
        : 'CONFLICTS';

  const regime = outlook.context.regime;
  let regimeAgreement: TradeThesisAssessment['regimeAgreement'] = 'MIXED';
  if (input.setupTag === 'RANGE_FADE' || input.setupTag === 'REVERSAL') {
    regimeAgreement = regime.includes('RANGING') ? 'AGREES' : regime.includes('TRENDING') ? 'CONFLICTS' : 'MIXED';
  } else if (input.setupTag === 'TREND_PULLBACK' || input.setupTag === 'BREAKOUT_RETEST') {
    regimeAgreement =
      (input.side === 'LONG' && regime === 'TRENDING_UP') ||
      (input.side === 'SHORT' && regime === 'TRENDING_DOWN')
        ? 'AGREES'
        : regime.includes('TRENDING')
          ? 'CONFLICTS'
          : 'MIXED';
  }

  // 5. Evidence
  const evidence: ProbabilityEvidence = matchedScenario?.probability ?? {
    probability: null,
    source: 'UNAVAILABLE',
    n: outlook.analogs.n,
    ciLow: null,
    ciHigh: null,
    note: 'No matched scenario with sufficient historical analogs (n >= 30).',
  };

  // 6. Verdict logic
  let verdict: ThesisVerdict = 'PARTIALLY_ALIGNED';
  if (outlook.dataSource === 'SYNTHETIC' || (outlook.analogs.n < 10 && outlook.context.keyLevels.length === 0)) {
    verdict = 'INSUFFICIENT_DATA';
    verdict = 'INSUFFICIENT_DATA';
  } else if (
    invalidSide ||
    netRR < 1.0 ||
    (htfAgreement === 'CONFLICTS' && regimeAgreement === 'CONFLICTS') ||
    entryLocation === 'CHASING_EXTENDED'
  ) {
    verdict = 'CONFLICT';
  } else if (
    htfAgreement !== 'CONFLICTS' &&
    regimeAgreement !== 'CONFLICTS' &&
    netRR >= 1.5 &&
    stopDistanceAtr >= 0.4 &&
    !nearLiquidityStopHunt
  ) {
    verdict = 'ALIGNED';
  }

  // 7. Three honest Devil's-Advocate reasons
  const devils: string[] = [];
  if (htfAgreement === 'CONFLICTS') {
    devils.push(`Higher-timeframe bias is ${outlook.context.htfBias}, which opposes your ${input.side} thesis.`);
  }
  if (firstObstacleLevel !== null && distanceToObstacleR !== null) {
    devils.push(`Key level at ${firstObstacleLevel} sits ${distanceToObstacleR}R ahead of your target (${primaryTarget}).`);
  }
  if (nearLiquidityStopHunt || stopDistanceAtr < 0.5) {
    devils.push(stopNote);
  }
  if (entryLocation === 'CHASING_EXTENDED') {
    devils.push(entryLocationNote);
  }
  if (outlook.riskMap.lowVolume) {
    devils.push('Recent volume is below average, raising false-move risk.');
  }
  if (outlook.riskMap.volatilitySpike) {
    devils.push('Volatility is currently expanding, which increases stop-sweep probability.');
  }
  while (devils.length < 3) {
    const fallbacks = [
      `Net R:R after ${costPct}% estimated cost is 1:${netRR} (gross 1:${grossRR}).`,
      `Regime is ${regime}; unexpected whipsaws remain possible if volume fails to confirm.`,
      `Historical sample size is n=${evidence.n} (${evidence.source}), so edge uncertainty remains.`,
    ];
    devils.push(fallbacks[devils.length]);
  }
  const devilsAdvocate: [string, string, string] = [devils[0], devils[1], devils[2]];

  const exactInvalidation = matchedScenario
    ? `Thesis is invalidated if price closes beyond ${input.stop} (scenario invalidation at ${matchedScenario.invalidationPrice}).`
    : `Thesis is invalidated if price reaches your stop at ${input.stop}.`;

  const whatToWaitFor =
    entryLocation === 'CHASING_EXTENDED' && nearestLevel
      ? `Wait for a pullback toward ${nearestLevel.label} (${nearestLevel.price}) with a confirming candle close.`
      : matchedScenario
        ? `Wait for price near ${matchedScenario.triggerPrice} (${matchedScenario.confirmationRule}).`
        : 'Wait for a confirmed candle close in your direction.';

  const whatToAvoid =
    nearLiquidityStopHunt
      ? `Avoid placing the stop right inside the nearby liquidity pool around ${input.stop}.`
      : 'Avoid entering before a candle closes or widening your stop once price moves against you.';

  const plainExplanation = `Verdict: ${verdict}. Your ${input.side} idea at ${input.entry} (stop ${input.stop}, target ${primaryTarget}) has net R:R 1:${netRR}. HTF bias ${htfAgreement.toLowerCase()}, regime ${regimeAgreement.toLowerCase()}. ${entryLocationNote}`;

  const id = `thesis_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const assessment: TradeThesisAssessment = {
    id,
    input,
    asOf,
    entryLocation,
    entryLocationNote,
    stopQuality: {
      stopDistanceAtr,
      nearLiquidityStopHunt,
      beyondInvalidation,
      note: stopNote,
    },
    realRR: {
      grossRR,
      netRR,
      estimatedCostPct: costPct,
      firstObstacleLevel,
      distanceToObstacleR,
    },
    htfAgreement,
    regimeAgreement,
    matchedScenarioId: matchedScenario?.id ?? null,
    matchedScenarioTitle: matchedScenario?.title ?? null,
    evidence,
    devilsAdvocate,
    exactInvalidation,
    whatToWaitFor,
    whatToAvoid,
    verdict,
    plainExplanation,
    disclaimer: 'The decision is yours.',
  };

  if (options?.useOllama) {
    try {
      const llmRes = await sharedOllamaProvider.chat({
        messages: [
          {
            role: 'system',
            content:
              'Summarize this trade thesis review in 2-3 plain English sentences. Use ONLY numbers from the JSON facts. End with "The decision is yours."',
          },
          { role: 'user', content: JSON.stringify(assessment) },
        ],
        temperature: 0.2,
        maxTokens: 180,
      });
      const text = (llmRes.content || '').trim();
      const grounded = validateNumbersGroundedInFacts(text, assessment);
      const safe = validateAiOutputText(text);
      if (text && grounded.valid && safe.valid) {
        assessment.llmExplanation = text;
      }
    } catch {
      // Deterministic plainExplanation remains authoritative
    }
  }

  const row: StoredTradeThesisRow = {
    id,
    userId,
    symbol: input.symbol,
    timeframe: input.timeframe,
    side: input.side,
    entryPrice: input.entry,
    stopLoss: input.stop,
    targets: input.targets,
    setupTag: input.setupTag,
    userReason: input.userReason,
    verdict,
    assessment,
    outcomeStatus: 'PENDING',
    outcomeR: null,
    maturedAt: null,
    createdAt: asOf,
  };
  memoryTheses.unshift(row);
  if (memoryTheses.length > 200) memoryTheses.pop();

  if (isDatabasePersistenceEnabled()) {
    await safePersistQuery(
      `INSERT INTO trade_thesis_reviews
       (id, user_id, symbol, timeframe, side, entry_price, stop_loss, targets_json, setup_tag, user_reason, verdict, assessment_json, outcome_status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12::jsonb,'PENDING',$13)`,
      [
        id,
        userId,
        input.symbol,
        input.timeframe,
        input.side,
        input.entry,
        input.stop,
        JSON.stringify(input.targets),
        input.setupTag,
        input.userReason,
        verdict,
        JSON.stringify(assessment),
        asOf,
      ]
    );
  }

  return assessment;
}

export async function listTradeTheses(userId = 'local-admin', limit = 50): Promise<StoredTradeThesisRow[]> {
  if (isDatabasePersistenceEnabled()) {
    const rows = await safePersistQuery<any>(
      `SELECT id, user_id, symbol, timeframe, side, entry_price, stop_loss, targets_json, setup_tag, user_reason,
              verdict, assessment_json, outcome_status, outcome_r, matured_at, created_at
       FROM trade_thesis_reviews
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [userId, limit]
    );
    if (rows.length > 0) {
      return rows.map(r => ({
        id: r.id,
        userId: r.user_id,
        symbol: r.symbol,
        timeframe: r.timeframe,
        side: r.side,
        entryPrice: Number(r.entry_price),
        stopLoss: Number(r.stop_loss),
        targets: Array.isArray(r.targets_json) ? r.targets_json.map(Number) : [],
        setupTag: r.setup_tag,
        userReason: r.user_reason,
        verdict: r.verdict,
        assessment: r.assessment_json,
        outcomeStatus: r.outcome_status,
        outcomeR: r.outcome_r !== null ? Number(r.outcome_r) : null,
        maturedAt: r.matured_at !== null ? Number(r.matured_at) : null,
        createdAt: Number(r.created_at),
      }));
    }
  }
  return memoryTheses.filter(t => t.userId === userId).slice(0, limit);
}

export function evaluateThesisOutcomeFromBars(
  thesis: Pick<StoredTradeThesisRow, 'side' | 'entryPrice' | 'stopLoss' | 'targets' | 'createdAt'>,
  barsAfter: ICandle[],
  maxHorizonBars = 24
): { status: 'PENDING' | 'TARGET_HIT' | 'STOP_HIT' | 'NEITHER'; outcomeR: number | null } {
  const future = barsAfter.filter(b => b.timestamp > thesis.createdAt).slice(0, maxHorizonBars);
  if (future.length === 0) return { status: 'PENDING', outcomeR: null };
  const target = thesis.targets[0] ?? thesis.entryPrice;
  const risk = Math.max(1e-9, Math.abs(thesis.entryPrice - thesis.stopLoss));

  for (const b of future) {
    if (thesis.side === 'LONG') {
      if (b.low <= thesis.stopLoss) return { status: 'STOP_HIT', outcomeR: -1 };
      if (b.high >= target) return { status: 'TARGET_HIT', outcomeR: roundN((target - thesis.entryPrice) / risk, 2) };
    } else {
      if (b.high >= thesis.stopLoss) return { status: 'STOP_HIT', outcomeR: -1 };
      if (b.low <= target) return { status: 'TARGET_HIT', outcomeR: roundN((thesis.entryPrice - target) / risk, 2) };
    }
  }

  if (future.length >= maxHorizonBars) {
    const lastClose = future[future.length - 1].close;
    const r =
      thesis.side === 'LONG'
        ? (lastClose - thesis.entryPrice) / risk
        : (thesis.entryPrice - lastClose) / risk;
    return { status: 'NEITHER', outcomeR: roundN(r, 2) };
  }
  return { status: 'PENDING', outcomeR: null };
}

export async function matureTradeTheses(
  userId = 'local-admin',
  customBarsBySymbol?: Record<string, ICandle[]>
): Promise<{ maturedCount: number; theses: StoredTradeThesisRow[] }> {
  const list = await listTradeTheses(userId, 100);
  let maturedCount = 0;

  for (const row of list) {
    if (row.outcomeStatus !== 'PENDING') continue;
    let bars: ICandle[] = customBarsBySymbol?.[row.symbol] ?? [];
    if (bars.length === 0) {
      const feed = await getCandlesWithLiveFallback(row.symbol, row.timeframe, 120);
      bars = feed.candles;
    }
    const result = evaluateThesisOutcomeFromBars(row, bars);
    if (result.status !== 'PENDING') {
      row.outcomeStatus = result.status;
      row.outcomeR = result.outcomeR;
      row.maturedAt = Date.now();
      maturedCount++;

      const mem = memoryTheses.find(m => m.id === row.id);
      if (mem) {
        mem.outcomeStatus = result.status;
        mem.outcomeR = result.outcomeR;
        mem.maturedAt = row.maturedAt;
      }
      if (isDatabasePersistenceEnabled()) {
        await safePersistQuery(
          `UPDATE trade_thesis_reviews SET outcome_status = $1, outcome_r = $2, matured_at = $3 WHERE id = $4`,
          [result.status, result.outcomeR, row.maturedAt, row.id]
        );
      }
    }
  }

  return { maturedCount, theses: list };
}

export async function getThesisPerformanceStats(userId = 'local-admin'): Promise<{
  total: number;
  matured: number;
  alignedWinRatePct: number | null;
  conflictWinRatePct: number | null;
}> {
  const list = await listTradeTheses(userId, 200);
  const matured = list.filter(t => t.outcomeStatus !== 'PENDING');
  const aligned = matured.filter(t => t.verdict === 'ALIGNED');
  const conflict = matured.filter(t => t.verdict === 'CONFLICT');

  const winPct = (arr: StoredTradeThesisRow[]) =>
    arr.length > 0 ? roundN((arr.filter(t => t.outcomeStatus === 'TARGET_HIT').length / arr.length) * 100, 1) : null;

  return {
    total: list.length,
    matured: matured.length,
    alignedWinRatePct: winPct(aligned),
    conflictWinRatePct: winPct(conflict),
  };
}
