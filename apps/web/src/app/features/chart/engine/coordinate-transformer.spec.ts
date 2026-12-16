import { CoordinateTransformer } from './coordinate-transformer';
import { ViewportTransform } from '../models/chart-models';

describe('CoordinateTransformer', () => {
  let transformer: CoordinateTransformer;
  let transform: ViewportTransform;

  beforeEach(() => {
    transform = {
      scrollOffset: 0,
      minPrice: 100,
      maxPrice: 200,
      basePrice: 150,
      width: 800,
      height: 400,
    };
    transformer = new CoordinateTransformer(transform, 10, 'normal');
  });

  it('translates linear price to screen Y correctly', () => {
    // Max price (200) should be at top (Y=0)
    expect(transformer.priceToScreenY(200)).toBe(0);

    // Min price (100) should be at bottom (Y=400)
    expect(transformer.priceToScreenY(100)).toBe(400);

    // Mid price (150) should be at middle (Y=200)
    expect(transformer.priceToScreenY(150)).toBe(200);
  });

  it('translates screen Y back to price accurately', () => {
    expect(transformer.screenYToPrice(0)).toBe(200);
    expect(transformer.screenYToPrice(400)).toBe(100);
    expect(transformer.screenYToPrice(200)).toBe(150);
  });

  it('translates bar index to screen X based on bar spacing', () => {
    const totalBars = 100;
    // Latest bar (index 99) with scrollOffset 0 should be at width (800)
    expect(transformer.indexToScreenX(99, totalBars)).toBe(800);

    // One bar before (index 98) with barSpacing 10 should be at 790
    expect(transformer.indexToScreenX(98, totalBars)).toBe(790);
  });

  it('translates screen X to bar index accurately', () => {
    const totalBars = 100;
    expect(transformer.screenXToIndex(800, totalBars)).toBe(99);
    expect(transformer.screenXToIndex(790, totalBars)).toBe(98);
  });

  it('calculates logarithmic scale transform monotonically', () => {
    transformer.update(transform, 10, 'logarithmic');
    const yLow = transformer.priceToScreenY(110);
    const yMid = transformer.priceToScreenY(150);
    const yHigh = transformer.priceToScreenY(190);

    expect(yHigh).toBeLessThan(yMid);
    expect(yMid).toBeLessThan(yLow);
  });

  it('calculates percentage scale transform relative to basePrice', () => {
    transformer.update(transform, 10, 'percentage');
    // basePrice is 150 (0% change), should be at screen middle (Y=200)
    expect(transformer.priceToScreenY(150)).toBeCloseTo(200);
  });
});
