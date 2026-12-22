import { ICandle } from '../models/chart-models';
import { compilePineScript } from './engine/pine-script-compiler';
import { computeLuxAlgoSmc } from './engine/luxalgo-smc-engine';

const LUXALGO_SMC_SAMPLE = `//@version=5
indicator('Smart Money Concepts [LuxAlgo]', 'LuxAlgo - Smart Money Concepts', overlay = true)
GREEN = #089981
RED = #F23645
HISTORICAL = 'Historical'
PRESENT = 'Present'
COLORED = 'Colored'
MONOCHROME = 'Monochrome'
ALL = 'All'
BOS = 'BOS'
CHOCH = 'CHoCH'
SMART_GROUP = 'Smart Money Concepts'
INTERNAL_GROUP = 'Real Time Internal Structure'
SWING_GROUP = 'Real Time Swing Structure'
BLOCKS_GROUP = 'Order Blocks'
EQUAL_GROUP = 'EQH/EQL'
modeInput = input.string(HISTORICAL, 'Mode', group = SMART_GROUP, options = [HISTORICAL, PRESENT])
styleInput = input.string(COLORED, 'Style', group = SMART_GROUP, options = [COLORED, MONOCHROME])
showTrendInput = input(false, 'Color Candles', group = SMART_GROUP)
showInternalsInput = input(true, 'Show Internal Structure', group = INTERNAL_GROUP)
showInternalBullInput = input.string(ALL, 'Bullish Structure', group = INTERNAL_GROUP, options = [ALL, BOS, CHOCH])
internalBullColorInput = input(GREEN, '', group = INTERNAL_GROUP)
swingsLengthInput = input.int(50, '', group = SWING_GROUP, minval = 10)
internalBullishOrderBlockColor = input.color(color.new(#3179f5, 80), 'Internal Bullish OB', group = BLOCKS_GROUP)
equalHighsLowsThresholdInput = input.float(0.1, 'Threshold', group = EQUAL_GROUP, minval = 0, maxval = 0.5, step = 0.1)
getCurrentStructure(int size) => 0
displayStructure(bool internal = false) => 0
storeOrdeBlock(int bias) => 0
`;

describe('LuxAlgo Smart Money Concepts Pine Script v5 & Engine', () => {
  test('compiles LuxAlgo SMC with accurate typed inputs (no fake 14 fallbacks)', () => {
    const res = compilePineScript(LUXALGO_SMC_SAMPLE);
    expect(res.ok).toBe(true);
    expect(res.engineType).toBe('luxalgo-smc');
    expect(res.name).toBe('Smart Money Concepts [LuxAlgo]');
    expect(res.shortName).toBe('LuxAlgo - Smart Money Concepts');
    expect(res.isOverlay).toBe(true);

    const byId = new Map(res.inputs.map(i => [i.id, i]));
    expect(byId.get('modeInput')).toMatchObject({ type: 'select', defaultValue: 'Historical', group: 'Smart Money Concepts' });
    expect(byId.get('modeInput')?.options?.map(o => o.value)).toEqual(['Historical', 'Present']);
    expect(byId.get('showTrendInput')).toMatchObject({ type: 'bool', defaultValue: false });
    expect(byId.get('showInternalsInput')).toMatchObject({ type: 'bool', defaultValue: true });
    expect(byId.get('internalBullColorInput')).toMatchObject({ type: 'color', defaultValue: '#089981' });
    expect(byId.get('swingsLengthInput')).toMatchObject({ type: 'number', defaultValue: 50, min: 10 });
    expect(byId.get('internalBullishOrderBlockColor')).toMatchObject({ type: 'color', defaultValue: '#3179f5' });
    expect(byId.get('equalHighsLowsThresholdInput')).toMatchObject({ type: 'number', defaultValue: 0.1, min: 0, max: 0.5, step: 0.1 });
  });

  test('computes BOS/CHoCH, Order Blocks, FVGs, and Strong/Weak High/Low extremes', () => {
    const start = Date.parse('2026-12-18T04:00:00Z');
    const candles: ICandle[] = Array.from({ length: 120 }, (_, i) => {
      const wave = Math.sin(i / 4) * 8 + i * 0.18;
      const base = 100 + wave;
      return {
        timestamp: start + i * 15 * 60_000,
        open: base - 0.8,
        high: base + 2.2,
        low: base - 2.2,
        close: base + (i % 2 === 0 ? 1.1 : -0.9),
        volume: 1000 + i * 5,
      };
    });

    const out = computeLuxAlgoSmc(candles, {
      modeInput: 'Historical',
      showInternalsInput: true,
      showStructureInput: true,
      showInternalOrderBlocksInput: true,
      showFairValueGapsInput: true,
      showDailyLevelsInput: true,
      swingsLengthInput: 20,
    });
    expect(out.structures.length).toBeGreaterThan(0);
    expect(out.trailing).not.toBeNull();
    expect(out.trailing!.top).toBeGreaterThan(out.trailing!.bottom);
    expect(out.trendBiasByBar).toHaveLength(120);
  });
});
