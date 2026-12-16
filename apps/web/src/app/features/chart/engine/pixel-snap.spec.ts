import {
  computeCanvasBackingSize,
  computeCandleGeometry,
  snapStrokeToDevicePixel,
  snapToDevicePixel,
} from './pixel-snap';
import { THEME_LIST } from '../../../core/state/theme.registry';

describe('Chart Pixel Snapping & Theme Tokens', () => {
  it('computes backing canvas size for DPR 1, 1.25, 1.5, and 2', () => {
    expect(computeCanvasBackingSize(1000, 500, 1)).toEqual({ backingWidth: 1000, backingHeight: 500, dpr: 1 });
    expect(computeCanvasBackingSize(1000, 500, 1.25)).toEqual({ backingWidth: 1250, backingHeight: 625, dpr: 1.25 });
    expect(computeCanvasBackingSize(1001, 501, 1.5)).toEqual({ backingWidth: 1502, backingHeight: 752, dpr: 1.5 });
    expect(computeCanvasBackingSize(800, 400, 2)).toEqual({ backingWidth: 1600, backingHeight: 800, dpr: 2 });
  });

  it('snaps strokes and candle geometry to whole device pixels', () => {
    for (const dpr of [1, 1.25, 1.5, 2]) {
      const s = snapStrokeToDevicePixel(100.37, dpr);
      expect(Math.abs((s * dpr) % 1 - 0.5)).toBeLessThan(1e-6);

      const f = snapToDevicePixel(100.37, dpr);
      expect(Math.abs((f * dpr) - Math.round(f * dpr))).toBeLessThan(1e-6);

      const geom = computeCandleGeometry(120.4, 7.2, dpr);
      expect(geom.bodyWidth).toBeGreaterThan(0);
      expect(geom.wickX).toBeGreaterThan(geom.bodyX);
      expect(geom.wickX).toBeLessThan(geom.bodyX + geom.bodyWidth);
    }
  });

  it('defines all required chart color tokens on every theme', () => {
    for (const t of THEME_LIST) {
      expect(t.chart.background).toBeTruthy();
      expect(t.chart.gridColor).toBeTruthy();
      expect(t.chart.crosshairColor).toBeTruthy();
      expect(t.chart.textColor).toBeTruthy();
      expect(t.chart.bullColor).toBeTruthy();
      expect(t.chart.bearColor).toBeTruthy();
      expect(t.chart.candleUpBorder).toBeTruthy();
      expect(t.chart.candleDownBorder).toBeTruthy();
      expect(t.chart.wickUp).toBeTruthy();
      expect(t.chart.wickDown).toBeTruthy();
    }
  });
});
