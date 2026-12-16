import { IndicatorMath } from './engine/indicator-math';
import { IndicatorRegistry } from './engine/indicator-registry';
import { ICandle } from '../../models/chart-models';

describe('Technical Indicator Calculation Engine', () => {
  // Test dataset with known values
  const prices = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

  it('calculates Simple Moving Average (SMA 5) accurately', () => {
    const sma5 = IndicatorMath.calculateSMA(prices, 5);
    // Index 0..3 must be null
    expect(sma5[0]).toBeNull();
    expect(sma5[3]).toBeNull();

    // Index 4: (10 + 11 + 12 + 13 + 14) / 5 = 60 / 5 = 12
    expect(sma5[4]).toBe(12);

    // Index 5: (11 + 12 + 13 + 14 + 15) / 5 = 65 / 5 = 13
    expect(sma5[5]).toBe(13);

    // Index 10: (16 + 17 + 18 + 19 + 20) / 5 = 90 / 5 = 18
    expect(sma5[10]).toBe(18);
  });

  it('calculates Exponential Moving Average (EMA 5) accurately with initial seed', () => {
    const ema5 = IndicatorMath.calculateEMA(prices, 5);
    // Initial EMA seed at index 4 equals SMA: 12
    expect(ema5[4]).toBe(12);

    // Multiplier = 2 / (5 + 1) = 1/3 ~ 0.3333
    // Next price = 15
    // EMA = (15 - 12) * (1/3) + 12 = 1 + 12 = 13
    expect(ema5[5]).toBeCloseTo(13, 2);
  });

  it('calculates Weighted Moving Average (WMA 3) accurately', () => {
    // WMA 3 weightSum = 1 + 2 + 3 = 6
    const wma3 = IndicatorMath.calculateWMA([10, 20, 30], 3);
    // (10*1 + 20*2 + 30*3) / 6 = (10 + 40 + 90) / 6 = 140 / 6 = 23.333
    expect(wma3[2]).toBeCloseTo(23.333, 2);
  });

  it('calculates Relative Strength Index (RSI 14) within bounds [0, 100]', () => {
    // Monotonically increasing prices should have RSI approaching 100
    const risingPrices = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
    const rsiRising = IndicatorMath.calculateRSI(risingPrices, 14);

    expect(rsiRising[14]).toBe(100);
    expect(rsiRising[29]).toBe(100);

    // Oscillating prices
    const oscillatingPrices = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 100 : 90));
    const rsiOsc = IndicatorMath.calculateRSI(oscillatingPrices, 14);
    const val = rsiOsc[25]!;
    expect(val).toBeGreaterThan(0);
    expect(val).toBeLessThan(100);
  });

  it('calculates Bollinger Bands (20, 2) and preserves upper > middle > lower bands', () => {
    const prices25 = Array.from({ length: 25 }, (_, i) => 100 + Math.sin(i) * 5);
    const bb = IndicatorMath.calculateBollingerBands(prices25, 20, 2);

    expect(bb.middle[19]).not.toBeNull();
    expect(bb.upper[19]).toBeGreaterThan(bb.middle[19]!);
    expect(bb.middle[19]!).toBeGreaterThan(bb.lower[19]!);
  });

  it('calculates VWAP accurately from typical price and volume', () => {
    const mockCandles: ICandle[] = [
      { timestamp: 1000, open: 100, high: 110, low: 90, close: 100, volume: 1000 }, // Typical = 100
      { timestamp: 2000, open: 100, high: 120, low: 100, close: 110, volume: 2000 }, // Typical = 110
    ];
    const vwap = IndicatorMath.calculateVWAP(mockCandles);

    // Bar 0: Typical 100 * 1000 / 1000 = 100
    expect(vwap[0]).toBe(100);

    // Bar 1: (100*1000 + 110*2000) / (1000 + 2000) = (100,000 + 220,000) / 3000 = 320,000 / 3000 = 106.666
    expect(vwap[1]).toBeCloseTo(106.67, 2);
  });

  it('retrieves registered indicators from IndicatorRegistry', () => {
    const metadataList = IndicatorRegistry.getAll();
    const types = metadataList.map(m => m.type);

    expect(types).toContain('sma');
    expect(types).toContain('ema');
    expect(types).toContain('rsi');
    expect(types).toContain('macd');
    expect(types).toContain('bollinger');
    expect(types).toContain('vwap');
    expect(types).toContain('supertrend');
    expect(types).toContain('ichimoku');
    expect(types).toContain('stochastic');
    expect(types).toContain('atr');
    expect(types).toContain('obv');
    expect(types).toContain('mfi');
  });

  it('executes all newly registered Trend, Momentum, Volatility, and Volume indicators without NaN/Infinity', () => {
    const candles: ICandle[] = Array.from({ length: 60 }, (_, i) => ({
      timestamp: 1700000000000 + i * 60000,
      open: 100 + Math.sin(i / 4) * 5,
      high: 104 + Math.sin(i / 4) * 5,
      low: 96 + Math.sin(i / 4) * 5,
      close: 101 + Math.sin(i / 4) * 5,
      volume: 1500 + i * 30,
    }));
    const types = IndicatorRegistry.getAll().map(m => m.type);

    for (const type of types) {
      const exec = IndicatorRegistry.get(type)!;
      const res = exec.execute(candles, { ...exec.metadata.defaultInputs });
      expect(Object.keys(res.plots).length).toBeGreaterThan(0);
      for (const series of Object.values(res.plots)) {
        expect(series.length).toBe(candles.length);
        for (const v of series) {
          if (v !== null) expect(Number.isFinite(v)).toBe(true);
        }
      }
    }
  });
});

import { SafeFormulaEngine } from './engine/formula-engine';
import { IndicatorStateService } from './services/indicator-state.service';
import { TestBed } from '@angular/core/testing';

describe('SafeFormulaEngine & Custom Indicator Management', () => {
  const sampleCandles: ICandle[] = Array.from({ length: 40 }, (_, i) => ({
    timestamp: 1700000000000 + i * 60000,
    open: 100 + i,
    high: 103 + i,
    low: 98 + i,
    close: 101 + i,
    volume: 1000 + i * 25,
  }));

  it('validates and evaluates SMA, EMA, % change, and custom momentum formulas accurately', () => {
    const smaRes = SafeFormulaEngine.evaluate('SMA(close, length)', sampleCandles, { length: 5 });
    expect(smaRes.error).toBeUndefined();
    expect(smaRes.values[4]).toBeCloseTo(103, 5); // avg(101..105) = 103

    const pctRes = SafeFormulaEngine.evaluate('((close - close[1]) / close[1]) * 100', sampleCandles);
    expect(pctRes.error).toBeUndefined();
    expect(pctRes.values[0]).toBeNull();
    expect(pctRes.values[1]).toBeCloseTo((1 / 101) * 100, 4);

    const spreadRes = SafeFormulaEngine.evaluate('close - SMA(close, length)', sampleCandles, { length: 5 });
    expect(spreadRes.values[4]).toBeCloseTo(105 - 103, 5);
  });

  it('handles division by zero safely without NaN/Infinity and rejects unsafe or invalid expressions', () => {
    const divZero = SafeFormulaEngine.evaluate('close / (close - close)', sampleCandles);
    expect(divZero.values.every(v => v === null)).toBe(true);

    expect(SafeFormulaEngine.validate('').valid).toBe(false);
    expect(SafeFormulaEngine.validate('UNKNOWN_FN(close)', []).valid).toBe(false);
    expect(SafeFormulaEngine.validate('window', []).valid).toBe(false);
    expect(SafeFormulaEngine.validate('document.cookie', []).valid).toBe(false);

    // Negative lookahead index rejected at evaluation
    const negIdx = SafeFormulaEngine.evaluate('close[-1]', sampleCandles);
    expect(negIdx.error).toBeDefined();
  });

  it('supports per-pane isolation, templates, and custom indicator CRUD in IndicatorStateService', () => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    const svc = TestBed.inject(IndicatorStateService);

    svc.setActivePane('pane-1');
    const beforePane1 = svc.activeIndicators().length;
    svc.setActivePane('pane-2');
    expect(svc.activeIndicators().length).toBe(0);

    const rsi = svc.addIndicator('rsi', { length: 14 }, 'pane-2')!;
    expect(svc.getIndicatorsForPane('pane-2').length).toBe(1);
    expect(svc.getIndicatorsForPane('pane-1').length).toBe(beforePane1);

    const tpl = svc.saveTemplate('Fast RSI', rsi);
    expect(svc.savedTemplates().length).toBe(1);
    svc.applyTemplate(tpl, 'pane-1');
    expect(svc.getIndicatorsForPane('pane-1').length).toBe(beforePane1 + 1);

    const custom = svc.saveCustomIndicator({
      name: 'My Spread',
      shortName: 'MYSP',
      description: 'Test',
      category: 'custom',
      isOverlay: false,
      inputs: [{ id: 'length', label: 'Length', defaultValue: 5 }],
      plots: [{ id: 'p1', label: 'Spread', formula: 'close - SMA(close, length)', color: '#D1A450', lineWidth: 2, plotType: 'line' }],
      referenceLevels: [0],
    });

    const inst = svc.addCustomIndicatorToChart(custom, 'pane-2');
    const calc = IndicatorRegistry.calculate(inst, sampleCandles);
    expect(calc?.plots['p1'][4]).toBeCloseTo(2, 5);

    const copy = svc.duplicateCustomIndicator(custom.id);
    expect(copy?.name).toContain('(Copy)');
    svc.deleteCustomIndicator(custom.id);
    expect(svc.customDefinitions().some(d => d.id === custom.id)).toBe(false);
  });

  it('allows adding the same indicator up to 10 instances max per pane', () => {
    const svc = TestBed.inject(IndicatorStateService);
    const paneId = 'pane-multi-test';

    for (let i = 0; i < 10; i++) {
      const added = svc.addIndicator('sma', { length: 10 + i }, paneId);
      expect(added).not.toBeNull();
    }
    expect(svc.getTypeCountInPane('sma', paneId)).toBe(10);

    // 11th instance of the same indicator is rejected
    const eleventh = svc.addIndicator('sma', { length: 99 }, paneId);
    expect(eleventh).toBeNull();
    expect(svc.getTypeCountInPane('sma', paneId)).toBe(10);
  });
});
