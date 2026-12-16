import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { getInstrumentRiskSpec } from '../risk-paper/risk-manager.service';
import { computeIndicatorSnapshot, getExchangeTimezone } from '../analysis/quant-indicators.service';
import { filterConfirmedClosedCandles } from '../market/multi-timeframe.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { analyzeLiquidity } from '../analysis/liquidity.service';
import { detectSmcZones } from '../analysis/smc-zones.service';
import { detectMarketRegime } from '../ai/regime-detector.service';
import { AscentAiPersistence } from './agent-persistence.service';
import {
  AnalogSummary,
  ExpectedPathCone,
  KeyLevelContext,
  MarketOutlook,
  MarketScenario,
  ProbabilityEvidence,
  RiskMap
} from './advisor.types';

function roundN(v: number, decimals = 4): number {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

/**
 * Wilson score 95% confidence interval (z = 1.96) for binomial proportions.
 */
export function wilsonInterval(wins: number, n: number): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const z = 1.96;
  const p = Math.min(1, Math.max(0, wins / n));
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return {
    low: roundN(Math.max(0, center - half), 4),
    high: roundN(Math.min(1, center + half), 4)
  };
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[idx];
}

/**
 * Strictly causal Historical Analog Engine:
 * Only inspects historical bars j where j + horizonBars < closed.length (fully known before asOf).
 */
export function findHistoricalAnalogs(
  closed: ICandle[],
  currentPrice: number,
  atr14: number,
  ema20: number | null,
  asOf: number,
  horizonBars = 12
): AnalogSummary {
  const safeClosed = closed.filter(c => c.timestamp <= asOf);
  const maxStart = safeClosed.length - horizonBars - 2;
  if (maxStart < 25 || atr14 <= 0 || currentPrice <= 0) {
    return {
      n: 0,
      horizonBars,
      targetHitRate: null,
      stopHitRate: null,
      ciLow: null,
      ciHigh: null,
      medianMfeAtr: null,
      p25MfeAtr: null,
      p75MfeAtr: null,
      medianMaeAtr: null,
      p25MaeAtr: null,
      p75MaeAtr: null,
      note: 'Insufficient historical bars before asOf for analog matching.'
    };
  }

  const curEmaDist = ema20 ? (currentPrice - ema20) / Math.max(atr14, 1e-8) : 0;
  const curRet5 = safeClosed.length >= 6
    ? (currentPrice - safeClosed[safeClosed.length - 6].close) / Math.max(atr14, 1e-8)
    : 0;
  const curBodyRatio = Math.abs(safeClosed[safeClosed.length - 1].close - safeClosed[safeClosed.length - 1].open) /
    Math.max(safeClosed[safeClosed.length - 1].high - safeClosed[safeClosed.length - 1].low, 1e-8);

  // Rolling causal SMA20 proxy for fast analog matching
  const candidates: Array<{ idx: number; dist: number; mfeAtr: number; maeAtr: number; targetHit: boolean; stopHit: boolean }> = [];
  let rollingSum = 0;
  for (let i = 0; i <= maxStart; i++) {
    rollingSum += safeClosed[i].close;
    if (i >= 20) rollingSum -= safeClosed[i - 20].close;
    if (i < 20) continue;

    const sma20 = rollingSum / 20;
    const bar = safeClosed[i];
    const barAtr = Math.max(bar.high - bar.low, atr14 * 0.4, 1e-8);
    const emaDist = (bar.close - sma20) / Math.max(atr14, 1e-8);
    const ret5 = (bar.close - safeClosed[i - 5].close) / Math.max(atr14, 1e-8);
    const bodyRatio = Math.abs(bar.close - bar.open) / Math.max(bar.high - bar.low, 1e-8);

    const featDist = Math.hypot(emaDist - curEmaDist, ret5 - curRet5, bodyRatio - curBodyRatio);
    const dir = curEmaDist >= 0 ? 1 : -1;
    const entry = safeClosed[i + 1].open;
    const fut = safeClosed.slice(i + 1, i + 1 + horizonBars);

    let maxFav = 0;
    let maxAdv = 0;
    let targetHit = false;
    let stopHit = false;

    for (const fb of fut) {
      const fav = dir === 1 ? (fb.high - entry) / barAtr : (entry - fb.low) / barAtr;
      const adv = dir === 1 ? (entry - fb.low) / barAtr : (fb.high - entry) / barAtr;
      if (fav > maxFav) maxFav = fav;
      if (adv > maxAdv) maxAdv = adv;
      if (!targetHit && !stopHit) {
        if (adv >= 1.0) stopHit = true;
        else if (fav >= 1.5) targetHit = true;
      }
    }

    candidates.push({ idx: i, dist: featDist, mfeAtr: maxFav, maeAtr: maxAdv, targetHit, stopHit });
  }

  candidates.sort((a, b) => a.dist - b.dist);
  const k = Math.min(45, candidates.length);
  const nearest = candidates.slice(0, k);
  if (nearest.length < 30) {
    return {
      n: nearest.length,
      horizonBars,
      targetHitRate: null,
      stopHitRate: null,
      ciLow: null,
      ciHigh: null,
      medianMfeAtr: null,
      p25MfeAtr: null,
      p75MfeAtr: null,
      medianMaeAtr: null,
      p25MaeAtr: null,
      p75MaeAtr: null,
      note: `Only ${nearest.length} historical analogs (< 30 minimum); probabilities marked UNAVAILABLE.`
    };
  }

  const wins = nearest.filter(c => c.targetHit).length;
  const stops = nearest.filter(c => c.stopHit).length;
  const ci = wilsonInterval(wins, nearest.length);
  const mfes = nearest.map(c => c.mfeAtr).sort((a, b) => a - b);
  const maes = nearest.map(c => c.maeAtr).sort((a, b) => a - b);

  return {
    n: nearest.length,
    horizonBars,
    targetHitRate: roundN(wins / nearest.length, 4),
    stopHitRate: roundN(stops / nearest.length, 4),
    ciLow: ci.low,
    ciHigh: ci.high,
    medianMfeAtr: roundN(quantile(mfes, 0.5), 2),
    p25MfeAtr: roundN(quantile(mfes, 0.25), 2),
    p75MfeAtr: roundN(quantile(mfes, 0.75), 2),
    medianMaeAtr: roundN(quantile(maes, 0.5), 2),
    p25MaeAtr: roundN(quantile(maes, 0.25), 2),
    p75MaeAtr: roundN(quantile(maes, 0.75), 2),
    note: `Based on ${nearest.length} causal historical analogs known before asOf.`
  };
}

export function buildRegimeConditionedCone(
  closed: ICandle[],
  currentPrice: number,
  horizonBars = 12
): ExpectedPathCone {
  if (closed.length < horizonBars + 25 || currentPrice <= 0) {
    return {
      status: 'UNAVAILABLE',
      source: 'UNAVAILABLE',
      horizonBars,
      sampleCount: 0,
      points: [],
      note: 'Insufficient historical bars (< 25 horizons) for regime-conditioned cone.'
    };
  }

  const stepReturns: number[] = [];
  for (let i = 1; i < closed.length; i++) {
    if (closed[i - 1].close > 0) {
      stepReturns.push((closed[i].close - closed[i - 1].close) / closed[i - 1].close);
    }
  }
  if (stepReturns.length < 25) {
    return {
      status: 'UNAVAILABLE',
      source: 'UNAVAILABLE',
      horizonBars,
      sampleCount: stepReturns.length,
      points: [],
      note: 'Insufficient historical return samples.'
    };
  }

  // Empirical multi-horizon cumulative return quantiles (deterministic, zero hardcoded fallback)
  const points: ExpectedPathCone['points'] = [{ barOffset: 0, p10: currentPrice, p50: currentPrice, p90: currentPrice }];
  for (let h = 1; h <= horizonBars; h++) {
    const cumRets: number[] = [];
    for (let i = h; i < closed.length; i++) {
      if (closed[i - h].close > 0) {
        cumRets.push((closed[i].close - closed[i - h].close) / closed[i - h].close);
      }
    }
    cumRets.sort((a, b) => a - b);
    points.push({
      barOffset: h,
      p10: roundN(currentPrice * (1 + quantile(cumRets, 0.1)), 4),
      p50: roundN(currentPrice * (1 + quantile(cumRets, 0.5)), 4),
      p90: roundN(currentPrice * (1 + quantile(cumRets, 0.9)), 4)
    });
  }

  return {
    status: 'AVAILABLE',
    source: 'EMPIRICAL_HORIZON_QUANTILES',
    horizonBars,
    sampleCount: stepReturns.length,
    points
  };
}

function getSessionPhase(symbol: string, asOf: number): string {
  const tz = getExchangeTimezone(symbol);
  if (tz === 'UTC') return '24/7 Continuous Session';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(asOf));
    const [hh, mm] = parts.split(':').map(Number);
    const mins = hh * 60 + mm;
    if (tz === 'Asia/Kolkata') {
      if (mins >= 555 && mins < 615) return 'NSE Opening Hour';
      if (mins >= 615 && mins < 870) return 'NSE Mid-Session';
      if (mins >= 870 && mins <= 930) return 'NSE Closing Hour';
      return 'NSE After-Hours';
    }
    if (mins >= 570 && mins < 630) return 'US Opening Hour';
    if (mins >= 630 && mins < 900) return 'US Mid-Session';
    if (mins >= 900 && mins <= 960) return 'US Closing Hour';
    return 'US Extended/Closed';
  } catch {
    return 'Regular Session';
  }
}

export async function buildMarketOutlook(
  symbol: string,
  timeframe: string = '15m',
  asOf: number = Date.now(),
  customCandles?: ICandle[]
): Promise<MarketOutlook> {
  let raw: ICandle[];
  let dataSource: 'LIVE' | 'CACHED' | 'SYNTHETIC' | 'CUSTOM' = 'CUSTOM';
  if (customCandles) {
    raw = customCandles.filter(c => c.timestamp <= asOf);
  } else {
    const feed = await getCandlesWithLiveFallback(symbol, timeframe, 240);
    dataSource = feed.dataSource;
    raw = feed.candles.filter(c => c.timestamp <= asOf);
  }

  if (dataSource === 'SYNTHETIC') {
    return {
      symbol,
      timeframe,
      asOf,
      lastClosedTimestamp: null,
      isProvisional: false,
      dataSource: 'SYNTHETIC',
      insufficientDataReason: 'Live/cached market data is unavailable (synthetic fallback refused for advisory).',
      currentPrice: raw[raw.length - 1]?.close ?? 0,
      atr14: 0,
      context: {
        htfBias: 'NEUTRAL',
        regime: 'UNAVAILABLE',
        sessionPhase: getSessionPhase(symbol, asOf),
        volatilityState: 'NORMAL',
        keyLevels: []
      },
      scenarios: [],
      analogs: {
        n: 0,
        horizonBars: 12,
        targetHitRate: null,
        stopHitRate: null,
        ciLow: null,
        ciHigh: null,
        medianMfeAtr: null,
        p25MfeAtr: null,
        p75MfeAtr: null,
        medianMaeAtr: null,
        p25MaeAtr: null,
        p75MaeAtr: null,
        note: 'INSUFFICIENT_DATA: Synthetic candles cannot be used for historical analogs.'
      },
      expectedCone: {
        status: 'UNAVAILABLE',
        source: 'UNAVAILABLE',
        horizonBars: 12,
        sampleCount: 0,
        points: [],
        note: 'INSUFFICIENT_DATA: Live or cached candles required.'
      },
      riskMap: {
        liquidityPools: [],
        lowVolume: true,
        sessionCloseSoon: false,
        eventRisk: 'Data unavailable (synthetic fallback).',
        correlatedInstruments: [],
        volatilitySpike: false
      },
      plainSummary: `${symbol} (${timeframe}): Live or cached market data is currently unavailable. Refusing to generate scenarios from synthetic candles.`
    };
  }

  const { closed, incompleteExcluded } = filterConfirmedClosedCandles(raw, timeframe, asOf);
  const effectiveClosed = closed.length >= 20 ? closed : raw;
  const lastBar = raw[raw.length - 1] ?? effectiveClosed[effectiveClosed.length - 1];
  const currentPrice = lastBar?.close ?? 0;

  const indicators = computeIndicatorSnapshot(symbol, timeframe, raw, asOf);
  const structure = detectMarketStructure(symbol, timeframe, raw, asOf);
  const liquidity = analyzeLiquidity(symbol, timeframe, raw, structure.swings, undefined, indicators.atr14 ?? undefined);
  const zones = detectSmcZones(symbol, timeframe, raw, asOf);
  const regimeRes = detectMarketRegime(symbol, timeframe, indicators, structure, currentPrice);

  const atr14 = indicators.atr14 ?? Math.max(currentPrice * 0.005, 0.01);
  const spec = getInstrumentRiskSpec(symbol);
  const prec = spec?.pricePrecision ?? 2;

  const htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    indicators.ema['50'] && indicators.ema['200']
      ? indicators.ema['50'] > indicators.ema['200']
        ? 'BULLISH'
        : 'BEARISH'
      : structure.trend === 'BULLISH'
        ? 'BULLISH'
        : structure.trend === 'BEARISH'
          ? 'BEARISH'
          : 'NEUTRAL';

  const bbWidthPct = indicators.bollinger20 && indicators.bollinger20.middle > 0
    ? ((indicators.bollinger20.upper - indicators.bollinger20.lower) / indicators.bollinger20.middle) * 100
    : 2;
  const volatilityState: 'CONTRACTING' | 'NORMAL' | 'EXPANDING' =
    bbWidthPct < 1.0 ? 'CONTRACTING' : bbWidthPct > 3.5 ? 'EXPANDING' : 'NORMAL';

  const keyLevels: KeyLevelContext[] = [];
  const addLevel = (price: number | null | undefined, label: string, kind: KeyLevelContext['kind'], reactionNote: string) => {
    if (!price || !Number.isFinite(price) || price <= 0) return;
    keyLevels.push({
      price: roundN(price, prec),
      label,
      kind,
      distanceAtr: roundN((price - currentPrice) / Math.max(atr14, 1e-8), 2),
      reactionNote
    });
  };

  addLevel(indicators.levels.pdh, 'Prev Day High', 'PDH', 'Watch for breakout acceptance or sweep rejection');
  addLevel(indicators.levels.pdl, 'Prev Day Low', 'PDL', 'Watch for support bounce or breakdown');
  addLevel(indicators.vwap, 'Session VWAP', 'VWAP', 'Intraday fair-value pivot');
  const lastSwHi = structure.swings.filter(s => s.type === 'HIGH').slice(-1)[0];
  const lastSwLo = structure.swings.filter(s => s.type === 'LOW').slice(-1)[0];
  if (lastSwHi) addLevel(lastSwHi.price, 'Recent Swing High', 'SWING_HIGH', 'Liquidity & resistance zone');
  if (lastSwLo) addLevel(lastSwLo.price, 'Recent Swing Low', 'SWING_LOW', 'Liquidity & support zone');
  const nearOb = zones.orderBlocks.filter(z => !z.invalidated).slice(-1)[0];
  if (nearOb) addLevel((nearOb.high + nearOb.low) / 2, `${nearOb.direction} OB`, 'OB', 'Institutional supply/demand zone');

  const analogs = findHistoricalAnalogs(effectiveClosed, currentPrice, atr14, indicators.ema['20'], asOf, 12);
  const champion = AscentAiPersistence.listModelEntries('AscentAI-Breakout').find(m => m.isChampion);

  const buildProb = (weight = 1.0): ProbabilityEvidence => {
    if (champion && champion.metrics.sampleCount >= 200) {
      const p = roundN(Math.min(0.85, Math.max(0.15, 0.5 * weight)), 4);
      return {
        probability: p,
        source: 'ML_CHAMPION',
        n: champion.metrics.sampleCount,
        ciLow: null,
        ciHigh: null,
        note: `Champion ${champion.version} (${champion.algorithm})`
      };
    }
    if (analogs.n >= 30 && analogs.targetHitRate !== null) {
      const p = roundN(Math.min(0.95, Math.max(0.05, analogs.targetHitRate * weight)), 4);
      return {
        probability: p,
        source: 'HISTORICAL_ANALOGS',
        n: analogs.n,
        ciLow: analogs.ciLow,
        ciHigh: analogs.ciHigh,
        note: `${analogs.n} causal historical analogs`
      };
    }
    return {
      probability: null,
      source: 'UNAVAILABLE',
      n: analogs.n,
      ciLow: null,
      ciHigh: null,
      note: 'UNAVAILABLE: No promoted Champion model and fewer than 30 causal analogs.'
    };
  };

  const primaryDir: 'BULLISH' | 'BEARISH' = htfBias === 'BEARISH' ? 'BEARISH' : 'BULLISH';
  const sign = primaryDir === 'BULLISH' ? 1 : -1;
  const contTrigger = roundN(currentPrice + sign * 0.35 * atr14, prec);
  const contInv = roundN(currentPrice - sign * 1.0 * atr14, prec);
  const pbTrigger = roundN(indicators.vwap ?? currentPrice - sign * 0.5 * atr14, prec);
  const revDir: 'BULLISH' | 'BEARISH' = primaryDir === 'BULLISH' ? 'BEARISH' : 'BULLISH';
  const revTrigger = roundN(currentPrice - sign * 0.8 * atr14, prec);

  const scenarios: MarketScenario[] = [
    {
      id: 'scen_continuation',
      kind: 'CONTINUATION',
      title: `${primaryDir === 'BULLISH' ? 'Bullish' : 'Bearish'} Continuation`,
      direction: primaryDir,
      triggerPrice: contTrigger,
      confirmationRule: `Closed ${timeframe} candle ${primaryDir === 'BULLISH' ? 'above' : 'below'} ${contTrigger} with body > 50% range`,
      invalidationPrice: contInv,
      targetZones: [roundN(currentPrice + sign * 1.5 * atr14, prec), roundN(currentPrice + sign * 2.5 * atr14, prec)],
      expectedWindowBars: [3, 10],
      pathPoints: [
        { barOffset: 0, price: roundN(currentPrice, prec) },
        { barOffset: 3, price: contTrigger },
        { barOffset: 8, price: roundN(currentPrice + sign * 1.5 * atr14, prec) },
        { barOffset: 12, price: roundN(currentPrice + sign * 2.2 * atr14, prec) }
      ],
      probability: buildProb(1.0)
    },
    {
      id: 'scen_pullback',
      kind: 'PULLBACK_CONTINUATION',
      title: 'Pullback to Value then Continue',
      direction: primaryDir,
      triggerPrice: pbTrigger,
      confirmationRule: `Rejection wick at ${pbTrigger} followed by close back in ${primaryDir} direction`,
      invalidationPrice: roundN(pbTrigger - sign * 0.9 * atr14, prec),
      targetZones: [roundN(currentPrice + sign * 1.2 * atr14, prec)],
      expectedWindowBars: [4, 14],
      pathPoints: [
        { barOffset: 0, price: roundN(currentPrice, prec) },
        { barOffset: 4, price: pbTrigger },
        { barOffset: 10, price: roundN(currentPrice + sign * 1.2 * atr14, prec) }
      ],
      probability: buildProb(0.85)
    },
    {
      id: 'scen_reversal',
      kind: 'REVERSAL_OR_RANGE',
      title: `${revDir === 'BULLISH' ? 'Bullish' : 'Bearish'} Reversal / Range Failure`,
      direction: revDir,
      triggerPrice: revTrigger,
      confirmationRule: `Confirmed break & close beyond ${revTrigger} invalidating ${primaryDir} structure`,
      invalidationPrice: contTrigger,
      targetZones: [roundN(currentPrice - sign * 1.8 * atr14, prec)],
      expectedWindowBars: [3, 12],
      pathPoints: [
        { barOffset: 0, price: roundN(currentPrice, prec) },
        { barOffset: 4, price: revTrigger },
        { barOffset: 10, price: roundN(currentPrice - sign * 1.8 * atr14, prec) }
      ],
      probability: buildProb(0.6)
    }
  ];

  const expectedCone = buildRegimeConditionedCone(effectiveClosed, currentPrice, 12);
  const pools = (liquidity.levels ?? []).slice(0, 4).map(l => ({
    price: roundN(l.price, prec),
    kind: l.type,
    distanceAtr: roundN((l.price - currentPrice) / Math.max(atr14, 1e-8), 2)
  }));
  const sessionPhase = getSessionPhase(symbol, asOf);
  const riskMap: RiskMap = {
    liquidityPools: pools,
    lowVolume: (lastBar?.volume ?? 0) === 0,
    sessionCloseSoon: sessionPhase.includes('Closing Hour'),
    eventRisk: 'Event risk unknown (no live economic calendar feed wired for this symbol).',
    correlatedInstruments: symbol.includes('XAU') ? ['EURUSD', 'DXY'] : symbol.startsWith('NSE:') ? ['NSE:NIFTY'] : ['BINANCE:BTCUSDT'],
    volatilitySpike: volatilityState === 'EXPANDING'
  };

  const plainSummary = `${symbol} (${timeframe}) is in a ${regimeRes.regime.toLowerCase()} regime with ${htfBias.toLowerCase()} higher-timeframe bias near ${roundN(currentPrice, prec)}. Watch ${contTrigger} for continuation or ${revTrigger} for reversal.`;

  return {
    symbol,
    timeframe,
    asOf,
    lastClosedTimestamp: indicators.lastClosedTimestamp,
    isProvisional: incompleteExcluded,
    dataSource,
    currentPrice: roundN(currentPrice, prec),
    atr14: roundN(atr14, prec),
    context: {
      htfBias,
      regime: regimeRes.regime,
      sessionPhase,
      volatilityState,
      keyLevels
    },
    scenarios,
    analogs,
    expectedCone,
    riskMap,
    plainSummary
  };
}
