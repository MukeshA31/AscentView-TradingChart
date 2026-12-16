import { ICandle } from '../market/market.service';
import { filterConfirmedClosedCandles } from '../market/multi-timeframe.service';

export interface IndicatorSnapshot {
  symbol: string;
  timeframe: string;
  evaluatedAt: number;
  closedCandleCount: number;
  lastClosedTimestamp: number | null;
  incompleteBarExcluded: boolean;
  ema: Record<string, number | null>;
  sma: Record<string, number | null>;
  rsi14: number | null;
  macd: { macd: number; signal: number; histogram: number } | null;
  atr14: number | null;
  adx14: number | null;
  bollinger20: { upper: number; middle: number; lower: number } | null;
  vwap: number | null;
  stochRsi: { k: number; d: number } | null;
  supertrend: { value: number; direction: 'UP' | 'DOWN' } | null;
  pivots: { p: number; r1: number; r2: number; s1: number; s2: number } | null;
  levels: {
    pdh: number | null;
    pdl: number | null;
    pwh: number | null;
    pwl: number | null;
    sessionHigh: number | null;
    sessionLow: number | null;
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function calcSma(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  const slice = values.slice(values.length - period);
  return round4(slice.reduce((a, b) => a + b, 0) / period);
}

export function calcEmaSeries(values: number[], period: number): number[] {
  if (values.length < period || period <= 0) return [];
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const out: number[] = [ema];
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out.push(ema);
  }
  return out;
}

export function calcEma(values: number[], period: number): number | null {
  const s = calcEmaSeries(values, period);
  return s.length ? round4(s[s.length - 1]) : null;
}

export function calcRsiSeries(closes: number[], period: number = 14): number[] {
  if (closes.length <= period) return [];
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  const out: number[] = [avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)];
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
  }
  return out;
}

export function calcMacd(
  closes: number[],
  fast: number = 12,
  slow: number = 26,
  signalPeriod: number = 9
): { macd: number; signal: number; histogram: number } | null {
  if (closes.length < slow + signalPeriod) return null;
  const fastSeries = calcEmaSeries(closes, fast);
  const slowSeries = calcEmaSeries(closes, slow);
  const offset = slow - fast;
  const macdLine: number[] = [];
  for (let i = 0; i < slowSeries.length; i++) {
    macdLine.push(fastSeries[i + offset] - slowSeries[i]);
  }
  const signalSeries = calcEmaSeries(macdLine, signalPeriod);
  if (!signalSeries.length) return null;
  const macd = macdLine[macdLine.length - 1];
  const signal = signalSeries[signalSeries.length - 1];
  return {
    macd: round4(macd),
    signal: round4(signal),
    histogram: round4(macd - signal),
  };
}

export function calcAtrSeries(candles: ICandle[], period: number = 14): number[] {
  if (candles.length <= period) return [];
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose)));
  }
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const out: number[] = [atr];
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out.push(atr);
  }
  return out;
}

export function calcAdx(candles: ICandle[], period: number = 14): number | null {
  if (candles.length < period * 2 + 1) return null;
  const trs: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close)));
    const up = cur.high - prev.high;
    const down = prev.low - cur.low;
    plusDm.push(up > down && up > 0 ? up : 0);
    minusDm.push(down > up && down > 0 ? down : 0);
  }
  let smTr = trs.slice(0, period).reduce((a, b) => a + b, 0);
  let smPlus = plusDm.slice(0, period).reduce((a, b) => a + b, 0);
  let smMinus = minusDm.slice(0, period).reduce((a, b) => a + b, 0);
  const dxList: number[] = [];
  for (let i = period; i < trs.length; i++) {
    smTr = smTr - smTr / period + trs[i];
    smPlus = smPlus - smPlus / period + plusDm[i];
    smMinus = smMinus - smMinus / period + minusDm[i];
    const pdi = smTr > 0 ? (100 * smPlus) / smTr : 0;
    const mdi = smTr > 0 ? (100 * smMinus) / smTr : 0;
    const sum = pdi + mdi;
    dxList.push(sum > 0 ? (100 * Math.abs(pdi - mdi)) / sum : 0);
  }
  if (dxList.length < period) return null;
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }
  return round4(adx);
}

export function calcBollinger(closes: number[], period: number = 20, mult: number = 2) {
  if (closes.length < period) return null;
  const slice = closes.slice(closes.length - period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / period;
  const std = Math.sqrt(variance);
  return {
    upper: round4(mean + mult * std),
    middle: round4(mean),
    lower: round4(mean - mult * std),
  };
}

export function calcVwap(candles: ICandle[]): number | null {
  if (!candles.length) return null;
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    if (!c.volume || c.volume <= 0) continue;
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * c.volume;
    vol += c.volume;
  }
  return vol > 0 ? round4(pv / vol) : null;
}

export function calcStochRsi(closes: number[], rsiPeriod = 14, stochPeriod = 14): { k: number; d: number } | null {
  const rsi = calcRsiSeries(closes, rsiPeriod);
  if (rsi.length < stochPeriod + 3) return null;
  const kSeries: number[] = [];
  for (let i = stochPeriod - 1; i < rsi.length; i++) {
    const win = rsi.slice(i - stochPeriod + 1, i + 1);
    const min = Math.min(...win);
    const max = Math.max(...win);
    kSeries.push(max - min > 0 ? ((rsi[i] - min) / (max - min)) * 100 : 50);
  }
  const k = round4(kSeries[kSeries.length - 1]);
  const d = round4(kSeries.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, kSeries.length));
  return { k, d };
}

export function getExchangeTimezone(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper.startsWith('NSE:') || upper.startsWith('BSE:')) return 'Asia/Kolkata';
  if (upper.startsWith('NASDAQ:') || upper.startsWith('NYSE:') || upper.startsWith('AMEX:')) return 'America/New_York';
  return 'UTC';
}

export function getExchangeDayKey(timestampMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(timestampMs));
  } catch {
    return new Date(timestampMs).toISOString().slice(0, 10);
  }
}

export function calcSupertrend(candles: ICandle[], period = 10, mult = 3): { value: number; direction: 'UP' | 'DOWN' } | null {
  const atrSeries = calcAtrSeries(candles, period);
  if (atrSeries.length === 0 || candles.length < period + 1) return null;

  // Align atrSeries[k] with candle index i = k + period
  let finalUpper = 0;
  let finalLower = 0;
  let direction: 'UP' | 'DOWN' = 'UP';

  for (let k = 0; k < atrSeries.length; k++) {
    const i = k + period;
    const c = candles[i];
    const prevC = candles[i - 1];
    const atr = atrSeries[k];
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + mult * atr;
    const basicLower = hl2 - mult * atr;

    if (k === 0) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      direction = c.close >= hl2 ? 'UP' : 'DOWN';
      continue;
    }

    const prevFinalUpper = finalUpper;
    const prevFinalLower = finalLower;

    finalUpper = basicUpper < prevFinalUpper || prevC.close > prevFinalUpper ? basicUpper : prevFinalUpper;
    finalLower = basicLower > prevFinalLower || prevC.close < prevFinalLower ? basicLower : prevFinalLower;

    if (direction === 'UP' && c.close < finalLower) {
      direction = 'DOWN';
    } else if (direction === 'DOWN' && c.close > finalUpper) {
      direction = 'UP';
    }
  }

  return { value: round4(direction === 'UP' ? finalLower : finalUpper), direction };
}

export function computeIndicatorSnapshot(
  symbol: string,
  timeframe: string,
  rawCandles: ICandle[],
  nowMs: number = Date.now()
): IndicatorSnapshot {
  const { closed, incompleteExcluded } = filterConfirmedClosedCandles(rawCandles, timeframe, nowMs);
  const closes = closed.map(c => c.close);
  const last = closed[closed.length - 1] || null;
  const prev = closed[closed.length - 2] || last;
  const atrSeries = calcAtrSeries(closed, 14);
  const rsiSeries = calcRsiSeries(closes, 14);

  let pivots = null;
  if (prev) {
    const p = (prev.high + prev.low + prev.close) / 3;
    pivots = {
      p: round4(p),
      r1: round4(2 * p - prev.low),
      r2: round4(p + (prev.high - prev.low)),
      s1: round4(2 * p - prev.high),
      s2: round4(p - (prev.high - prev.low)),
    };
  }

  const tz = getExchangeTimezone(symbol);
  const dayKey = last ? getExchangeDayKey(last.timestamp, tz) : '';
  const todayBars = closed.filter(c => getExchangeDayKey(c.timestamp, tz) === dayKey);
  const priorBars = closed.filter(c => getExchangeDayKey(c.timestamp, tz) < dayKey);
  const prevDayKey = priorBars.length ? getExchangeDayKey(priorBars[priorBars.length - 1].timestamp, tz) : '';
  const prevDayBars = prevDayKey ? priorBars.filter(c => getExchangeDayKey(c.timestamp, tz) === prevDayKey) : [];

  return {
    symbol,
    timeframe,
    evaluatedAt: nowMs,
    closedCandleCount: closed.length,
    lastClosedTimestamp: last?.timestamp ?? null,
    incompleteBarExcluded: incompleteExcluded,
    ema: {
      '9': calcEma(closes, 9),
      '20': calcEma(closes, 20),
      '50': calcEma(closes, 50),
      '100': calcEma(closes, 100),
      '200': calcEma(closes, 200),
    },
    sma: {
      '20': calcSma(closes, 20),
      '50': calcSma(closes, 50),
      '100': calcSma(closes, 100),
      '200': calcSma(closes, 200),
    },
    rsi14: rsiSeries.length ? round4(rsiSeries[rsiSeries.length - 1]) : null,
    macd: calcMacd(closes, 12, 26, 9),
    atr14: atrSeries.length ? round4(atrSeries[atrSeries.length - 1]) : null,
    adx14: calcAdx(closed, 14),
    bollinger20: calcBollinger(closes, 20, 2),
    vwap: calcVwap(todayBars.length ? todayBars : closed),
    stochRsi: calcStochRsi(closes, 14, 14),
    supertrend: calcSupertrend(closed, 10, 3),
    pivots,
    levels: {
      pdh: prevDayBars.length ? Math.max(...prevDayBars.map(b => b.high)) : null,
      pdl: prevDayBars.length ? Math.min(...prevDayBars.map(b => b.low)) : null,
      pwh: priorBars.length ? Math.max(...priorBars.slice(-50).map(b => b.high)) : null,
      pwl: priorBars.length ? Math.min(...priorBars.slice(-50).map(b => b.low)) : null,
      sessionHigh: todayBars.length ? Math.max(...todayBars.map(b => b.high)) : null,
      sessionLow: todayBars.length ? Math.min(...todayBars.map(b => b.low)) : null,
    },
  };
}
