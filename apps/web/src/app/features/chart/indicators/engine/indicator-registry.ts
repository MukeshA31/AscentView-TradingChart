import { IndicatorMetadata, IndicatorType, IndicatorCalculationResult, IIndicatorInstance } from '../models/indicator-models';
import { IndicatorMath } from './indicator-math';
import { SafeFormulaEngine } from './formula-engine';
import { ICandle } from '../../models/chart-models';

export interface IIndicatorExecutor {
  metadata: IndicatorMetadata;
  execute(candles: ICandle[], inputs: Record<string, any>): IndicatorCalculationResult;
}

export class IndicatorRegistry {
  private static registry = new Map<IndicatorType, IIndicatorExecutor>();

  public static register(executor: IIndicatorExecutor): void {
    this.registry.set(executor.metadata.type, executor);
  }

  public static get(type: IndicatorType): IIndicatorExecutor | undefined {
    return this.registry.get(type);
  }

  public static getAll(): IndicatorMetadata[] {
    return Array.from(this.registry.values()).map(e => e.metadata);
  }

  public static calculate(instance: IIndicatorInstance, candles: ICandle[]): IndicatorCalculationResult | null {
    if (!candles || candles.length === 0) return null;

    if (instance.type === 'custom' && instance.customDefinition) {
      const numericParams: Record<string, number> = {};
      for (const inp of instance.customDefinition.inputs) {
        const raw = instance.inputs[inp.id] ?? inp.defaultValue;
        numericParams[inp.id] = Number(raw);
      }
      const plots: Record<string, (number | null)[]> = {};
      for (const plot of instance.customDefinition.plots) {
        const res = SafeFormulaEngine.evaluate(plot.formula, candles, numericParams);
        plots[plot.id] = res.values;
      }
      return {
        plots,
        referenceLevels: instance.customDefinition.referenceLevels,
      };
    }

    const executor = this.registry.get(instance.type);
    if (!executor) return null;
    return executor.execute(candles, instance.inputs);
  }
}

// -------------------------------------------------------------
// 1. SMA EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'sma',
    name: 'Simple Moving Average',
    shortName: 'SMA',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 500 },
      {
        id: 'source', label: 'Source', type: 'select', default: 'close',
        options: [
          { label: 'Close', value: 'close' },
          { label: 'Open', value: 'open' },
          { label: 'High', value: 'high' },
          { label: 'Low', value: 'low' },
          { label: 'HL2', value: 'hl2' },
          { label: 'HLC3', value: 'hlc3' },
        ]
      }
    ],
    styles: [
      { id: 'plot', label: 'SMA Line', defaultColor: '#2196f3', defaultWidth: 2 }
    ],
    defaultInputs: { length: 20, source: 'close' }
  },
  execute(candles, inputs) {
    const source = IndicatorMath.getSource(candles, inputs['source'] || 'close');
    const length = Number(inputs['length']) || 20;
    const sma = IndicatorMath.calculateSMA(source, length);
    return { plots: { plot: sma } };
  }
});

// -------------------------------------------------------------
// 2. EMA EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'ema',
    name: 'Exponential Moving Average',
    shortName: 'EMA',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 500 },
      {
        id: 'source', label: 'Source', type: 'select', default: 'close',
        options: [
          { label: 'Close', value: 'close' },
          { label: 'Open', value: 'open' },
        ]
      }
    ],
    styles: [
      { id: 'plot', label: 'EMA Line', defaultColor: '#ff9800', defaultWidth: 2 }
    ],
    defaultInputs: { length: 20, source: 'close' }
  },
  execute(candles, inputs) {
    const source = IndicatorMath.getSource(candles, inputs['source'] || 'close');
    const length = Number(inputs['length']) || 20;
    const ema = IndicatorMath.calculateEMA(source, length);
    return { plots: { plot: ema } };
  }
});

// -------------------------------------------------------------
// 3. RSI EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'rsi',
    name: 'Relative Strength Index',
    shortName: 'RSI',
    category: 'momentum',
    isOverlay: false, // sub-pane oscillator
    inputs: [
      { id: 'length', label: 'Length', type: 'number', default: 14, min: 1, max: 100 },
      { id: 'maLength', label: 'RSI MA Length', type: 'number', default: 14, min: 1, max: 100 }
    ],
    styles: [
      { id: 'plot', label: 'RSI', defaultColor: '#7e57c2', defaultWidth: 1.75 },
      { id: 'ma', label: 'RSI-based MA', defaultColor: '#fbc02d', defaultWidth: 1.5 }
    ],
    defaultInputs: { length: 14, maLength: 14 },
    referenceLevels: [70, 50, 30]
  },
  execute(candles, inputs) {
    const source = IndicatorMath.getSource(candles, 'close');
    const length = Number(inputs['length']) || 14;
    const maLength = Number(inputs['maLength']) || 14;
    const rsi = IndicatorMath.calculateRSI(source, length);
    // Compute SMA over non-null RSI values
    const rsiMa: (number | null)[] = new Array(rsi.length).fill(null);
    const validVals: number[] = [];
    const validIdx: number[] = [];
    for (let i = 0; i < rsi.length; i++) {
      if (rsi[i] !== null) {
        validVals.push(rsi[i]!);
        validIdx.push(i);
      }
    }
    const maSeries = IndicatorMath.calculateSMA(validVals, maLength);
    for (let j = 0; j < validIdx.length; j++) {
      rsiMa[validIdx[j]] = maSeries[j];
    }
    return {
      plots: { plot: rsi, ma: rsiMa },
      minVal: 0,
      maxVal: 100,
      referenceLevels: [70, 50, 30]
    };
  }
});

// -------------------------------------------------------------
// 4. MACD EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'macd',
    name: 'Moving Average Convergence Divergence',
    shortName: 'MACD',
    category: 'momentum',
    isOverlay: false,
    inputs: [
      { id: 'fastLength', label: 'Fast Length', type: 'number', default: 12, min: 1, max: 100 },
      { id: 'slowLength', label: 'Slow Length', type: 'number', default: 26, min: 1, max: 200 },
      { id: 'signalLength', label: 'Signal Smoothing', type: 'number', default: 9, min: 1, max: 50 },
    ],
    styles: [
      { id: 'macd', label: 'MACD Line', defaultColor: '#2962ff', defaultWidth: 1.5 },
      { id: 'signal', label: 'Signal Line', defaultColor: '#ff6d00', defaultWidth: 1.5 },
      { id: 'histogram', label: 'Histogram', defaultColor: '#26a69a', defaultWidth: 2, plotType: 'histogram' }
    ],
    defaultInputs: { fastLength: 12, slowLength: 26, signalLength: 9 },
    referenceLevels: [0]
  },
  execute(candles, inputs) {
    const source = IndicatorMath.getSource(candles, 'close');
    const fast = Number(inputs['fastLength']) || 12;
    const slow = Number(inputs['slowLength']) || 26;
    const sig = Number(inputs['signalLength']) || 9;
    const res = IndicatorMath.calculateMACD(source, fast, slow, sig);
    return {
      plots: {
        macd: res.macd,
        signal: res.signal,
        histogram: res.histogram
      },
      referenceLevels: [0]
    };
  }
});

// -------------------------------------------------------------
// 5. BOLLINGER BANDS EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'bollinger',
    name: 'Bollinger Bands',
    shortName: 'BB',
    category: 'volatility',
    isOverlay: true,
    inputs: [
      { id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 200 },
      { id: 'multiplier', label: 'StdDev Multiplier', type: 'number', default: 2, min: 0.1, max: 10, step: 0.1 },
    ],
    styles: [
      { id: 'upper', label: 'Upper Band', defaultColor: '#26a69a', defaultWidth: 1 },
      { id: 'middle', label: 'Basis (SMA)', defaultColor: '#ff9800', defaultWidth: 1.5 },
      { id: 'lower', label: 'Lower Band', defaultColor: '#26a69a', defaultWidth: 1 },
    ],
    defaultInputs: { length: 20, multiplier: 2 }
  },
  execute(candles, inputs) {
    const source = IndicatorMath.getSource(candles, 'close');
    const length = Number(inputs['length']) || 20;
    const multiplier = Number(inputs['multiplier']) || 2;
    const res = IndicatorMath.calculateBollingerBands(source, length, multiplier);
    return {
      plots: {
        upper: res.upper,
        middle: res.middle,
        lower: res.lower
      },
      bands: [
        { upperId: 'upper', lowerId: 'lower', fillColor: 'rgba(38, 166, 154, 0.08)' }
      ]
    };
  }
});

// -------------------------------------------------------------
// 6. VWAP EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'vwap',
    name: 'Volume Weighted Average Price',
    shortName: 'VWAP',
    category: 'volume',
    isOverlay: true,
    inputs: [],
    styles: [
      { id: 'plot', label: 'VWAP', defaultColor: '#9c27b0', defaultWidth: 2 }
    ],
    defaultInputs: {}
  },
  execute(candles) {
    const vwap = IndicatorMath.calculateVWAP(candles);
    return { plots: { plot: vwap } };
  }
});

// -------------------------------------------------------------
// 7. ANCHORED VWAP EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'anchored_vwap',
    name: 'Anchored VWAP',
    shortName: 'AVWAP',
    category: 'volume',
    isOverlay: true,
    inputs: [
      { id: 'anchorBarsAgo', label: 'Anchor Bars Ago', type: 'number', default: 50, min: 1, max: 500 }
    ],
    styles: [
      { id: 'plot', label: 'Anchored VWAP', defaultColor: '#e91e63', defaultWidth: 2 }
    ],
    defaultInputs: { anchorBarsAgo: 50 }
  },
  execute(candles, inputs) {
    const barsAgo = Number(inputs['anchorBarsAgo']) || 50;
    const startIdx = Math.max(0, candles.length - 1 - barsAgo);
    const result: (number | null)[] = new Array(candles.length).fill(null);

    let cumVol = 0;
    let cumVolPrice = 0;

    for (let i = startIdx; i < candles.length; i++) {
      const c = candles[i];
      const typical = (c.high + c.low + c.close) / 3;
      cumVol += c.volume;
      cumVolPrice += typical * c.volume;
      result[i] = cumVol > 0 ? cumVolPrice / cumVol : typical;
    }

    return { plots: { plot: result } };
  }
});

// -------------------------------------------------------------
// 8. STANDARD PIVOT POINTS EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'pivot_points',
    name: 'Standard Pivot Points',
    shortName: 'Pivots',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'lookback', label: 'Lookback Period', type: 'number', default: 20, min: 5, max: 100 }
    ],
    styles: [
      { id: 'pivot', label: 'Pivot (P)', defaultColor: '#ff9800', defaultWidth: 1 },
      { id: 'r1', label: 'Resistance 1 (R1)', defaultColor: '#f23645', defaultWidth: 1 },
      { id: 's1', label: 'Support 1 (S1)', defaultColor: '#089981', defaultWidth: 1 }
    ],
    defaultInputs: { lookback: 20 }
  },
  execute(candles, inputs) {
    const lb = Number(inputs['lookback']) || 20;
    const pPlots: (number | null)[] = [];
    const r1Plots: (number | null)[] = [];
    const s1Plots: (number | null)[] = [];

    for (let i = 0; i < candles.length; i++) {
      if (i < lb) {
        pPlots.push(null);
        r1Plots.push(null);
        s1Plots.push(null);
      } else {
        let h = -Infinity;
        let l = Infinity;
        for (let k = 1; k <= lb; k++) {
          h = Math.max(h, candles[i - k].high);
          l = Math.min(l, candles[i - k].low);
        }
        const c = candles[i - 1].close;
        const p = (h + l + c) / 3;
        const r1 = 2 * p - l;
        const s1 = 2 * p - h;

        pPlots.push(p);
        r1Plots.push(r1);
        s1Plots.push(s1);
      }
    }

    return {
      plots: {
        pivot: pPlots,
        r1: r1Plots,
        s1: s1Plots
      }
    };
  }
});

// -------------------------------------------------------------
// 9. WMA EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'wma',
    name: 'Weighted Moving Average',
    shortName: 'WMA',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 500 },
      {
        id: 'source', label: 'Source', type: 'select', default: 'close',
        options: [
          { label: 'Close', value: 'close' },
          { label: 'Open', value: 'open' },
          { label: 'High', value: 'high' },
          { label: 'Low', value: 'low' },
          { label: 'HL2', value: 'hl2' },
          { label: 'HLC3', value: 'hlc3' },
          { label: 'OHLC4', value: 'ohlc4' },
        ]
      }
    ],
    styles: [{ id: 'plot', label: 'WMA Line', defaultColor: '#26a69a', defaultWidth: 2 }],
    defaultInputs: { length: 20, source: 'close' }
  },
  execute(candles, inputs) {
    const source = IndicatorMath.getSource(candles, inputs['source'] || 'close');
    return { plots: { plot: IndicatorMath.calculateWMA(source, Number(inputs['length']) || 20) } };
  }
});

// -------------------------------------------------------------
// 10. VWMA EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'vwma',
    name: 'Volume Weighted Moving Average',
    shortName: 'VWMA',
    category: 'trend',
    isOverlay: true,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 500 }],
    styles: [{ id: 'plot', label: 'VWMA Line', defaultColor: '#ab47bc', defaultWidth: 2 }],
    defaultInputs: { length: 20 }
  },
  execute(candles, inputs) {
    return { plots: { plot: IndicatorMath.calculateVWMA(candles, Number(inputs['length']) || 20) } };
  }
});

// -------------------------------------------------------------
// 11. SUPERTREND EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'supertrend',
    name: 'Supertrend',
    shortName: 'ST',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'atrPeriod', label: 'ATR Period', type: 'number', default: 10, min: 1, max: 100 },
      { id: 'multiplier', label: 'Multiplier', type: 'number', default: 3, min: 0.5, max: 10, step: 0.1 }
    ],
    styles: [{ id: 'supertrend', label: 'Supertrend', defaultColor: '#34A878', defaultWidth: 2 }],
    defaultInputs: { atrPeriod: 10, multiplier: 3 }
  },
  execute(candles, inputs) {
    const res = IndicatorMath.calculateSupertrend(candles, Number(inputs['atrPeriod']) || 10, Number(inputs['multiplier']) || 3);
    return { plots: { supertrend: res.supertrend } };
  }
});

// -------------------------------------------------------------
// 12. ICHIMOKU CLOUD EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'ichimoku',
    name: 'Ichimoku Cloud',
    shortName: 'Ichimoku',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'tenkanLen', label: 'Conversion Line (Tenkan)', type: 'number', default: 9, min: 1, max: 100 },
      { id: 'kijunLen', label: 'Base Line (Kijun)', type: 'number', default: 26, min: 1, max: 200 },
      { id: 'senkouBLen', label: 'Leading Span B', type: 'number', default: 52, min: 1, max: 300 }
    ],
    styles: [
      { id: 'tenkan', label: 'Tenkan-sen', defaultColor: '#2962ff', defaultWidth: 1.5 },
      { id: 'kijun', label: 'Kijun-sen', defaultColor: '#D95B5B', defaultWidth: 1.5 },
      { id: 'spanA', label: 'Senkou Span A', defaultColor: '#34A878', defaultWidth: 1 },
      { id: 'spanB', label: 'Senkou Span B', defaultColor: '#E19D5B', defaultWidth: 1 }
    ],
    defaultInputs: { tenkanLen: 9, kijunLen: 26, senkouBLen: 52 }
  },
  execute(candles, inputs) {
    const res = IndicatorMath.calculateIchimoku(
      candles,
      Number(inputs['tenkanLen']) || 9,
      Number(inputs['kijunLen']) || 26,
      Number(inputs['senkouBLen']) || 52
    );
    return {
      plots: res,
      bands: [{ upperId: 'spanA', lowerId: 'spanB', fillColor: 'rgba(52, 168, 120, 0.10)' }]
    };
  }
});

// -------------------------------------------------------------
// 13. PARABOLIC SAR EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'parabolic_sar',
    name: 'Parabolic SAR',
    shortName: 'PSAR',
    category: 'trend',
    isOverlay: true,
    inputs: [
      { id: 'step', label: 'Step', type: 'number', default: 0.02, min: 0.005, max: 0.2, step: 0.005 },
      { id: 'maxAf', label: 'Max AF', type: 'number', default: 0.2, min: 0.05, max: 1, step: 0.05 }
    ],
    styles: [{ id: 'plot', label: 'SAR', defaultColor: '#D1A450', defaultWidth: 2, plotType: 'circles' }],
    defaultInputs: { step: 0.02, maxAf: 0.2 }
  },
  execute(candles, inputs) {
    return { plots: { plot: IndicatorMath.calculateParabolicSAR(candles, Number(inputs['step']) || 0.02, Number(inputs['maxAf']) || 0.2) } };
  }
});

// -------------------------------------------------------------
// 14. STOCHASTIC EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'stochastic',
    name: 'Stochastic Oscillator',
    shortName: 'Stoch',
    category: 'momentum',
    isOverlay: false,
    inputs: [
      { id: 'kPeriod', label: '%K Length', type: 'number', default: 14, min: 1, max: 100 },
      { id: 'smoothK', label: '%K Smoothing', type: 'number', default: 3, min: 1, max: 50 },
      { id: 'dPeriod', label: '%D Smoothing', type: 'number', default: 3, min: 1, max: 50 }
    ],
    styles: [
      { id: 'k', label: '%K', defaultColor: '#2962ff', defaultWidth: 1.5 },
      { id: 'd', label: '%D', defaultColor: '#ff6d00', defaultWidth: 1.5 }
    ],
    defaultInputs: { kPeriod: 14, smoothK: 3, dPeriod: 3 },
    referenceLevels: [80, 20]
  },
  execute(candles, inputs) {
    const res = IndicatorMath.calculateStochastic(
      candles,
      Number(inputs['kPeriod']) || 14,
      Number(inputs['smoothK']) || 3,
      Number(inputs['dPeriod']) || 3
    );
    return { plots: res, minVal: 0, maxVal: 100, referenceLevels: [80, 20] };
  }
});

// -------------------------------------------------------------
// 15. CCI EXECUTOR
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'cci',
    name: 'Commodity Channel Index',
    shortName: 'CCI',
    category: 'momentum',
    isOverlay: false,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 200 }],
    styles: [{ id: 'plot', label: 'CCI', defaultColor: '#D1A450', defaultWidth: 1.5 }],
    defaultInputs: { length: 20 },
    referenceLevels: [100, -100]
  },
  execute(candles, inputs) {
    return { plots: { plot: IndicatorMath.calculateCCI(candles, Number(inputs['length']) || 20) }, referenceLevels: [100, -100] };
  }
});

// -------------------------------------------------------------
// 16. MOMENTUM & ROC EXECUTORS
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'momentum',
    name: 'Momentum',
    shortName: 'MOM',
    category: 'momentum',
    isOverlay: false,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 10, min: 1, max: 200 }],
    styles: [{ id: 'plot', label: 'Momentum', defaultColor: '#34A878', defaultWidth: 1.5 }],
    defaultInputs: { length: 10 },
    referenceLevels: [0]
  },
  execute(candles, inputs) {
    const src = IndicatorMath.getSource(candles, 'close');
    return { plots: { plot: IndicatorMath.calculateMomentum(src, Number(inputs['length']) || 10) }, referenceLevels: [0] };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'roc',
    name: 'Rate of Change',
    shortName: 'ROC',
    category: 'momentum',
    isOverlay: false,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 12, min: 1, max: 200 }],
    styles: [{ id: 'plot', label: 'ROC %', defaultColor: '#2962ff', defaultWidth: 1.5 }],
    defaultInputs: { length: 12 },
    referenceLevels: [0]
  },
  execute(candles, inputs) {
    const src = IndicatorMath.getSource(candles, 'close');
    return { plots: { plot: IndicatorMath.calculateROC(src, Number(inputs['length']) || 12) }, referenceLevels: [0] };
  }
});

// -------------------------------------------------------------
// 17. ATR, KELTNER CHANNELS & DONCHIAN CHANNELS
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'atr',
    name: 'Average True Range',
    shortName: 'ATR',
    category: 'volatility',
    isOverlay: false,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 14, min: 1, max: 100 }],
    styles: [{ id: 'plot', label: 'ATR', defaultColor: '#E19D5B', defaultWidth: 1.5 }],
    defaultInputs: { length: 14 }
  },
  execute(candles, inputs) {
    return { plots: { plot: IndicatorMath.calculateATR(candles, Number(inputs['length']) || 14) } };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'keltner',
    name: 'Keltner Channels',
    shortName: 'KC',
    category: 'volatility',
    isOverlay: true,
    inputs: [
      { id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 200 },
      { id: 'multiplier', label: 'Multiplier', type: 'number', default: 1.5, min: 0.2, max: 10, step: 0.1 }
    ],
    styles: [
      { id: 'upper', label: 'Upper Channel', defaultColor: '#2962ff', defaultWidth: 1 },
      { id: 'middle', label: 'Basis (EMA)', defaultColor: '#ff9800', defaultWidth: 1.5 },
      { id: 'lower', label: 'Lower Channel', defaultColor: '#2962ff', defaultWidth: 1 }
    ],
    defaultInputs: { length: 20, multiplier: 1.5 }
  },
  execute(candles, inputs) {
    const res = IndicatorMath.calculateKeltnerChannels(candles, Number(inputs['length']) || 20, Number(inputs['multiplier']) || 1.5);
    return { plots: res, bands: [{ upperId: 'upper', lowerId: 'lower', fillColor: 'rgba(41, 98, 255, 0.07)' }] };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'donchian',
    name: 'Donchian Channels',
    shortName: 'DC',
    category: 'volatility',
    isOverlay: true,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 20, min: 1, max: 200 }],
    styles: [
      { id: 'upper', label: 'Upper Band', defaultColor: '#26a69a', defaultWidth: 1 },
      { id: 'middle', label: 'Middle Line', defaultColor: '#ff9800', defaultWidth: 1 },
      { id: 'lower', label: 'Lower Band', defaultColor: '#26a69a', defaultWidth: 1 }
    ],
    defaultInputs: { length: 20 }
  },
  execute(candles, inputs) {
    const res = IndicatorMath.calculateDonchianChannels(candles, Number(inputs['length']) || 20);
    return { plots: res, bands: [{ upperId: 'upper', lowerId: 'lower', fillColor: 'rgba(38, 166, 154, 0.06)' }] };
  }
});

// -------------------------------------------------------------
// Footprint fields only. A missing execution feed must leave gaps in the plot.
for (const [type,name,field,histogram] of [
  ['volume_delta','Volume Delta','delta',true],
  ['cvd','Cumulative Volume Delta','cumulativeDelta',false],
  ['delta_percent','Delta Percentage','deltaPercent',true],
  ['footprint_poc','Point of Control','pointOfControl',false],
  ['executed_buy','Buy Volume','buyVolume',true],
  ['executed_sell','Sell Volume','sellVolume',true]
] as const) {
  IndicatorRegistry.register({
    metadata:{
      type,name:name+' (Footprint)',shortName:type==='cvd'?'CVD':name,category:'volume',
      isOverlay:type==='footprint_poc',inputs:[],defaultInputs:{},
      styles:[{id:'plot',label:name,defaultColor:'#3899ce',defaultWidth:2,plotType:histogram?'histogram':'line'}]
    },
    execute(candles) {
      let runningCvd = 0;
      return {plots:{plot:candles.map(c=>{
        const flowVal = c.flow?.[field];
        if (flowVal != null) {
          if (type === 'cvd') runningCvd = Number(flowVal);
          return Number(flowVal);
        }
        const tbv = (c as any).takerBuyVolume;
        if (tbv != null && Number.isFinite(Number(tbv))) {
          const delta = 2 * Number(tbv) - Number(c.volume || 0);
          if (type === 'volume_delta') return delta;
          if (type === 'cvd') {
            runningCvd += delta;
            return runningCvd;
          }
          if (type === 'delta_percent') return c.volume ? (delta / c.volume) * 100 : 0;
          if (type === 'executed_buy') return Number(tbv);
          if (type === 'executed_sell') return Math.max(0, Number(c.volume || 0) - Number(tbv));
        }
        return null;
      })}};
    }
  });
}

// 18. VOLUME INDICATORS: VOLUME, OBV, MFI, VOLUME OSCILLATOR, A/D LINE
// -------------------------------------------------------------
IndicatorRegistry.register({
  metadata: {
    type: 'volume',
    name: 'Volume',
    shortName: 'Vol',
    category: 'volume',
    isOverlay: false,
    inputs: [
      { id: 'maLength', label: 'Volume MA Length', type: 'number', default: 20, min: 1, max: 200 }
    ],
    styles: [
      { id: 'volume', label: 'Volume', defaultColor: '#26a69a', defaultWidth: 2, plotType: 'histogram' },
      { id: 'ma', label: 'Volume MA', defaultColor: '#ff9800', defaultWidth: 1.5, plotType: 'line' }
    ],
    defaultInputs: { maLength: 20 }
  },
  execute(candles, inputs) {
    const maLength = Number(inputs['maLength']) || 20;
    const vols = candles.map(c => c.volume);
    const ma = IndicatorMath.calculateSMA(vols, maLength);
    return {
      plots: { volume: vols, ma },
      minVal: 0
    };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'obv',
    name: 'On Balance Volume',
    shortName: 'OBV',
    category: 'volume',
    isOverlay: false,
    inputs: [],
    styles: [{ id: 'plot', label: 'OBV', defaultColor: '#2962ff', defaultWidth: 1.5 }],
    defaultInputs: {}
  },
  execute(candles) {
    return { plots: { plot: IndicatorMath.calculateOBV(candles) } };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'mfi',
    name: 'Money Flow Index',
    shortName: 'MFI',
    category: 'volume',
    isOverlay: false,
    inputs: [{ id: 'length', label: 'Length', type: 'number', default: 14, min: 1, max: 100 }],
    styles: [{ id: 'plot', label: 'MFI', defaultColor: '#7e57c2', defaultWidth: 1.5 }],
    defaultInputs: { length: 14 },
    referenceLevels: [80, 20]
  },
  execute(candles, inputs) {
    return { plots: { plot: IndicatorMath.calculateMFI(candles, Number(inputs['length']) || 14) }, minVal: 0, maxVal: 100, referenceLevels: [80, 20] };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'volume_osc',
    name: 'Volume Oscillator',
    shortName: 'VolOsc',
    category: 'volume',
    isOverlay: false,
    inputs: [
      { id: 'shortLen', label: 'Short Length', type: 'number', default: 5, min: 1, max: 100 },
      { id: 'longLen', label: 'Long Length', type: 'number', default: 10, min: 2, max: 200 }
    ],
    styles: [{ id: 'plot', label: 'Vol Osc %', defaultColor: '#26a69a', defaultWidth: 1.5, plotType: 'histogram' }],
    defaultInputs: { shortLen: 5, longLen: 10 },
    referenceLevels: [0]
  },
  execute(candles, inputs) {
    return { plots: { plot: IndicatorMath.calculateVolumeOscillator(candles, Number(inputs['shortLen']) || 5, Number(inputs['longLen']) || 10) }, referenceLevels: [0] };
  }
});

IndicatorRegistry.register({
  metadata: {
    type: 'ad_line',
    name: 'Accumulation / Distribution',
    shortName: 'A/D',
    category: 'volume',
    isOverlay: false,
    inputs: [],
    styles: [{ id: 'plot', label: 'A/D Line', defaultColor: '#D1A450', defaultWidth: 1.5 }],
    defaultInputs: {}
  },
  execute(candles) {
    return { plots: { plot: IndicatorMath.calculateAccumulationDistribution(candles) } };
  }
});
