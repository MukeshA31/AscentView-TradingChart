import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { isDatabasePersistenceEnabled, safePersistQuery } from '../persistence/pg-repository.service';
import { buildMarketOutlook } from './scenario-engine.service';
import { getThesisPerformanceStats } from './trade-thesis.service';
import { MarketOutlook } from './advisor.types';

export interface ReplayValidationResult {
  symbol: string;
  timeframe: string;
  evaluatedBars: number;
  horizonBars: number;
  primaryScenarioHits: number;
  primaryScenarioHitRate: number;
  naiveAlwaysBullishRate: number;
  naiveRandomRate: number;
  beatsNaiveAlwaysBullish: boolean;
  beatsNaiveRandom: boolean;
  calibratedCount: number;
  honestSummary: string;
}

export interface ForwardValidationEntry {
  id: string;
  symbol: string;
  timeframe: string;
  asOf: number;
  outlook: MarketOutlook;
  maturedOutcome: 'TARGET_HIT' | 'INVALIDATED' | 'EXPIRED' | null;
  hitScenarioId: string | null;
  realizedR: number | null;
  maturedAt: number | null;
  createdAt: number;
}

const memoryForwardLog: ForwardValidationEntry[] = [];

function roundN(v: number, decimals = 4): number {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

export async function runHistoricalAdvisorReplay(
  symbol: string,
  timeframe = '15m',
  options?: { stepBars?: number; horizonBars?: number; customCandles?: ICandle[] }
): Promise<ReplayValidationResult> {
  const horizonBars = Math.max(4, Math.min(24, options?.horizonBars ?? 12));
  const stepBars = Math.max(2, options?.stepBars ?? 6);
  let candles: ICandle[];
  if (options?.customCandles) {
    candles = options.customCandles;
  } else {
    const feed = await getCandlesWithLiveFallback(symbol, timeframe, 180);
    if (feed.dataSource === 'SYNTHETIC') {
      return {
        symbol,
        timeframe,
        evaluatedBars: 0,
        horizonBars,
        primaryScenarioHits: 0,
        primaryScenarioHitRate: 0,
        naiveAlwaysBullishRate: 0,
        naiveRandomRate: 0.5,
        beatsNaiveAlwaysBullish: false,
        beatsNaiveRandom: false,
        calibratedCount: 0,
        honestSummary: 'INSUFFICIENT_DATA: Refusing historical replay validation on synthetic candles.',
      };
    }
    candles = feed.candles;
  }

  if (candles.length < 70 + horizonBars) {
    return {
      symbol,
      timeframe,
      evaluatedBars: 0,
      horizonBars,
      primaryScenarioHits: 0,
      primaryScenarioHitRate: 0,
      naiveAlwaysBullishRate: 0,
      naiveRandomRate: 0.5,
      beatsNaiveAlwaysBullish: false,
      beatsNaiveRandom: false,
      calibratedCount: 0,
      honestSummary: `Insufficient historical bars (${candles.length}) for causal replay validation.`,
    };
  }

  let evaluated = 0;
  let scenarioHits = 0;
  let bullishBaselineHits = 0;
  let calibratedCount = 0;

  for (let i = 60; i + horizonBars < candles.length; i += stepBars) {
    const prefix = candles.slice(0, i + 1);
    const asOf = candles[i].timestamp + 1;
    const outlook = await buildMarketOutlook(symbol, timeframe, asOf, prefix);
    const future = candles.slice(i + 1, i + 1 + horizonBars);
    const entry = candles[i].close;
    const primary = outlook.scenarios[0];
    if (!primary || future.length === 0) continue;

    evaluated++;
    const target = primary.targetZones[0] ?? entry;
    const inv = primary.invalidationPrice;

    let hit = false;
    if (primary.direction === 'BULLISH') {
      for (const b of future) {
        if (b.low <= inv) break;
        if (b.high >= target) {
          hit = true;
          break;
        }
      }
    } else if (primary.direction === 'BEARISH') {
      for (const b of future) {
        if (b.high >= inv) break;
        if (b.low <= target) {
          hit = true;
          break;
        }
      }
    } else {
      const endClose = future[future.length - 1].close;
      hit = Math.abs(endClose - entry) <= outlook.atr14 * 1.2;
    }

    if (hit) scenarioHits++;
    if (future[future.length - 1].close > entry) bullishBaselineHits++;
    if (primary.probability.source !== 'UNAVAILABLE') calibratedCount++;
  }

  const hitRate = evaluated > 0 ? roundN(scenarioHits / evaluated, 4) : 0;
  const bullRate = evaluated > 0 ? roundN(bullishBaselineHits / evaluated, 4) : 0;
  const randomRate = 0.5;
  const beatsBull = evaluated >= 5 && hitRate > bullRate;
  const beatsRand = evaluated >= 5 && hitRate > randomRate;

  const honestSummary =
    evaluated === 0
      ? 'No replay windows could be evaluated.'
      : `Evaluated ${evaluated} causal windows: primary scenario hit ${roundN(hitRate * 100, 1)}% vs always-bullish ${roundN(bullRate * 100, 1)}% and 50% random baseline. ${beatsBull && beatsRand ? 'Outperforms both baselines.' : 'Does NOT consistently beat baselines — treat probabilities cautiously.'}`;

  return {
    symbol,
    timeframe,
    evaluatedBars: evaluated,
    horizonBars,
    primaryScenarioHits: scenarioHits,
    primaryScenarioHitRate: hitRate,
    naiveAlwaysBullishRate: bullRate,
    naiveRandomRate: randomRate,
    beatsNaiveAlwaysBullish: beatsBull,
    beatsNaiveRandom: beatsRand,
    calibratedCount,
    honestSummary,
  };
}

export async function recordForwardValidationEntry(outlook: MarketOutlook): Promise<ForwardValidationEntry> {
  const entry: ForwardValidationEntry = {
    id: `fwd_${outlook.asOf}_${Math.random().toString(36).slice(2, 7)}`,
    symbol: outlook.symbol,
    timeframe: outlook.timeframe,
    asOf: outlook.asOf,
    outlook,
    maturedOutcome: null,
    hitScenarioId: null,
    realizedR: null,
    maturedAt: null,
    createdAt: Date.now(),
  };

  memoryForwardLog.unshift(entry);
  if (memoryForwardLog.length > 300) memoryForwardLog.pop();

  if (isDatabasePersistenceEnabled()) {
    await safePersistQuery(
      `INSERT INTO forward_validation_log (id, symbol, timeframe, as_of, outlook_json, created_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6)
       ON CONFLICT (id) DO NOTHING`,
      [entry.id, entry.symbol, entry.timeframe, entry.asOf, JSON.stringify(outlook), entry.createdAt]
    );
  }
  return entry;
}

export async function getForwardValidationSummary(userId = 'local-admin'): Promise<{
  windowDays: number;
  totalLogged: number;
  maturedCount: number;
  targetHitCount: number;
  invalidatedCount: number;
  thesisStats: Awaited<ReturnType<typeof getThesisPerformanceStats>>;
  entries: ForwardValidationEntry[];
}> {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  let entries: ForwardValidationEntry[] = memoryForwardLog.filter(e => e.createdAt >= cutoff);

  if (isDatabasePersistenceEnabled()) {
    const rows = await safePersistQuery<any>(
      `SELECT id, symbol, timeframe, as_of, outlook_json, matured_outcome, hit_scenario_id, realized_r, matured_at, created_at
       FROM forward_validation_log
       WHERE created_at >= $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [cutoff]
    );
    if (rows.length > 0) {
      entries = rows.map(r => ({
        id: r.id,
        symbol: r.symbol,
        timeframe: r.timeframe,
        asOf: Number(r.as_of),
        outlook: r.outlook_json,
        maturedOutcome: r.matured_outcome,
        hitScenarioId: r.hit_scenario_id,
        realizedR: r.realized_r !== null ? Number(r.realized_r) : null,
        maturedAt: r.matured_at !== null ? Number(r.matured_at) : null,
        createdAt: Number(r.created_at),
      }));
    }
  }

  const matured = entries.filter(e => e.maturedOutcome !== null);
  const thesisStats = await getThesisPerformanceStats(userId);

  return {
    windowDays: 30,
    totalLogged: entries.length,
    maturedCount: matured.length,
    targetHitCount: matured.filter(e => e.maturedOutcome === 'TARGET_HIT').length,
    invalidatedCount: matured.filter(e => e.maturedOutcome === 'INVALIDATED').length,
    thesisStats,
    entries: entries.slice(0, 30),
  };
}
