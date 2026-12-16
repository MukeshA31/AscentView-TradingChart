import { ICandle } from '../market/market.service';
import { calcEma, calcRsiSeries, calcAtrSeries } from '../analysis/quant-indicators.service';
import { MlFeatureRow } from './ml.types';

export const ML_FEATURE_SCHEMA_VERSION = 'v1.0.0';

export function buildMlFeatures(candles: ICandle[]): MlFeatureRow[] {
  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  if (sorted.length < 25) return [];

  const closes = sorted.map(c => c.close);

  const rows: MlFeatureRow[] = [];
  for (let i = 20; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = sorted[i - 1];
    const sliceCandles = sorted.slice(0, i + 1); // Strict causal slice: no future data
    const sliceCloses = closes.slice(0, i + 1);
    const ema20 = calcEma(sliceCloses, 20) ?? cur.close;
    const atrSeries = calcAtrSeries(sliceCandles, 14);
    const rsiSeries = calcRsiSeries(sliceCloses, 14);

    const ret1 = prev.close > 0 ? (cur.close - prev.close) / prev.close : 0;
    const logRet1 = prev.close > 0 && cur.close > 0 ? Math.log(cur.close / prev.close) : 0;
    const emaDist20 = ema20 > 0 ? (cur.close - ema20) / ema20 : 0;
    const range = Math.max(cur.high - cur.low, 1e-8);
    const body = Math.abs(cur.close - cur.open);
    const upperWick = cur.high - Math.max(cur.open, cur.close);
    const lowerWick = Math.min(cur.open, cur.close) - cur.low;

    const winRets: number[] = [];
    for (let j = i - 19; j <= i; j++) {
      const p = sorted[j - 1].close;
      winRets.push(p > 0 ? (sorted[j].close - p) / p : 0);
    }
    const meanR = winRets.reduce((a, b) => a + b, 0) / winRets.length;
    const vol20 = Math.sqrt(winRets.reduce((s, r) => s + (r - meanR) ** 2, 0) / winRets.length);

    const atrVal = atrSeries[atrSeries.length - 1] ?? range;
    const atrPct = cur.close > 0 ? atrVal / cur.close : 0;
    const rsiVal = rsiSeries[rsiSeries.length - 1] ?? 50;

    rows.push({
      timestamp: cur.timestamp,
      ret1: Number(ret1.toFixed(6)),
      logRet1: Number(logRet1.toFixed(6)),
      emaDist20: Number(emaDist20.toFixed(6)),
      rsi14: Number((rsiVal / 100).toFixed(4)),
      atrPct: Number(atrPct.toFixed(6)),
      bodyRatio: Number((body / range).toFixed(4)),
      wickUpperRatio: Number((upperWick / range).toFixed(4)),
      wickLowerRatio: Number((lowerWick / range).toFixed(4)),
      volatility20: Number(vol20.toFixed(6))
    });
  }

  return rows;
}
