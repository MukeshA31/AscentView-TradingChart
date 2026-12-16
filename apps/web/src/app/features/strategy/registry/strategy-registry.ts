import { ICandle } from '../../chart/models/chart-models';
import { IStrategyScript } from '../models/strategy.models';

function calculateSMA(candles: ICandle[], period: number, endIdx: number): number {
  if (endIdx < period - 1) return candles[endIdx].close;
  let sum = 0;
  for (let k = 0; k < period; k++) {
    sum += candles[endIdx - k].close;
  }
  return sum / period;
}

function calculateEMA(candles: ICandle[], period: number, endIdx: number): number {
  const k = 2 / (period + 1);
  let ema = candles[0].close;
  for (let i = 1; i <= endIdx; i++) {
    ema = (candles[i].close * k) + (ema * (1 - k));
  }
  return ema;
}

function calculateRSI(candles: ICandle[], period: number, endIdx: number): number {
  if (endIdx < period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = endIdx - period + 1; i <= endIdx; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
}

export const STRATEGY_PRESETS: IStrategyScript[] = [
  {
    id: 'ema_crossover',
    name: 'Dual EMA Golden Cross',
    description: 'Enters Long when Fast EMA crosses above Slow EMA, exits when Fast crosses below.',
    defaultConfig: {
      id: 'cfg_ema_cross',
      name: 'Dual EMA Golden Cross',
      description: 'Trend-following EMA strategy',
      initialCapital: 100000,
      sizingMode: 'pct_equity',
      sizingValue: 95,
      slippagePct: 0.05,
      commissionPct: 0.03,
      stopLossPct: 2.0,
      takeProfitPct: 5.0,
      trailingStopPct: 1.5,
      allowShort: false,
      parameters: {
        fastPeriod: 9,
        slowPeriod: 21
      }
    },
    evaluateBar: (i, candles, position, params) => {
      const fastP = Number(params['fastPeriod']) || 9;
      const slowP = Number(params['slowPeriod']) || 21;

      const fastCurr = calculateEMA(candles, fastP, i);
      const fastPrev = calculateEMA(candles, fastP, i - 1);
      const slowCurr = calculateEMA(candles, slowP, i);
      const slowPrev = calculateEMA(candles, slowP, i - 1);

      const crossAbove = fastPrev <= slowPrev && fastCurr > slowCurr;
      const crossBelow = fastPrev >= slowPrev && fastCurr < slowCurr;

      if (!position && crossAbove) {
        return 'buy';
      } else if (position && crossBelow) {
        return 'exit';
      }
      return null;
    }
  },
  {
    id: 'rsi_mean_reversion',
    name: 'RSI Mean Reversion',
    description: 'Buys when RSI drops below oversold threshold and crosses back up; sells at overbought.',
    defaultConfig: {
      id: 'cfg_rsi_rev',
      name: 'RSI Mean Reversion',
      description: 'Momentum oscillator reversion strategy',
      initialCapital: 100000,
      sizingMode: 'pct_equity',
      sizingValue: 90,
      slippagePct: 0.05,
      commissionPct: 0.03,
      stopLossPct: 2.5,
      takeProfitPct: 4.0,
      trailingStopPct: 0,
      allowShort: false,
      parameters: {
        rsiPeriod: 14,
        oversold: 30,
        overbought: 70
      }
    },
    evaluateBar: (i, candles, position, params) => {
      const period = Number(params['rsiPeriod']) || 14;
      const oversold = Number(params['oversold']) || 30;
      const overbought = Number(params['overbought']) || 70;

      const rsiCurr = calculateRSI(candles, period, i);
      const rsiPrev = calculateRSI(candles, period, i - 1);

      if (!position && rsiPrev <= oversold && rsiCurr > oversold) {
        return 'buy';
      } else if (position && rsiCurr >= overbought) {
        return 'exit';
      }
      return null;
    }
  },
  {
    id: 'channel_breakout',
    name: 'Donchian 20-Bar Breakout',
    description: 'Enters Long when price breaks above the 20-bar high; exits when breaking below the 10-bar low.',
    defaultConfig: {
      id: 'cfg_breakout',
      name: 'Donchian 20-Bar Breakout',
      description: 'Volatility channel breakout strategy',
      initialCapital: 100000,
      sizingMode: 'pct_equity',
      sizingValue: 100,
      slippagePct: 0.05,
      commissionPct: 0.03,
      stopLossPct: 3.0,
      takeProfitPct: 8.0,
      trailingStopPct: 2.0,
      allowShort: false,
      parameters: {
        entryLookback: 20,
        exitLookback: 10
      }
    },
    evaluateBar: (i, candles, position, params) => {
      const entryLb = Number(params['entryLookback']) || 20;
      const exitLb = Number(params['exitLookback']) || 10;

      if (i < entryLb) return null;

      let highestHigh = -Infinity;
      for (let k = 1; k <= entryLb; k++) {
        highestHigh = Math.max(highestHigh, candles[i - k].high);
      }

      let lowestLow = Infinity;
      for (let k = 1; k <= exitLb; k++) {
        lowestLow = Math.min(lowestLow, candles[i - k].low);
      }

      const bar = candles[i];
      if (!position && bar.close > highestHigh) {
        return 'buy';
      } else if (position && bar.close < lowestLow) {
        return 'exit';
      }
      return null;
    }
  }
];
