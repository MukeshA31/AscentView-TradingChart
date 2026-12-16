import { ICandle } from '../../models/chart-models';
import { IndicatorCalculationResult } from '../models/indicator-models';

export class IndicatorMath {
  /** Extract series array from candles by source */
  public static getSource(candles: ICandle[], source: 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4' = 'close'): number[] {
    return candles.map(c => {
      switch (source) {
        case 'open': return c.open;
        case 'high': return c.high;
        case 'low': return c.low;
        case 'hl2': return (c.high + c.low) / 2;
        case 'hlc3': return (c.high + c.low + c.close) / 3;
        case 'ohlc4': return (c.open + c.high + c.low + c.close) / 4;
        case 'close':
        default:
          return c.close;
      }
    });
  }

  // --------------------------------------------------------------------------
  // 1. SIMPLE MOVING AVERAGE (SMA)
  // --------------------------------------------------------------------------
  public static calculateSMA(values: number[], length: number): (number | null)[] {
    const result: (number | null)[] = new Array(values.length).fill(null);
    let sum = 0;

    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= length) {
        sum -= values[i - length];
      }
      if (i >= length - 1) {
        result[i] = sum / length;
      }
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 2. EXPONENTIAL MOVING AVERAGE (EMA)
  // --------------------------------------------------------------------------
  public static calculateEMA(values: number[], length: number): (number | null)[] {
    const result: (number | null)[] = new Array(values.length).fill(null);
    if (values.length < length) return result;

    const multiplier = 2 / (length + 1);

    // Initial SMA for first EMA seed
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += values[i];
    }
    let prevEMA = sum / length;
    result[length - 1] = prevEMA;

    for (let i = length; i < values.length; i++) {
      const currentEMA = (values[i] - prevEMA) * multiplier + prevEMA;
      result[i] = currentEMA;
      prevEMA = currentEMA;
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 3. WEIGHTED MOVING AVERAGE (WMA)
  // --------------------------------------------------------------------------
  public static calculateWMA(values: number[], length: number): (number | null)[] {
    const result: (number | null)[] = new Array(values.length).fill(null);
    const weightSum = (length * (length + 1)) / 2;

    for (let i = length - 1; i < values.length; i++) {
      let sum = 0;
      for (let j = 0; j < length; j++) {
        sum += values[i - (length - 1 - j)] * (j + 1);
      }
      result[i] = sum / weightSum;
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 4. VOLUME WEIGHTED MOVING AVERAGE (VWMA)
  // --------------------------------------------------------------------------
  public static calculateVWMA(candles: ICandle[], length: number): (number | null)[] {
    const result: (number | null)[] = new Array(candles.length).fill(null);
    let pvSum = 0;
    let vSum = 0;

    for (let i = 0; i < candles.length; i++) {
      const pv = candles[i].close * candles[i].volume;
      const v = candles[i].volume;

      pvSum += pv;
      vSum += v;

      if (i >= length) {
        pvSum -= candles[i - length].close * candles[i - length].volume;
        vSum -= candles[i - length].volume;
      }

      if (i >= length - 1) {
        result[i] = vSum > 0 ? pvSum / vSum : candles[i].close;
      }
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 5. RELATIVE STRENGTH INDEX (RSI) - Wilder's Smoothing
  // --------------------------------------------------------------------------
  public static calculateRSI(values: number[], length: number = 14): (number | null)[] {
    const result: (number | null)[] = new Array(values.length).fill(null);
    if (values.length <= length) return result;

    let gainSum = 0;
    let lossSum = 0;

    for (let i = 1; i <= length; i++) {
      const diff = values[i] - values[i - 1];
      if (diff >= 0) gainSum += diff;
      else lossSum -= diff;
    }

    let avgGain = gainSum / length;
    let avgLoss = lossSum / length;

    if (avgLoss === 0) {
      result[length] = 100;
    } else {
      const rs = avgGain / avgLoss;
      result[length] = 100 - (100 / (1 + rs));
    }

    for (let i = length + 1; i < values.length; i++) {
      const diff = values[i] - values[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;

      avgGain = (avgGain * (length - 1) + gain) / length;
      avgLoss = (avgLoss * (length - 1) + loss) / length;

      if (avgLoss === 0) {
        result[i] = 100;
      } else {
        const rs = avgGain / avgLoss;
        result[i] = 100 - (100 / (1 + rs));
      }
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 6. MOVING AVERAGE CONVERGENCE DIVERGENCE (MACD)
  // --------------------------------------------------------------------------
  public static calculateMACD(
    values: number[],
    fastLength: number = 12,
    slowLength: number = 26,
    signalLength: number = 9
  ): { macd: (number | null)[]; signal: (number | null)[]; histogram: (number | null)[] } {
    const fastEMA = this.calculateEMA(values, fastLength);
    const slowEMA = this.calculateEMA(values, slowLength);

    const macdLine: (number | null)[] = new Array(values.length).fill(null);
    const validMacdValues: number[] = [];
    const validIndices: number[] = [];

    for (let i = 0; i < values.length; i++) {
      if (fastEMA[i] !== null && slowEMA[i] !== null) {
        const val = fastEMA[i]! - slowEMA[i]!;
        macdLine[i] = val;
        validMacdValues.push(val);
        validIndices.push(i);
      }
    }

    const signalLine: (number | null)[] = new Array(values.length).fill(null);
    const histogram: (number | null)[] = new Array(values.length).fill(null);

    if (validMacdValues.length >= signalLength) {
      const sigEma = this.calculateEMA(validMacdValues, signalLength);
      for (let k = 0; k < validMacdValues.length; k++) {
        const idx = validIndices[k];
        signalLine[idx] = sigEma[k];
        if (macdLine[idx] !== null && sigEma[k] !== null) {
          histogram[idx] = macdLine[idx]! - sigEma[k]!;
        }
      }
    }

    return { macd: macdLine, signal: signalLine, histogram };
  }

  // --------------------------------------------------------------------------
  // 7. BOLLINGER BANDS (BB)
  // --------------------------------------------------------------------------
  public static calculateBollingerBands(
    values: number[],
    length: number = 20,
    multiplier: number = 2
  ): { upper: (number | null)[]; middle: (number | null)[]; lower: (number | null)[] } {
    const middle = this.calculateSMA(values, length);
    const upper: (number | null)[] = new Array(values.length).fill(null);
    const lower: (number | null)[] = new Array(values.length).fill(null);

    for (let i = length - 1; i < values.length; i++) {
      const mid = middle[i]!;
      let varianceSum = 0;
      for (let j = 0; j < length; j++) {
        const diff = values[i - j] - mid;
        varianceSum += diff * diff;
      }
      const stdev = Math.sqrt(varianceSum / length);
      upper[i] = mid + multiplier * stdev;
      lower[i] = mid - multiplier * stdev;
    }

    return { upper, middle, lower };
  }

  // --------------------------------------------------------------------------
  // 8. AVERAGE TRUE RANGE (ATR)
  // --------------------------------------------------------------------------
  public static calculateATR(candles: ICandle[], length: number = 14): (number | null)[] {
    const result: (number | null)[] = new Array(candles.length).fill(null);
    if (candles.length <= length) return result;

    const tr: number[] = [candles[0].high - candles[0].low];
    for (let i = 1; i < candles.length; i++) {
      const hl = candles[i].high - candles[i].low;
      const hc = Math.abs(candles[i].high - candles[i - 1].close);
      const lc = Math.abs(candles[i].low - candles[i - 1].close);
      tr.push(Math.max(hl, hc, lc));
    }

    let trSum = 0;
    for (let i = 0; i < length; i++) {
      trSum += tr[i];
    }
    let prevATR = trSum / length;
    result[length - 1] = prevATR;

    for (let i = length; i < candles.length; i++) {
      prevATR = (prevATR * (length - 1) + tr[i]) / length;
      result[i] = prevATR;
    }

    return result;
  }

  // --------------------------------------------------------------------------
  // 9. VOLUME WEIGHTED AVERAGE PRICE (VWAP)
  // --------------------------------------------------------------------------
  public static calculateVWAP(candles: ICandle[]): (number | null)[] {
    const result: (number | null)[] = new Array(candles.length).fill(null);
    let cumulativePV = 0;
    let cumulativeVolume = 0;

    for (let i = 0; i < candles.length; i++) {
      const typicalPrice = (candles[i].high + candles[i].low + candles[i].close) / 3;
      cumulativePV += typicalPrice * candles[i].volume;
      cumulativeVolume += candles[i].volume;
      result[i] = cumulativeVolume > 0 ? cumulativePV / cumulativeVolume : typicalPrice;
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 10. SUPERTREND (Trend Overlay)
  // --------------------------------------------------------------------------
  public static calculateSupertrend(
    candles: ICandle[],
    atrPeriod: number = 10,
    multiplier: number = 3
  ): { supertrend: (number | null)[]; direction: (number | null)[] } {
    const n = candles.length;
    const supertrend: (number | null)[] = new Array(n).fill(null);
    const direction: (number | null)[] = new Array(n).fill(null);
    const period = Math.max(1, Math.floor(atrPeriod));
    const atr = this.calculateATR(candles, period);

    let prevUpper = 0;
    let prevLower = 0;
    let prevDir = 1;

    for (let i = 0; i < n; i++) {
      const a = atr[i];
      if (a === null) continue;
      const hl2 = (candles[i].high + candles[i].low) / 2;
      let upper = hl2 + multiplier * a;
      let lower = hl2 - multiplier * a;

      if (i > period && supertrend[i - 1] !== null) {
        upper = upper < prevUpper || candles[i - 1].close > prevUpper ? upper : prevUpper;
        lower = lower > prevLower || candles[i - 1].close < prevLower ? lower : prevLower;
      }

      let dir = prevDir;
      if (supertrend[i - 1] === null) {
        dir = candles[i].close >= hl2 ? 1 : -1;
      } else if (prevDir === -1 && candles[i].close > prevUpper) {
        dir = 1;
      } else if (prevDir === 1 && candles[i].close < prevLower) {
        dir = -1;
      }

      supertrend[i] = dir === 1 ? lower : upper;
      direction[i] = dir;
      prevUpper = upper;
      prevLower = lower;
      prevDir = dir;
    }
    return { supertrend, direction };
  }

  // --------------------------------------------------------------------------
  // 11. ICHIMOKU CLOUD (Non-repainting Tenkan, Kijun, Senkou Span A/B)
  // --------------------------------------------------------------------------
  public static calculateIchimoku(
    candles: ICandle[],
    tenkanLen: number = 9,
    kijunLen: number = 26,
    senkouBLen: number = 52
  ): { tenkan: (number | null)[]; kijun: (number | null)[]; spanA: (number | null)[]; spanB: (number | null)[] } {
    const n = candles.length;
    const midpoint = (endIdx: number, len: number): number | null => {
      if (endIdx < len - 1) return null;
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = 0; j < len; j++) {
        hi = Math.max(hi, candles[endIdx - j].high);
        lo = Math.min(lo, candles[endIdx - j].low);
      }
      return (hi + lo) / 2;
    };

    const tenkan: (number | null)[] = new Array(n).fill(null);
    const kijun: (number | null)[] = new Array(n).fill(null);
    const spanA: (number | null)[] = new Array(n).fill(null);
    const spanB: (number | null)[] = new Array(n).fill(null);

    for (let i = 0; i < n; i++) {
      tenkan[i] = midpoint(i, Math.max(1, tenkanLen));
      kijun[i] = midpoint(i, Math.max(1, kijunLen));
      if (tenkan[i] !== null && kijun[i] !== null) {
        spanA[i] = (tenkan[i]! + kijun[i]!) / 2;
      }
      spanB[i] = midpoint(i, Math.max(1, senkouBLen));
    }
    return { tenkan, kijun, spanA, spanB };
  }

  // --------------------------------------------------------------------------
  // 12. PARABOLIC SAR
  // --------------------------------------------------------------------------
  public static calculateParabolicSAR(
    candles: ICandle[],
    step: number = 0.02,
    maxAf: number = 0.2
  ): (number | null)[] {
    const n = candles.length;
    const result: (number | null)[] = new Array(n).fill(null);
    if (n < 2) return result;

    let isUp = candles[1].close >= candles[0].close;
    let sar = isUp ? candles[0].low : candles[0].high;
    let ep = isUp ? candles[1].high : candles[1].low;
    let af = step;
    result[0] = sar;

    for (let i = 1; i < n; i++) {
      sar = sar + af * (ep - sar);
      if (isUp) {
        if (i >= 2) sar = Math.min(sar, candles[i - 1].low, candles[i - 2].low);
        if (candles[i].low < sar) {
          isUp = false;
          sar = ep;
          ep = candles[i].low;
          af = step;
        } else if (candles[i].high > ep) {
          ep = candles[i].high;
          af = Math.min(maxAf, af + step);
        }
      } else {
        if (i >= 2) sar = Math.max(sar, candles[i - 1].high, candles[i - 2].high);
        if (candles[i].high > sar) {
          isUp = true;
          sar = ep;
          ep = candles[i].high;
          af = step;
        } else if (candles[i].low < ep) {
          ep = candles[i].low;
          af = Math.min(maxAf, af + step);
        }
      }
      result[i] = sar;
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 13. STOCHASTIC OSCILLATOR (%K, %D)
  // --------------------------------------------------------------------------
  public static calculateStochastic(
    candles: ICandle[],
    kPeriod: number = 14,
    smoothK: number = 3,
    dPeriod: number = 3
  ): { k: (number | null)[]; d: (number | null)[] } {
    const n = candles.length;
    const p = Math.max(1, Math.floor(kPeriod));
    const rawK: (number | null)[] = new Array(n).fill(null);

    for (let i = p - 1; i < n; i++) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = 0; j < p; j++) {
        hi = Math.max(hi, candles[i - j].high);
        lo = Math.min(lo, candles[i - j].low);
      }
      const denom = hi - lo;
      rawK[i] = denom > 0 ? ((candles[i].close - lo) / denom) * 100 : 50;
    }

    const smoothSeries = (arr: (number | null)[], len: number): (number | null)[] => {
      const out: (number | null)[] = new Array(n).fill(null);
      const l = Math.max(1, Math.floor(len));
      for (let i = 0; i < n; i++) {
        if (arr[i] === null) continue;
        let sum = 0;
        let cnt = 0;
        for (let j = 0; j < l && i - j >= 0; j++) {
          if (arr[i - j] !== null) {
            sum += arr[i - j]!;
            cnt++;
          }
        }
        if (cnt === l) out[i] = sum / l;
      }
      return out;
    };

    const k = smoothSeries(rawK, smoothK);
    const d = smoothSeries(k, dPeriod);
    return { k, d };
  }

  // --------------------------------------------------------------------------
  // 14. COMMODITY CHANNEL INDEX (CCI)
  // --------------------------------------------------------------------------
  public static calculateCCI(candles: ICandle[], length: number = 20): (number | null)[] {
    const n = candles.length;
    const len = Math.max(1, Math.floor(length));
    const result: (number | null)[] = new Array(n).fill(null);
    const tp = candles.map(c => (c.high + c.low + c.close) / 3);
    const sma = this.calculateSMA(tp, len);

    for (let i = len - 1; i < n; i++) {
      const mean = sma[i]!;
      let devSum = 0;
      for (let j = 0; j < len; j++) {
        devSum += Math.abs(tp[i - j] - mean);
      }
      const meanDev = devSum / len;
      result[i] = meanDev > 0 ? (tp[i] - mean) / (0.015 * meanDev) : 0;
    }
    return result;
  }

  // --------------------------------------------------------------------------
  // 15. MOMENTUM (MOM) & RATE OF CHANGE (ROC)
  // --------------------------------------------------------------------------
  public static calculateMomentum(values: number[], length: number = 10): (number | null)[] {
    const len = Math.max(1, Math.floor(length));
    return values.map((v, i) => (i >= len ? v - values[i - len] : null));
  }

  public static calculateROC(values: number[], length: number = 12): (number | null)[] {
    const len = Math.max(1, Math.floor(length));
    return values.map((v, i) => {
      if (i < len) return null;
      const prev = values[i - len];
      return prev !== 0 ? ((v - prev) / prev) * 100 : 0;
    });
  }

  // --------------------------------------------------------------------------
  // 16. KELTNER CHANNELS & DONCHIAN CHANNELS
  // --------------------------------------------------------------------------
  public static calculateKeltnerChannels(
    candles: ICandle[],
    length: number = 20,
    multiplier: number = 1.5
  ): { upper: (number | null)[]; middle: (number | null)[]; lower: (number | null)[] } {
    const closes = this.getSource(candles, 'close');
    const middle = this.calculateEMA(closes, Math.max(1, Math.floor(length)));
    const atr = this.calculateATR(candles, Math.max(1, Math.floor(length)));
    const upper: (number | null)[] = new Array(candles.length).fill(null);
    const lower: (number | null)[] = new Array(candles.length).fill(null);

    for (let i = 0; i < candles.length; i++) {
      if (middle[i] !== null && atr[i] !== null) {
        upper[i] = middle[i]! + multiplier * atr[i]!;
        lower[i] = middle[i]! - multiplier * atr[i]!;
      }
    }
    return { upper, middle, lower };
  }

  public static calculateDonchianChannels(
    candles: ICandle[],
    length: number = 20
  ): { upper: (number | null)[]; middle: (number | null)[]; lower: (number | null)[] } {
    const n = candles.length;
    const len = Math.max(1, Math.floor(length));
    const upper: (number | null)[] = new Array(n).fill(null);
    const middle: (number | null)[] = new Array(n).fill(null);
    const lower: (number | null)[] = new Array(n).fill(null);

    for (let i = len - 1; i < n; i++) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = 0; j < len; j++) {
        hi = Math.max(hi, candles[i - j].high);
        lo = Math.min(lo, candles[i - j].low);
      }
      upper[i] = hi;
      lower[i] = lo;
      middle[i] = (hi + lo) / 2;
    }
    return { upper, middle, lower };
  }

  // --------------------------------------------------------------------------
  // 17. VOLUME INDICATORS: OBV, MFI, VOLUME OSCILLATOR, ACCUMULATION/DISTRIBUTION
  // --------------------------------------------------------------------------
  public static calculateOBV(candles: ICandle[]): (number | null)[] {
    const result: (number | null)[] = new Array(candles.length).fill(null);
    if (candles.length === 0) return result;
    let obv = 0;
    result[0] = 0;
    for (let i = 1; i < candles.length; i++) {
      if (candles[i].close > candles[i - 1].close) obv += candles[i].volume;
      else if (candles[i].close < candles[i - 1].close) obv -= candles[i].volume;
      result[i] = obv;
    }
    return result;
  }

  public static calculateMFI(candles: ICandle[], length: number = 14): (number | null)[] {
    const n = candles.length;
    const len = Math.max(1, Math.floor(length));
    const result: (number | null)[] = new Array(n).fill(null);
    if (n <= len) return result;

    const tp = candles.map(c => (c.high + c.low + c.close) / 3);
    const posFlow = new Array(n).fill(0);
    const negFlow = new Array(n).fill(0);

    for (let i = 1; i < n; i++) {
      const mf = tp[i] * candles[i].volume;
      if (tp[i] > tp[i - 1]) posFlow[i] = mf;
      else if (tp[i] < tp[i - 1]) negFlow[i] = mf;
    }

    for (let i = len; i < n; i++) {
      let posSum = 0;
      let negSum = 0;
      for (let j = 0; j < len; j++) {
        posSum += posFlow[i - j];
        negSum += negFlow[i - j];
      }
      if (negSum === 0) result[i] = posSum === 0 ? 50 : 100;
      else {
        const ratio = posSum / negSum;
        result[i] = 100 - 100 / (1 + ratio);
      }
    }
    return result;
  }

  public static calculateVolumeOscillator(
    candles: ICandle[],
    shortLen: number = 5,
    longLen: number = 10
  ): (number | null)[] {
    const vols = candles.map(c => c.volume);
    const shortEma = this.calculateEMA(vols, Math.max(1, Math.floor(shortLen)));
    const longEma = this.calculateEMA(vols, Math.max(1, Math.floor(longLen)));
    return candles.map((_, i) => {
      if (shortEma[i] === null || longEma[i] === null || longEma[i] === 0) return null;
      return ((shortEma[i]! - longEma[i]!) / longEma[i]!) * 100;
    });
  }

  public static calculateAccumulationDistribution(candles: ICandle[]): (number | null)[] {
    const result: (number | null)[] = new Array(candles.length).fill(null);
    let ad = 0;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const hl = c.high - c.low;
      const mfm = hl > 0 ? ((c.close - c.low) - (c.high - c.close)) / hl : 0;
      ad += mfm * c.volume;
      result[i] = ad;
    }
    return result;
  }
}
