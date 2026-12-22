import { ICandle } from '../chart/models/chart-models';
import {
  BiasDirection,
  DetectedChartPattern,
  FvgZone,
  GroundedWarning,
  OptionsStrategyRec,
  OrderBlockZone,
  PositionSizingResult,
  SrWindowDays,
  TradePlan,
  TradeSide,
  TradingBrainAnalysis,
  TrailingSlConfig,
  VaultNode,
} from './trading-brain.models';
import { calcAtrSeries, detectChartPatterns, detectSwingPoints, detectWindowedSrZones } from './chart-pattern-detector';

export const VAULT_NODES: VaultNode[] = [
  { id: 'tick_stream', label: 'Live Tick Stream', group: 'input', ref: 'Live Feed' },
  { id: 'mtf_filter', label: 'MTF Aggregator', group: 'input', ref: '[[moving-averages]]' },
  { id: 'trend', label: 'Trend & Dow Structure', group: 'structure', ref: '[[trend]]' },
  { id: 'sr_levels', label: '1D/2D Main & Sub S/R', group: 'structure', ref: '[[support-and-resistance]]' },
  { id: 'retracements', label: '33/50/66% Retrace', group: 'structure', ref: '[[percentage-retracements]]' },
  { id: 'ict_ob', label: 'ICT Order Blocks*', group: 'structure', ref: '[[smart-money-concepts-ict]]' },
  { id: 'ict_fvg', label: 'ICT Fair Value Gaps*', group: 'structure', ref: '[[smart-money-concepts-ict]]' },
  { id: 'ict_liq', label: 'BSL/SSL Sweeps*', group: 'structure', ref: '[[smart-money-concepts-ict]]' },
  { id: 'ict_ote', label: 'OTE 62–79% (70.5%)*', group: 'structure', ref: '[[smart-money-concepts-ict]]' },
  { id: 'chart_pat', label: 'Chart Patterns (H&S/W/Tri)', group: 'pattern', ref: '[[head-and-shoulders]]' },
  { id: 'ma_4918', label: 'EMA 4-9-18 Stack', group: 'indicator', ref: '[[moving-averages]]' },
  { id: 'bollinger', label: 'Bollinger Squeeze', group: 'indicator', ref: '[[bollinger-bands]]' },
  { id: 'rsi', label: 'RSI 14 & Failure Swing', group: 'indicator', ref: '[[relative-strength-index]]' },
  { id: 'macd', label: 'MACD 12-26-9', group: 'indicator', ref: '[[macd]]' },
  { id: 'killzone', label: 'Session Killzone', group: 'context', ref: '[[smart-money-concepts-ict]]' },
  { id: 'confluence', label: 'Confluence Score (0-100)', group: 'scoring', ref: 'Graphify Hub' },
  { id: 'risk_math', label: '2% Sizing & Trailing SL', group: 'execution', ref: '[[position-sizing-formulas-and-drawdown-math]]' },
  { id: 'options', label: 'Options Selector', group: 'execution', ref: '[[options-payoff-formulas-reference]]' },
];

export const GROUNDED_WARNINGS: GroundedWarning[] = [
  {
    id: 'sebi_fo',
    title: 'SEBI F&O Reality Check',
    text: '92.8% of individual F&O traders lost money across FY22–FY24.',
    ref: '[[nifty-fo-strategies-and-sebi-data]]',
  },
  {
    id: 'ict_unverified',
    title: 'ICT / SMC Heuristic Caveat',
    text: 'Discretionary heuristics without peer-reviewed edge — validate ≥100 trades before risking capital.',
    ref: '[[smart-money-concepts-ict]]',
  },
];

function roundP(n: number, ref?: number): number {
  const r = ref ?? Math.abs(n);
  if (r >= 10) return Math.round((n + Number.EPSILON) * 100) / 100;
  if (r >= 1) return Math.round((n + Number.EPSILON) * 1000) / 1000;
  return Math.round((n + Number.EPSILON) * 100000) / 100000;
}

export function calcSMA(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function calcEMA(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i++) {
    out[i] = values[i] * k + (out[i - 1] as number) * (1 - k);
  }
  return out;
}

function calcBollinger(closes: number[], period = 20, mult = 2) {
  const mid = calcSMA(closes, period);
  const bw: Array<number | null> = new Array(closes.length).fill(null);
  let lastUpper: number | null = null;
  let lastLower: number | null = null;
  let lastMid: number | null = null;

  for (let i = period - 1; i < closes.length; i++) {
    const mean = mid[i] as number;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (closes[j] - mean) ** 2;
    const sd = Math.sqrt(sq / period);
    const u = mean + mult * sd;
    const l = mean - mult * sd;
    bw[i] = mean > 0 ? ((u - l) / mean) * 100 : 0;
    if (i === closes.length - 1) {
      lastUpper = u;
      lastLower = l;
      lastMid = mean;
    }
  }

  const validBW = bw.filter((v): v is number => v !== null);
  const lastBW = validBW.length ? validBW[validBW.length - 1] : null;
  let isSqueeze = false;
  let isWide = false;
  if (validBW.length >= 10 && lastBW !== null) {
    const sorted = validBW.slice(-30).slice().sort((a, b) => a - b);
    isSqueeze = lastBW <= sorted[Math.floor(sorted.length * 0.2)];
    isWide = lastBW >= sorted[Math.floor(sorted.length * 0.85)];
  }
  const lastClose = closes[closes.length - 1];
  let position = 'INSIDE';
  if (lastUpper !== null && lastClose >= lastUpper) position = 'UPPER_BAND';
  else if (lastLower !== null && lastClose <= lastLower) position = 'LOWER_BAND';
  else if (lastMid !== null && lastClose > lastMid) position = 'UPPER_HALF';
  else if (lastMid !== null && lastClose < lastMid) position = 'LOWER_HALF';
  return { position, isSqueeze, isWide, lastBW };
}

function calcRSI(closes: number[], period = 14) {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) {
    return { value: null as number | null, zone: 'WARMING', failureSwing: null as any, divergence: null as any };
  }
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  const value = out[out.length - 1];
  let zone = 'NEUTRAL';
  if (value !== null) {
    if (value >= 70) zone = 'OVERBOUGHT';
    else if (value <= 30) zone = 'OVERSOLD';
    else if (value >= 55) zone = 'BULLISH_MOM';
    else if (value <= 45) zone = 'BEARISH_MOM';
  }

  let failureSwing: { type: 'BULLISH' | 'BEARISH'; detail: string } | null = null;
  let divergence: { type: 'BULLISH' | 'BEARISH'; detail: string } | null = null;
  const startIdx = Math.max(period, closes.length - 28);
  const troughs: Array<{ i: number; rsi: number; price: number }> = [];
  const peaks: Array<{ i: number; rsi: number; price: number }> = [];
  for (let i = startIdx + 1; i < closes.length - 1; i++) {
    if (out[i] === null || out[i - 1] === null || out[i + 1] === null) continue;
    if ((out[i] as number) <= (out[i - 1] as number) && (out[i] as number) <= (out[i + 1] as number)) {
      troughs.push({ i, rsi: out[i] as number, price: closes[i] });
    }
    if ((out[i] as number) >= (out[i - 1] as number) && (out[i] as number) >= (out[i + 1] as number)) {
      peaks.push({ i, rsi: out[i] as number, price: closes[i] });
    }
  }
  if (troughs.length >= 2 && value !== null) {
    const t1 = troughs[troughs.length - 2];
    const t2 = troughs[troughs.length - 1];
    if (t1.rsi < 38 && t2.rsi > t1.rsi && t2.price <= t1.price * 1.002) {
      divergence = { type: 'BULLISH', detail: `Price ${roundP(t2.price)} vs ${roundP(t1.price)}, RSI ${roundP(t1.rsi)}→${roundP(t2.rsi)}` };
    }
    if (t1.rsi < 35 && t2.rsi > t1.rsi) {
      const bp = peaks.filter((p) => p.i > t1.i && p.i < t2.i);
      if (bp.length && value > bp[bp.length - 1].rsi) {
        failureSwing = { type: 'BULLISH', detail: `RSI broke above peak (${roundP(bp[bp.length - 1].rsi)})` };
      }
    }
  }
  if (peaks.length >= 2 && value !== null) {
    const p1 = peaks[peaks.length - 2];
    const p2 = peaks[peaks.length - 1];
    if (p1.rsi > 62 && p2.rsi < p1.rsi && p2.price >= p1.price * 0.998) {
      divergence = { type: 'BEARISH', detail: `Price ${roundP(p2.price)} vs ${roundP(p1.price)}, RSI ${roundP(p1.rsi)}→${roundP(p2.rsi)}` };
    }
    if (p1.rsi > 65 && p2.rsi < p1.rsi) {
      const bt = troughs.filter((t) => t.i > p1.i && t.i < p2.i);
      if (bt.length && value < bt[bt.length - 1].rsi) {
        failureSwing = { type: 'BEARISH', detail: `RSI broke below trough (${roundP(bt[bt.length - 1].rsi)})` };
      }
    }
  }
  return { value, zone, failureSwing, divergence };
}

function calcMACD(closes: number[], fast = 12, slow = 26, sig = 9) {
  const emaF = calcEMA(closes, fast);
  const emaS = calcEMA(closes, slow);
  const macdLine: Array<number | null> = new Array(closes.length).fill(null);
  const validM: number[] = [];
  const validIdx: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (emaF[i] !== null && emaS[i] !== null) {
      macdLine[i] = (emaF[i] as number) - (emaS[i] as number);
      validM.push(macdLine[i] as number);
      validIdx.push(i);
    }
  }
  const signalLine: Array<number | null> = new Array(closes.length).fill(null);
  const hist: Array<number | null> = new Array(closes.length).fill(null);
  if (validM.length >= sig) {
    const sVals = calcEMA(validM, sig);
    for (let j = 0; j < sVals.length; j++) {
      const idx = validIdx[j];
      signalLine[idx] = sVals[j];
      if (sVals[j] !== null) hist[idx] = (macdLine[idx] as number) - (sVals[j] as number);
    }
  }
  const n = closes.length - 1;
  const m = macdLine[n], s = signalLine[n], h = hist[n];
  const pm = n > 0 ? macdLine[n - 1] : null, ps = n > 0 ? signalLine[n - 1] : null, ph = n > 0 ? hist[n - 1] : null;
  let crossover: string | null = null;
  if (m !== null && s !== null && pm !== null && ps !== null) {
    if (pm <= ps && m > s) crossover = m < 0 ? 'BULLISH_EXTREME' : 'BULLISH';
    else if (pm >= ps && m < s) crossover = m > 0 ? 'BEARISH_EXTREME' : 'BEARISH';
  }
  let histTurn: string | null = null;
  if (h !== null && ph !== null && n > 1 && hist[n - 2] !== null) {
    const p2h = hist[n - 2] as number;
    if (h > ph && ph <= p2h) histTurn = 'BULLISH_TURN';
    else if (h < ph && ph >= p2h) histTurn = 'BEARISH_TURN';
  }
  return { crossover, histTurn };
}

export function getSessionContext(dateObj = new Date()) {
  const utcMs = dateObj.getTime() + dateObj.getTimezoneOffset() * 60000;
  const ist = new Date(utcMs + 5.5 * 3600 * 1000);
  const mins = ist.getHours() * 60 + ist.getMinutes();

  let name = 'Off-Session / Asian Range';
  let inKillzone = false;
  let score = 6;
  let note = 'Lower institutional liquidity — watch range boundaries.';

  if (mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30) {
    if (mins <= 10 * 60 + 15 || mins >= 14 * 60 + 30) {
      name = 'NSE Opening/Closing Drive';
      inKillzone = true;
      score = 15;
      note = 'High Indian equity & F&O volatility window (IST).';
    } else if (mins >= 11 * 60 + 30 && mins <= 14 * 60 + 30) {
      name = 'London Killzone / NSE Mid-Day';
      inKillzone = true;
      score = 12;
      note = 'Overlap liquidity window (~11:30–14:30 IST).';
    } else {
      name = 'NSE Active Cash Session';
      inKillzone = true;
      score = 10;
      note = 'Standard NSE hours (09:15–15:30 IST).';
    }
  } else if (mins >= 16 * 60 + 30 && mins <= 19 * 60 + 30) {
    name = 'NY AM Killzone';
    inKillzone = true;
    score = 15;
    note = 'Prime global FX / Metals / US liquidity window.';
  } else if (mins >= 19 * 60 + 30 && mins <= 21 * 60 + 30) {
    name = 'London Close Window';
    inKillzone = true;
    score = 11;
    note = 'Profit-taking / reversal window.';
  }

  const pad = (v: number) => String(v).padStart(2, '0');
  return { name, inKillzone, score, note, istTime: `${pad(ist.getHours())}:${pad(ist.getMinutes())}:${pad(ist.getSeconds())} IST` };
}

export function calculatePositionSize(params: {
  capital: number;
  riskPct: number;
  entry: number;
  stopLoss: number;
  target: number;
  lotSize?: number;
  concurrentPositions?: number;
}): PositionSizingResult {
  const safeCap = Math.max(1, Number(params.capital) || 100000);
  const safeRiskPct = Math.max(0.1, Number(params.riskPct) || 2);
  const maxLoss = safeCap * (safeRiskPct / 100);
  const riskPerUnit = Math.max(Math.abs(params.entry - params.stopLoss), 0.0001);
  const rewardPerUnit = Math.abs(params.target - params.entry);
  const rr = rewardPerUnit / riskPerUnit;
  const shares = Math.floor(maxLoss / riskPerUnit);
  const capitalDeployed = shares * params.entry;
  const conc = params.concurrentPositions || 1;
  const perPosCap = conc > 1 ? safeCap / conc : safeCap;
  const sharesDiversified = Math.floor(Math.min(shares, perPosCap / Math.max(params.entry, 0.0001)));
  const lotSize = params.lotSize ?? 1;
  const lotsAllowed = lotSize > 0 ? Math.floor(shares / lotSize) : 0;
  const actualRisk = shares * riskPerUnit;

  const warnings: string[] = [];
  if (safeRiskPct > 2) warnings.push(`Risk ${safeRiskPct}% exceeds vault recommended ≤ 2% cap.`);
  if (capitalDeployed > safeCap) warnings.push(`Notional exceeds capital (leverage needed).`);
  if (rr < 1.5) warnings.push(`Reward:Risk (${roundP(rr)}:1) below 1.5:1.`);

  return {
    maxLoss: roundP(maxLoss),
    riskPerUnit: roundP(riskPerUnit, params.entry),
    rewardPerUnit: roundP(rewardPerUnit, params.entry),
    rr: Math.round(rr * 100) / 100,
    shares,
    sharesDiversified,
    capitalDeployed: roundP(capitalDeployed),
    lotsAllowed,
    actualRisk: roundP(actualRisk),
    warnings,
  };
}

export function selectOptionsStrategy(bias: BiasDirection, ivRegime = 'NORMAL'): OptionsStrategyRec {
  const iv = ivRegime.toUpperCase();
  if (bias === 'BULLISH') {
    if (iv === 'HIGH') {
      return {
        name: 'Bull Put Credit Spread',
        tier: 'Veteran',
        legs: 'Sell K2 Put + Buy K1 Put',
        breakeven: 'K2 − Net Credit',
        maxProfit: 'Net Credit',
        maxLoss: '(K2 − K1) − Credit',
        rationale: 'High IV favors defined-risk credit selling (theta + vega crush).',
      };
    }
    return {
      name: 'Bull Call Debit Spread',
      tier: 'Veteran',
      legs: 'Buy K1 Call + Sell K2 Call',
      breakeven: 'K1 + Net Debit',
      maxProfit: '(K2 − K1) − Debit',
      maxLoss: 'Net Debit',
      rationale: 'Controlled theta drag with defined directional upside.',
    };
  }
  if (bias === 'BEARISH') {
    if (iv === 'HIGH') {
      return {
        name: 'Bear Call Credit Spread',
        tier: 'Veteran',
        legs: 'Sell K1 Call + Buy K2 Call',
        breakeven: 'K1 + Net Credit',
        maxProfit: 'Net Credit',
        maxLoss: '(K2 − K1) − Credit',
        rationale: 'High IV favors capped-risk bearish credit spread.',
      };
    }
    return {
      name: 'Bear Put Debit Spread',
      tier: 'Veteran',
      legs: 'Buy K2 Put + Sell K1 Put',
      breakeven: 'K2 − Net Debit',
      maxProfit: '(K2 − K1) − Debit',
      maxLoss: 'Net Debit',
      rationale: 'Defined-risk bearish play reducing vega/theta cost.',
    };
  }
  return {
    name: iv === 'HIGH' ? 'Iron Condor' : 'Stand Aside / Squeeze Watch',
    tier: iv === 'HIGH' ? 'Pro' : 'Discipline Filter',
    legs: iv === 'HIGH' ? 'Bull Put + Bear Call Spread' : 'No trade — await breakout',
    breakeven: iv === 'HIGH' ? 'Short strikes ± Credit' : 'N/A',
    maxProfit: iv === 'HIGH' ? 'Net Credit' : 'N/A',
    maxLoss: iv === 'HIGH' ? 'Wing − Credit' : '0',
    rationale: iv === 'HIGH' ? 'Neutral range with elevated IV.' : 'Avoid whipsaws in low-IV chop.',
  };
}

/**
 * Create a structured TradePlan (Entry, SL, TP1, TP2, Trailing SL) from either a Chart Pattern
 * or the live Trading Brain analysis!
 */
export function buildTradePlan(params: {
  symbol: string;
  side: TradeSide;
  entry: number;
  initialStopLoss: number;
  tp1: number;
  tp2: number;
  atr: number;
  pattern?: DetectedChartPattern;
}): TradePlan {
  const ref = params.entry;
  const risk = Math.max(Math.abs(params.entry - params.initialStopLoss), ref * 0.0005);
  const rr1 = Math.round((Math.abs(params.tp1 - params.entry) / risk) * 100) / 100;
  const rr2 = Math.round((Math.abs(params.tp2 - params.entry) / risk) * 100) / 100;
  const now = Date.now();
  return {
    symbol: params.symbol,
    side: params.side,
    sourcePatternId: params.pattern?.id,
    sourcePatternName: params.pattern?.name,
    entry: roundP(params.entry, ref),
    initialStopLoss: roundP(params.initialStopLoss, ref),
    trailingStopLoss: roundP(params.initialStopLoss, ref),
    tp1: roundP(params.tp1, ref),
    tp2: roundP(params.tp2, ref),
    atr: roundP(params.atr, ref),
    riskPerUnit: roundP(risk, ref),
    rrTp1: rr1,
    rrTp2: rr2,
    tp1Hit: false,
    tp2Hit: false,
    slHit: false,
    movedToBreakeven: false,
    highestPriceSinceEntry: params.entry,
    lowestPriceSinceEntry: params.entry,
    status: 'PLANNED',
    lockedPnlPerUnit: 0,
    lockedRMultiple: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Ratchets Trailing SL strictly in the favorable direction on every price update.
 * Never loosens the stop loss!
 */
export function updateTrailingSl(
  plan: TradePlan,
  currentPrice: number,
  candles: ICandle[],
  cfg: TrailingSlConfig
): TradePlan {
  const next: TradePlan = { ...plan, updatedAt: Date.now() };
  if (next.slHit || next.tp2Hit) return next;

  next.highestPriceSinceEntry = Math.max(next.highestPriceSinceEntry, currentPrice);
  next.lowestPriceSinceEntry = Math.min(next.lowestPriceSinceEntry, currentPrice);

  const liveAtr = calcAtrSeries(candles, 14) || next.atr || currentPrice * 0.004;
  next.atr = roundP(liveAtr, currentPrice);

  if (next.side === 'LONG') {
    if (currentPrice >= next.tp2) {
      next.tp1Hit = true;
      next.tp2Hit = true;
      next.status = 'TP2_HIT';
    } else if (currentPrice >= next.tp1) {
      next.tp1Hit = true;
      if (cfg.moveToBreakevenAtTp1 && next.trailingStopLoss < next.entry) {
        next.trailingStopLoss = next.entry;
        next.movedToBreakeven = true;
      }
      next.status = next.movedToBreakeven ? 'TP1_HIT_BE' : 'TRAILING';
    } else {
      next.status = cfg.enabled ? 'ACTIVE' : 'PLANNED';
    }

    if (cfg.enabled && !next.tp2Hit) {
      let candidate = next.trailingStopLoss;
      if (cfg.mode === 'ATR') {
        candidate = next.highestPriceSinceEntry - liveAtr * Math.max(0.4, cfg.atrMultiplier);
      } else if (cfg.mode === 'PERCENT') {
        candidate = next.highestPriceSinceEntry * (1 - Math.max(0.05, cfg.percentTrail) / 100);
      } else if (cfg.mode === 'STRUCTURE') {
        const sw = detectSwingPoints(candles.slice(-30), 2, 2);
        if (sw.lows.length > 0) {
          candidate = sw.lows[sw.lows.length - 1].price - liveAtr * 0.2;
        }
      }
      if (candidate > next.trailingStopLoss && candidate < currentPrice) {
        next.trailingStopLoss = roundP(candidate, currentPrice);
        if (!next.tp1Hit) next.status = 'TRAILING';
      }
    }

    if (currentPrice <= next.trailingStopLoss) {
      next.slHit = true;
      next.status = 'SL_HIT';
    }
    next.lockedPnlPerUnit = roundP(next.trailingStopLoss - next.entry, currentPrice);
  } else {
    // SHORT
    if (currentPrice <= next.tp2) {
      next.tp1Hit = true;
      next.tp2Hit = true;
      next.status = 'TP2_HIT';
    } else if (currentPrice <= next.tp1) {
      next.tp1Hit = true;
      if (cfg.moveToBreakevenAtTp1 && next.trailingStopLoss > next.entry) {
        next.trailingStopLoss = next.entry;
        next.movedToBreakeven = true;
      }
      next.status = next.movedToBreakeven ? 'TP1_HIT_BE' : 'TRAILING';
    } else {
      next.status = cfg.enabled ? 'ACTIVE' : 'PLANNED';
    }

    if (cfg.enabled && !next.tp2Hit) {
      let candidate = next.trailingStopLoss;
      if (cfg.mode === 'ATR') {
        candidate = next.lowestPriceSinceEntry + liveAtr * Math.max(0.4, cfg.atrMultiplier);
      } else if (cfg.mode === 'PERCENT') {
        candidate = next.lowestPriceSinceEntry * (1 + Math.max(0.05, cfg.percentTrail) / 100);
      } else if (cfg.mode === 'STRUCTURE') {
        const sw = detectSwingPoints(candles.slice(-30), 2, 2);
        if (sw.highs.length > 0) {
          candidate = sw.highs[sw.highs.length - 1].price + liveAtr * 0.2;
        }
      }
      if (candidate < next.trailingStopLoss && candidate > currentPrice) {
        next.trailingStopLoss = roundP(candidate, currentPrice);
        if (!next.tp1Hit) next.status = 'TRAILING';
      }
    }

    if (currentPrice >= next.trailingStopLoss) {
      next.slHit = true;
      next.status = 'SL_HIT';
    }
    next.lockedPnlPerUnit = roundP(next.entry - next.trailingStopLoss, currentPrice);
  }

  next.lockedRMultiple = next.riskPerUnit > 0 ? Math.round((next.lockedPnlPerUnit / next.riskPerUnit) * 100) / 100 : 0;
  return next;
}

export function analyzeTradingBrain(
  candles: ICandle[],
  options: {
    symbol: string;
    timeframe: string;
    srWindowDays: SrWindowDays;
    capital?: number;
    riskPct?: number;
    lotSize?: number;
  }
): TradingBrainAnalysis {
  const srAnalysis = detectWindowedSrZones(candles, options.srWindowDays, options.timeframe);
  if (candles.length < 10) {
    const p = candles[candles.length - 1]?.close ?? 0;
    return {
      ready: false,
      timestamp: Date.now(),
      symbol: options.symbol,
      timeframe: options.timeframe,
      price: roundP(p),
      delta: 0,
      deltaPct: 0,
      bias: 'NEUTRAL',
      confluenceScore: 0,
      conviction: 'LOADING BARS',
      breakdown: {
        bull: { structure: 0, pattern: 0, indicator: 0, session: 0, total: 0 },
        bear: { structure: 0, pattern: 0, indicator: 0, session: 0, total: 0 },
      },
      maAlignment: 'TANGLED',
      ema4: null,
      ema9: null,
      ema18: null,
      atr14: 0,
      bbPosition: 'INSIDE',
      bbIsSqueeze: false,
      bbIsWide: false,
      bbBandwidth: null,
      rsiValue: null,
      rsiZone: 'WARMING',
      rsiDivergence: null,
      rsiFailureSwing: null,
      macdCrossover: null,
      macdHistTurn: null,
      trend: 'RANGE',
      structureSignal: null,
      dealingRange: null,
      orderBlocks: [],
      fvgs: [],
      recentSweep: null,
      chartPatterns: [],
      srAnalysis,
      session: getSessionContext(),
      suggestedLevels: { side: 'LONG', entry: p, stopLoss: p, tp1: p, tp2: p },
      positionSizing: calculatePositionSize({ capital: options.capital ?? 100000, riskPct: options.riskPct ?? 2, entry: p || 1, stopLoss: (p || 1) * 0.99, target: (p || 1) * 1.02 }),
      optionsStrategy: selectOptionsStrategy('NEUTRAL'),
      reasons: ['Waiting for at least 10 bars...'],
      narrative: 'Collecting candles for Trading Brain analysis...',
      activeNodeIds: ['tick_stream'],
      vaultNodes: VAULT_NODES,
      warnings: GROUNDED_WARNINGS,
    };
  }

  const closes = candles.map((c) => c.close);
  const lastIdx = candles.length - 1;
  const lastPrice = closes[lastIdx];
  const prevPrice = closes[lastIdx - 1];
  const delta = lastPrice - prevPrice;
  const deltaPct = prevPrice ? (delta / prevPrice) * 100 : 0;
  const atr14 = calcAtrSeries(candles, 14) || lastPrice * 0.004;

  const ema4S = calcEMA(closes, 4);
  const ema9S = calcEMA(closes, 9);
  const ema18S = calcEMA(closes, 18);
  const e4 = ema4S[lastIdx], e9 = ema9S[lastIdx], e18 = ema18S[lastIdx];
  let maAlignment: 'BULLISH_4_9_18' | 'BEARISH_4_9_18' | 'TANGLED' = 'TANGLED';
  if (e4 !== null && e9 !== null && e18 !== null) {
    if (e4 > e9 && e9 > e18) maAlignment = 'BULLISH_4_9_18';
    else if (e4 < e9 && e9 < e18) maAlignment = 'BEARISH_4_9_18';
  }

  const bb = calcBollinger(closes, 20, 2);
  const rsi = calcRSI(closes, 14);
  const macd = calcMACD(closes, 12, 26, 9);
  const session = getSessionContext();
  const chartPatterns = detectChartPatterns(candles);

  // Market Structure & ICT (OB / FVG / OTE / Sweeps)
  const { highs, lows } = detectSwingPoints(candles, 2, 2);
  let trend: 'UPTREND' | 'DOWNTREND' | 'RANGE' = 'RANGE';
  let structureSignal: string | null = null;
  if (highs.length >= 2 && lows.length >= 2) {
    const h1 = highs[highs.length - 2].price, h2 = highs[highs.length - 1].price;
    const l1 = lows[lows.length - 2].price, l2 = lows[lows.length - 1].price;
    if (h2 > h1 && l2 > l1) trend = 'UPTREND';
    else if (h2 < h1 && l2 < l1) trend = 'DOWNTREND';
    if (lastPrice > h2) structureSignal = trend === 'DOWNTREND' ? 'MSS_BULL' : 'BOS_BULL';
    else if (lastPrice < l2) structureSignal = trend === 'UPTREND' ? 'MSS_BEAR' : 'BOS_BEAR';
  }

  const rangeSlice = candles.slice(-40);
  const rHigh = Math.max(...rangeSlice.map((c) => c.high));
  const rLow = Math.min(...rangeSlice.map((c) => c.low));
  const rSpan = Math.max(rHigh - rLow, 0.0001);
  const isBullRange = trend !== 'DOWNTREND';
  const ote62 = isBullRange ? rHigh - rSpan * 0.62 : rLow + rSpan * 0.62;
  const ote705 = isBullRange ? rHigh - rSpan * 0.705 : rLow + rSpan * 0.705;
  const ote79 = isBullRange ? rHigh - rSpan * 0.79 : rLow + rSpan * 0.79;
  const relPos = (lastPrice - rLow) / rSpan;
  const zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM' = relPos > 0.53 ? 'PREMIUM' : relPos < 0.47 ? 'DISCOUNT' : 'EQUILIBRIUM';
  const inOTE = lastPrice <= Math.max(ote62, ote79) && lastPrice >= Math.min(ote62, ote79);

  // FVGs & Order Blocks
  const avgBody = candles.slice(-25).reduce((a, c) => a + Math.abs(c.close - c.open), 0) / Math.min(candles.length, 25);
  const dispThresh = Math.max(avgBody * 1.35, rSpan * 0.04);
  const fvgs: FvgZone[] = [];
  for (let i = Math.max(2, candles.length - 35); i < candles.length; i++) {
    const a = candles[i - 2], b = candles[i - 1], c = candles[i];
    if (c.low > a.high && Math.abs(b.close - b.open) > avgBody * 0.7) {
      let filled = false;
      for (let k = i + 1; k < candles.length; k++) if (candles[k].low <= a.high) { filled = true; break; }
      if (!filled) fvgs.push({ type: 'BULLISH_FVG', top: roundP(c.low, lastPrice), bottom: roundP(a.high, lastPrice), midpoint: roundP((c.low + a.high) / 2, lastPrice), startIndex: i - 2 });
    } else if (c.high < a.low && Math.abs(b.close - b.open) > avgBody * 0.7) {
      let filled = false;
      for (let k = i + 1; k < candles.length; k++) if (candles[k].high >= a.low) { filled = true; break; }
      if (!filled) fvgs.push({ type: 'BEARISH_FVG', top: roundP(a.low, lastPrice), bottom: roundP(c.high, lastPrice), midpoint: roundP((a.low + c.high) / 2, lastPrice), startIndex: i - 2 });
    }
  }
  const orderBlocks: OrderBlockZone[] = [];
  for (let i = Math.max(1, candles.length - 40); i < candles.length - 1; i++) {
    const prev = candles[i - 1], curr = candles[i];
    if (Math.abs(curr.close - curr.open) < dispThresh) continue;
    if (curr.close > curr.open && prev.close < prev.open) {
      let mit = false;
      for (let k = i + 1; k < candles.length; k++) if (candles[k].close < prev.low) { mit = true; break; }
      if (!mit) orderBlocks.push({ type: 'BULLISH_OB', top: roundP(prev.high, lastPrice), bottom: roundP(prev.low, lastPrice), startIndex: i - 1, inZone: candles[lastIdx].low <= prev.high && candles[lastIdx].high >= prev.low });
    } else if (curr.close < curr.open && prev.close > prev.open) {
      let mit = false;
      for (let k = i + 1; k < candles.length; k++) if (candles[k].close > prev.high) { mit = true; break; }
      if (!mit) orderBlocks.push({ type: 'BEARISH_OB', top: roundP(prev.high, lastPrice), bottom: roundP(prev.low, lastPrice), startIndex: i - 1, inZone: candles[lastIdx].high >= prev.low && candles[lastIdx].low <= prev.high });
    }
  }

  let recentSweep: { type: string; bias: BiasDirection; level: number; detail: string } | null = null;
  if (highs.length) {
    const topH = highs.slice(-4).reduce((m, x) => (x.price > m.price ? x : m), highs[highs.length - 1]);
    for (let i = Math.max(0, candles.length - 3); i < candles.length; i++) {
      if (candles[i].high > topH.price && candles[i].close < topH.price) {
        recentSweep = { type: 'BSL_SWEEP', bias: 'BEARISH', level: roundP(topH.price, lastPrice), detail: `Swept above BSL ${roundP(topH.price, lastPrice)}` };
      }
    }
  }
  if (lows.length) {
    const botL = lows.slice(-4).reduce((m, x) => (x.price < m.price ? x : m), lows[lows.length - 1]);
    for (let i = Math.max(0, candles.length - 3); i < candles.length; i++) {
      if (candles[i].low < botL.price && candles[i].close > botL.price) {
        recentSweep = { type: 'SSL_SWEEP', bias: 'BULLISH', level: roundP(botL.price, lastPrice), detail: `Swept below SSL ${roundP(botL.price, lastPrice)}` };
      }
    }
  }

  // Confluence Scoring (0-100): Structure 35 | Chart Patterns 25 | Indicators 25 | Killzone 15
  let bullStruct = 0, bearStruct = 0, bullPat = 0, bearPat = 0, bullInd = 0, bearInd = 0;
  const activeNodeIds = new Set<string>(['tick_stream', 'mtf_filter', 'confluence', 'risk_math', 'options']);
  const reasons: string[] = [];

  if (trend === 'UPTREND') { bullStruct += 10; activeNodeIds.add('trend'); reasons.push('Uptrend (HH+HL)'); }
  else if (trend === 'DOWNTREND') { bearStruct += 10; activeNodeIds.add('trend'); reasons.push('Downtrend (LH+LL)'); }
  if (structureSignal === 'BOS_BULL' || structureSignal === 'MSS_BULL') { bullStruct += 9; reasons.push(structureSignal); }
  if (structureSignal === 'BOS_BEAR' || structureSignal === 'MSS_BEAR') { bearStruct += 9; reasons.push(structureSignal); }

  const nearSup = srAnalysis.zones.some((z) => z.kind === 'SUPPORT' && lastPrice >= z.bottom - atr14 * 0.4 && lastPrice <= z.top + atr14 * 0.4);
  const nearRes = srAnalysis.zones.some((z) => z.kind === 'RESISTANCE' && lastPrice >= z.bottom - atr14 * 0.4 && lastPrice <= z.top + atr14 * 0.4);
  if (nearSup) { bullStruct += 8; activeNodeIds.add('sr_levels'); reasons.push('Near 1D/2D Support Zone'); }
  if (nearRes) { bearStruct += 8; activeNodeIds.add('sr_levels'); reasons.push('Near 1D/2D Resistance Zone'); }
  if (orderBlocks.some((o) => o.type === 'BULLISH_OB' && o.inZone)) { bullStruct += 8; activeNodeIds.add('ict_ob'); reasons.push('Inside Bullish OB*'); }
  if (orderBlocks.some((o) => o.type === 'BEARISH_OB' && o.inZone)) { bearStruct += 8; activeNodeIds.add('ict_ob'); reasons.push('Inside Bearish OB*'); }
  if (fvgs.length) activeNodeIds.add('ict_fvg');
  if (recentSweep) {
    activeNodeIds.add('ict_liq');
    if (recentSweep.bias === 'BULLISH') { bullStruct += 9; reasons.push(recentSweep.detail); }
    else { bearStruct += 9; reasons.push(recentSweep.detail); }
  }
  if (inOTE) {
    activeNodeIds.add('ict_ote');
    activeNodeIds.add('retracements');
    if (isBullRange) bullStruct += 7;
    else bearStruct += 7;
  }
  bullStruct = Math.min(35, bullStruct);
  bearStruct = Math.min(35, bearStruct);

  if (chartPatterns.length > 0) {
    activeNodeIds.add('chart_pat');
    for (const p of chartPatterns.slice(0, 3)) {
      const w = p.status === 'CONFIRMED' ? 18 : 11;
      if (p.bias === 'BULLISH') { bullPat += w; reasons.push(`${p.name} (${p.status})`); }
      else if (p.bias === 'BEARISH') { bearPat += w; reasons.push(`${p.name} (${p.status})`); }
    }
  }
  bullPat = Math.min(25, bullPat);
  bearPat = Math.min(25, bearPat);

  if (maAlignment === 'BULLISH_4_9_18') { bullInd += 8; activeNodeIds.add('ma_4918'); reasons.push('EMA 4>9>18'); }
  else if (maAlignment === 'BEARISH_4_9_18') { bearInd += 8; activeNodeIds.add('ma_4918'); reasons.push('EMA 4<9<18'); }
  if (bb.isSqueeze) { activeNodeIds.add('bollinger'); reasons.push('BB Squeeze'); }
  if (rsi.value !== null) {
    if (rsi.zone === 'OVERSOLD') { bullInd += 5; activeNodeIds.add('rsi'); }
    if (rsi.zone === 'OVERBOUGHT') { bearInd += 5; activeNodeIds.add('rsi'); }
    if (rsi.failureSwing) { activeNodeIds.add('rsi'); if (rsi.failureSwing.type === 'BULLISH') bullInd += 9; else bearInd += 9; }
    if (rsi.divergence) { activeNodeIds.add('rsi'); if (rsi.divergence.type === 'BULLISH') bullInd += 8; else bearInd += 8; }
  }
  if (macd.crossover) {
    activeNodeIds.add('macd');
    if (macd.crossover.startsWith('BULLISH')) bullInd += 7;
    else bearInd += 7;
  } else if (macd.histTurn === 'BULLISH_TURN') { bullInd += 4; activeNodeIds.add('macd'); }
  else if (macd.histTurn === 'BEARISH_TURN') { bearInd += 4; activeNodeIds.add('macd'); }
  bullInd = Math.min(25, bullInd);
  bearInd = Math.min(25, bearInd);

  if (session.inKillzone) activeNodeIds.add('killzone');
  const bullTotal = Math.min(100, bullStruct + bullPat + bullInd + (bullStruct + bullPat + bullInd > 0 ? session.score : 0));
  const bearTotal = Math.min(100, bearStruct + bearPat + bearInd + (bearStruct + bearPat + bearInd > 0 ? session.score : 0));
  const diff = bullTotal - bearTotal;
  let bias: BiasDirection = 'NEUTRAL';
  let confluenceScore = Math.max(bullTotal, bearTotal, session.score);
  if (diff >= 10 && bullTotal >= 32) { bias = 'BULLISH'; confluenceScore = bullTotal; }
  else if (diff <= -10 && bearTotal >= 32) { bias = 'BEARISH'; confluenceScore = bearTotal; }

  const conviction =
    bias === 'NEUTRAL' ? 'WAIT / NO-TRADE'
    : confluenceScore >= 72 ? 'HIGH CONFLUENCE'
    : confluenceScore >= 52 ? 'MODERATE CONFLUENCE'
    : 'DEVELOPING';

  // Suggested Entry / SL / TP1 / TP2 grounded in 1D/2D S/R & ATR (or top chart pattern)
  const side: TradeSide = bias === 'BEARISH' ? 'SHORT' : 'LONG';
  const mainSup = srAnalysis.zones.find((z) => z.kind === 'SUPPORT' && z.tier === 'MAIN');
  const mainRes = srAnalysis.zones.find((z) => z.kind === 'RESISTANCE' && z.tier === 'MAIN');
  const entry = roundP(lastPrice, lastPrice);
  let stopLoss: number;
  let tp1: number;
  let tp2: number;

  if (side === 'LONG') {
    const slRef = mainSup && mainSup.bottom < entry ? mainSup.bottom - atr14 * 0.25 : entry - atr14 * 1.5;
    stopLoss = roundP(Math.min(slRef, entry - atr14 * 0.8), lastPrice);
    const risk = Math.max(entry - stopLoss, atr14 * 0.5);
    tp1 = roundP(mainRes && mainRes.center > entry + risk * 0.8 ? mainRes.center : entry + risk * 1.5, lastPrice);
    tp2 = roundP(Math.max(tp1 + risk * 0.8, entry + risk * 2.5), lastPrice);
  } else {
    const slRef = mainRes && mainRes.top > entry ? mainRes.top + atr14 * 0.25 : entry + atr14 * 1.5;
    stopLoss = roundP(Math.max(slRef, entry + atr14 * 0.8), lastPrice);
    const risk = Math.max(stopLoss - entry, atr14 * 0.5);
    tp1 = roundP(mainSup && mainSup.center < entry - risk * 0.8 ? mainSup.center : entry - risk * 1.5, lastPrice);
    tp2 = roundP(Math.min(tp1 - risk * 0.8, entry - risk * 2.5), lastPrice);
  }

  const positionSizing = calculatePositionSize({
    capital: options.capital ?? 100000,
    riskPct: options.riskPct ?? 2,
    entry,
    stopLoss,
    target: tp2,
    lotSize: options.lotSize ?? 1,
  });

  const optionsStrategy = selectOptionsStrategy(bias, bb.isWide ? 'HIGH' : bb.isSqueeze ? 'LOW' : 'NORMAL');
  const topReasons = reasons.slice(0, 4).join(' • ') || 'No clear trigger yet';
  const narrative =
    bias === 'BULLISH'
      ? `BULLISH (${confluenceScore}/100): ${topReasons}. Entry ${entry} | SL ${stopLoss} | TP1 ${tp1} | TP2 ${tp2}.`
      : bias === 'BEARISH'
        ? `BEARISH (${confluenceScore}/100): ${topReasons}. Entry ${entry} | SL ${stopLoss} | TP1 ${tp1} | TP2 ${tp2}.`
        : `NEUTRAL / RANGE (${confluenceScore}/100): ${bb.isSqueeze ? 'Bollinger Squeeze active — await breakout.' : topReasons}`;

  return {
    ready: true,
    timestamp: Date.now(),
    symbol: options.symbol,
    timeframe: options.timeframe,
    price: roundP(lastPrice, lastPrice),
    delta: roundP(delta, lastPrice),
    deltaPct: Math.round(deltaPct * 100) / 100,
    bias,
    confluenceScore,
    conviction,
    breakdown: {
      bull: { structure: bullStruct, pattern: bullPat, indicator: bullInd, session: bullStruct + bullPat + bullInd > 0 ? session.score : 0, total: bullTotal },
      bear: { structure: bearStruct, pattern: bearPat, indicator: bearInd, session: bearStruct + bearPat + bearInd > 0 ? session.score : 0, total: bearTotal },
    },
    maAlignment,
    ema4: e4 !== null ? roundP(e4, lastPrice) : null,
    ema9: e9 !== null ? roundP(e9, lastPrice) : null,
    ema18: e18 !== null ? roundP(e18, lastPrice) : null,
    atr14: roundP(atr14, lastPrice),
    bbPosition: bb.position,
    bbIsSqueeze: bb.isSqueeze,
    bbIsWide: bb.isWide,
    bbBandwidth: bb.lastBW !== null ? Math.round(bb.lastBW * 100) / 100 : null,
    rsiValue: rsi.value !== null ? Math.round(rsi.value * 100) / 100 : null,
    rsiZone: rsi.zone,
    rsiDivergence: rsi.divergence,
    rsiFailureSwing: rsi.failureSwing,
    macdCrossover: macd.crossover,
    macdHistTurn: macd.histTurn,
    trend,
    structureSignal,
    dealingRange: {
      high: roundP(rHigh, lastPrice),
      low: roundP(rLow, lastPrice),
      eq50: roundP(rLow + rSpan * 0.5, lastPrice),
      ote62: roundP(ote62, lastPrice),
      ote705: roundP(ote705, lastPrice),
      ote79: roundP(ote79, lastPrice),
      zone,
      inOTE,
      relPos: Math.round(relPos * 100),
      direction: isBullRange ? 'BULLISH_LEG' : 'BEARISH_LEG',
    },
    orderBlocks: orderBlocks.slice(-4),
    fvgs: fvgs.slice(-4),
    recentSweep,
    chartPatterns,
    srAnalysis,
    session,
    suggestedLevels: { side, entry, stopLoss, tp1, tp2 },
    positionSizing,
    optionsStrategy,
    reasons,
    narrative,
    activeNodeIds: Array.from(activeNodeIds),
    vaultNodes: VAULT_NODES,
    warnings: GROUNDED_WARNINGS,
  };
}
