import { IDrawing, ILogicalPoint, HitTestResult } from '../models/drawing-models';
import { CoordinateTransformer } from '../../engine/coordinate-transformer';
import { GeometryMath } from './geometry-math';
import { ICandle } from '../../models/chart-models';

export interface IDrawingToolDefinition {
  type: string;
  name: string;
  requiredPoints: number;
  render(
    ctx: CanvasRenderingContext2D,
    drawing: IDrawing,
    transformer: CoordinateTransformer,
    candles: ICandle[]
  ): void;
  hitTest(
    screenX: number,
    screenY: number,
    drawing: IDrawing,
    transformer: CoordinateTransformer,
    candles: ICandle[]
  ): HitTestResult;
}

export class DrawingToolRegistry {
  private static tools = new Map<string, IDrawingToolDefinition>();

  public static register(tool: IDrawingToolDefinition): void {
    this.tools.set(tool.type, tool);
  }

  public static get(type: string): IDrawingToolDefinition | undefined {
    return this.tools.get(type);
  }

  public static getAll(): IDrawingToolDefinition[] {
    return Array.from(this.tools.values());
  }
}

/** Estimates the typical candle duration in ms using the median of recent positive intervals. */
export function estimateBarIntervalMs(candles: ICandle[]): number {
  if (!candles || candles.length < 2) return 60_000;
  const deltas: number[] = [];
  const start = Math.max(1, candles.length - 12);
  for (let i = start; i < candles.length; i++) {
    const diff = candles[i].timestamp - candles[i - 1].timestamp;
    if (diff > 0) deltas.push(diff);
  }
  if (deltas.length === 0) return 60_000;
  deltas.sort((a, b) => a - b);
  return deltas[Math.floor(deltas.length / 2)];
}

/** Resolves a timestamp to a continuous fractional bar index, extending smoothly past the last/first candle. */
export function resolveBarIndex(candles: ICandle[], time: number): number {
  if (!candles || candles.length === 0) return 0;
  const lastIdx = candles.length - 1;
  if (time >= candles[lastIdx].timestamp) {
    const intervalMs = estimateBarIntervalMs(candles);
    return lastIdx + (time - candles[lastIdx].timestamp) / intervalMs;
  }
  if (time <= candles[0].timestamp) {
    const intervalMs = estimateBarIntervalMs(candles);
    return (time - candles[0].timestamp) / intervalMs;
  }

  // Binary search bracket [lo, hi] for linear sub-bar interpolation
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].timestamp <= time) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const span = candles[hi].timestamp - candles[lo].timestamp;
  if (span <= 0) return lo;
  return lo + (time - candles[lo].timestamp) / span;
}

/** Converts any bar index (including fractional & future indices) into a timestamp. */
export function barIndexToTime(candles: ICandle[], barIndex: number): number {
  if (!candles || candles.length === 0) return Date.now();
  const lastIdx = candles.length - 1;
  const intervalMs = estimateBarIntervalMs(candles);
  if (barIndex >= lastIdx) {
    return Math.round(candles[lastIdx].timestamp + (barIndex - lastIdx) * intervalMs);
  }
  if (barIndex <= 0) {
    return Math.round(candles[0].timestamp + barIndex * intervalMs);
  }
  const lo = Math.floor(barIndex);
  const hi = Math.min(lastIdx, lo + 1);
  const frac = barIndex - lo;
  return Math.round(candles[lo].timestamp + frac * (candles[hi].timestamp - candles[lo].timestamp));
}

/** Helper to convert logical point to screen coordinate based on candle timestamps */
export function logicalToScreen(
  point: ILogicalPoint,
  transformer: CoordinateTransformer,
  candles: ICandle[]
): { x: number; y: number } {
  const y = transformer.priceToScreenY(point.price);

  if (!candles || candles.length === 0) {
    return { x: 0, y };
  }

  const barIndex = resolveBarIndex(candles, point.time);
  const x = transformer.indexToScreenX(barIndex, candles.length);
  return { x, y };
}

/** Render circular selection handle with subtle halo for clear grab target */
export function renderAnchorHandle(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(41, 98, 255, 0.22)';
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#2962ff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// -------------------------------------------------------------
// 1. TRENDLINE TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'trendline',
  name: 'Trend Line',
  requiredPoints: 2,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 2) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    ctx.save();
    ctx.strokeStyle = drawing.style.strokeColor;
    ctx.lineWidth = drawing.style.strokeWidth;
    if (drawing.style.lineDash) ctx.setLineDash(drawing.style.lineDash);

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    if (drawing.selected) {
      renderAnchorHandle(ctx, p1.x, p1.y);
      renderAnchorHandle(ctx, p2.x, p2.y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    // Check anchor handles first (radius 8px)
    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };

    // Check line segment proximity (tolerance 6px)
    const dist = GeometryMath.distanceToSegment(screenX, screenY, p1.x, p1.y, p2.x, p2.y);
    if (dist <= 6) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 2. HORIZONTAL LINE TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'horizontal',
  name: 'Horizontal Line',
  requiredPoints: 1,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 1) return;
    const y = transformer.priceToScreenY(drawing.points[0].price);

    ctx.save();
    ctx.strokeStyle = drawing.style.strokeColor;
    ctx.lineWidth = drawing.style.strokeWidth;
    if (drawing.style.lineDash) ctx.setLineDash(drawing.style.lineDash);

    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(20000, Math.round(y) + 0.5); // span entire viewport
    ctx.stroke();

    if (drawing.selected) {
      renderAnchorHandle(ctx, 120, y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
    const y = transformer.priceToScreenY(drawing.points[0].price);
    if (Math.abs(screenY - y) <= 6) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 3. RAY TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'ray',
  name: 'Ray',
  requiredPoints: 2,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 2) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    // Project forward
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const length = Math.hypot(dx, dy) || 1;
    const extendX = p1.x + (dx / length) * 5000;
    const extendY = p1.y + (dy / length) * 5000;

    ctx.save();
    ctx.strokeStyle = drawing.style.strokeColor;
    ctx.lineWidth = drawing.style.strokeWidth;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(extendX, extendY);
    ctx.stroke();

    if (drawing.selected) {
      renderAnchorHandle(ctx, p1.x, p1.y);
      renderAnchorHandle(ctx, p2.x, p2.y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };

    const dist = GeometryMath.distanceToRay(screenX, screenY, p1.x, p1.y, p2.x, p2.y);
    if (dist <= 6) return { hit: true, drawing, anchorIndex: null };
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 4. RECTANGLE / BOX TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'rectangle',
  name: 'Rectangle Box',
  requiredPoints: 2,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 2) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    const x = Math.min(p1.x, p2.x);
    const y = Math.min(p1.y, p2.y);
    const w = Math.abs(p2.x - p1.x);
    const h = Math.abs(p2.y - p1.y);

    ctx.save();
    if (drawing.style.fillColor) {
      ctx.fillStyle = drawing.style.fillColor;
      ctx.fillRect(x, y, w, h);
    }

    ctx.strokeStyle = drawing.style.strokeColor;
    ctx.lineWidth = drawing.style.strokeWidth;
    ctx.strokeRect(x, y, w, h);

    if (drawing.selected) {
      renderAnchorHandle(ctx, p1.x, p1.y);
      renderAnchorHandle(ctx, p2.x, p2.y);
      renderAnchorHandle(ctx, p1.x, p2.y);
      renderAnchorHandle(ctx, p2.x, p1.y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };

    // Check borders or interior
    if (GeometryMath.pointInRect(screenX, screenY, p1.x, p1.y, p2.x, p2.y)) {
      return { hit: true, drawing, anchorIndex: null };
    }
    if (GeometryMath.distanceToRectBorder(screenX, screenY, p1.x, p1.y, p2.x, p2.y) <= 6) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 5. FIBONACCI RETRACEMENT TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'fib_retracement',
  name: 'Fibonacci Retracement',
  requiredPoints: 2,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 2) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    const price1 = drawing.points[0].price;
    const price2 = drawing.points[1].price;
    const diff = price2 - price1;

    const defaultLevels = [
      { ratio: 0.0, label: '0.0% (Base)', enabled: true },
      { ratio: 0.236, label: '23.6%', enabled: true },
      { ratio: 0.382, label: '38.2%', enabled: true },
      { ratio: 0.500, label: '50.0%', enabled: true },
      { ratio: 0.618, label: '61.8% (Golden)', enabled: true, color: '#089981' },
      { ratio: 0.786, label: '78.6%', enabled: true },
      { ratio: 1.000, label: '100.0%', enabled: true },
    ];
    const customLevels = drawing.extraProps?.['levels'] as
      | { ratio: number; label: string; enabled: boolean; color?: string }[]
      | undefined;
    const fibRatios = (customLevels && customLevels.length > 0 ? customLevels : defaultLevels).filter(
      l => l.enabled !== false
    );

    const lineStyle = (drawing.extraProps?.['lineStyle'] as 'dotted' | 'dashed' | 'solid') || 'dotted';
    const showPrices = drawing.extraProps?.['showPrices'] !== false;
    const showPercents = drawing.extraProps?.['showPercents'] !== false;
    const extendRight = Boolean(drawing.extraProps?.['extendRight']);

    const leftX = Math.min(p1.x, p2.x);
    const rightX = extendRight ? ctx.canvas.width - 70 : Math.max(p1.x, p2.x) + 120;

    ctx.save();
    ctx.font = '10px -apple-system, sans-serif';
    ctx.fillStyle = '#787b86';
    ctx.lineCap = 'round';

    fibRatios.forEach((fib) => {
      const levelPrice = price1 + diff * fib.ratio;
      const y = Math.round(transformer.priceToScreenY(levelPrice)) + 0.5;

      ctx.strokeStyle = fib.color || (fib.ratio === 0.618 ? '#089981' : drawing.style.strokeColor);
      ctx.lineWidth = drawing.style.strokeWidth || (fib.ratio === 0.618 ? 1.75 : 1.25);
      if (lineStyle === 'solid') {
        ctx.setLineDash([]);
      } else if (lineStyle === 'dashed') {
        ctx.setLineDash([5, 4]);
      } else {
        ctx.setLineDash([1.5, 3.5]);
      }

      ctx.beginPath();
      ctx.moveTo(leftX, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();

      const parts: string[] = [];
      if (showPercents) parts.push(fib.label);
      if (showPrices) parts.push(levelPrice.toFixed(2));
      if (parts.length > 0) {
        ctx.fillText(parts.join(' - '), rightX - 110, y - 4);
      }
    });

    if (drawing.selected) {
      // Small crisp dot handles for Fib anchor points
      for (const pt of [p1, p2]) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = drawing.style.strokeColor || '#2962ff';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };

    const leftX = Math.min(p1.x, p2.x) - 10;
    const rightX = Math.max(p1.x, p2.x) + 130;
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);

    if (screenX >= leftX && screenX <= rightX && screenY >= minY - 6 && screenY <= maxY + 6) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 6. LONG POSITION RISK/REWARD TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'long_position',
  name: 'Long Position Risk/Reward',
  requiredPoints: 2,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 2) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    const entryPrice = drawing.points[0].price;
    const targetPrice = drawing.points[1].price;
    const stopPrice = entryPrice - (targetPrice - entryPrice) * 0.5; // Default 1:2 R:R stop

    const entryY = transformer.priceToScreenY(entryPrice);
    const targetY = transformer.priceToScreenY(targetPrice);
    const stopY = transformer.priceToScreenY(stopPrice);

    const width = 120;
    const x = p1.x;

    ctx.save();
    // Target Box (Profit - Green)
    ctx.fillStyle = 'rgba(8, 153, 129, 0.2)';
    ctx.fillRect(x, targetY, width, entryY - targetY);

    // Stop Box (Loss - Red)
    ctx.fillStyle = 'rgba(242, 54, 69, 0.2)';
    ctx.fillRect(x, entryY, width, stopY - entryY);

    // Entry, Target, Stop borders
    ctx.strokeStyle = '#2962ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, entryY);
    ctx.lineTo(x + width, entryY);
    ctx.stroke();

    ctx.strokeStyle = '#089981';
    ctx.beginPath();
    ctx.moveTo(x, targetY);
    ctx.lineTo(x + width, targetY);
    ctx.stroke();

    ctx.strokeStyle = '#f23645';
    ctx.beginPath();
    ctx.moveTo(x, stopY);
    ctx.lineTo(x + width, stopY);
    ctx.stroke();

    // R:R Text
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('Target: 2.00 R', x + 10, targetY + 16);
    ctx.fillText('Stop Loss', x + 10, stopY - 8);

    if (drawing.selected) {
      renderAnchorHandle(ctx, p1.x, p1.y);
      renderAnchorHandle(ctx, p2.x, p2.y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);

    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };

    const width = 120;
    const entryPrice = drawing.points[0].price;
    const targetPrice = drawing.points[1].price;
    const stopPrice = entryPrice - (targetPrice - entryPrice) * 0.5;

    const topY = Math.min(transformer.priceToScreenY(targetPrice), transformer.priceToScreenY(stopPrice));
    const botY = Math.max(transformer.priceToScreenY(targetPrice), transformer.priceToScreenY(stopPrice));

    if (screenX >= p1.x && screenX <= p1.x + width && screenY >= topY && screenY <= botY) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 10. FIBONACCI EXTENSION TOOL (Trend-Based Fib Extension)
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'fib_extension',
  name: 'Trend-Based Fib Extension',
  requiredPoints: 3,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 3) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);
    const p3 = logicalToScreen(drawing.points[2], transformer, candles);

    const waveDelta = drawing.points[1].price - drawing.points[0].price;
    const basePrice = drawing.points[2].price;
    const levels = [0, 0.382, 0.618, 1.0, 1.618, 2.618];
    const colors = ['#787b86', '#089981', '#2962ff', '#f5a623', '#e91e63', '#9c27b0'];

    ctx.save();
    // Baseline legs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const xRight = Math.max(p1.x, p2.x, p3.x) + 160;

    levels.forEach((lvl, idx) => {
      const extPrice = basePrice + (waveDelta * lvl);
      const y = transformer.priceToScreenY(extPrice);

      ctx.strokeStyle = colors[idx % colors.length];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p3.x, y);
      ctx.lineTo(xRight, y);
      ctx.stroke();

      ctx.fillStyle = colors[idx % colors.length];
      ctx.font = '10px monospace';
      ctx.fillText(`${lvl} (${extPrice.toFixed(2)})`, xRight + 4, y + 3);
    });

    if (drawing.selected) {
      renderAnchorHandle(ctx, p1.x, p1.y);
      renderAnchorHandle(ctx, p2.x, p2.y);
      renderAnchorHandle(ctx, p3.x, p3.y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 3) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);
    const p3 = logicalToScreen(drawing.points[2], transformer, candles);

    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };
    if (Math.hypot(screenX - p3.x, screenY - p3.y) <= 8) return { hit: true, drawing, anchorIndex: 2 };

    const minX = Math.min(p1.x, p2.x, p3.x) - 10;
    const maxX = Math.max(p1.x, p2.x, p3.x) + 200;
    const minY = Math.min(p1.y, p2.y, p3.y) - 30;
    const maxY = Math.max(p1.y, p2.y, p3.y) + 30;

    if (screenX >= minX && screenX <= maxX && screenY >= minY && screenY <= maxY) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

// -------------------------------------------------------------
// 11. ANDREWS' PITCHFORK TOOL
// -------------------------------------------------------------
DrawingToolRegistry.register({
  type: 'pitchfork',
  name: "Andrews' Pitchfork",
  requiredPoints: 3,
  render(ctx, drawing, transformer, candles) {
    if (drawing.points.length < 3) return;
    const p1 = logicalToScreen(drawing.points[0], transformer, candles); // Center anchor (A)
    const p2 = logicalToScreen(drawing.points[1], transformer, candles); // Upper anchor (B)
    const p3 = logicalToScreen(drawing.points[2], transformer, candles); // Lower anchor (C)

    // Midpoint between B and C
    const midX = (p2.x + p3.x) / 2;
    const midY = (p2.y + p3.y) / 2;

    // Vector from A through midpoint
    const dx = midX - p1.x;
    const dy = midY - p1.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return;

    const uX = dx / len;
    const uY = dy / len;
    const rayDist = 400;

    ctx.save();
    ctx.strokeStyle = drawing.style.strokeColor || '#2962ff';
    ctx.lineWidth = drawing.style.strokeWidth || 1;

    // Median line through midpoint
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p1.x + uX * (len + rayDist), p1.y + uY * (len + rayDist));
    ctx.stroke();

    // Upper tine through B parallel to median
    ctx.beginPath();
    ctx.moveTo(p2.x, p2.y);
    ctx.lineTo(p2.x + uX * rayDist, p2.y + uY * rayDist);
    ctx.stroke();

    // Lower tine through C parallel to median
    ctx.beginPath();
    ctx.moveTo(p3.x, p3.y);
    ctx.lineTo(p3.x + uX * rayDist, p3.y + uY * rayDist);
    ctx.stroke();

    // Base connection between B and C
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.stroke();

    if (drawing.selected) {
      renderAnchorHandle(ctx, p1.x, p1.y);
      renderAnchorHandle(ctx, p2.x, p2.y);
      renderAnchorHandle(ctx, p3.x, p3.y);
    }
    ctx.restore();
  },
  hitTest(screenX, screenY, drawing, transformer, candles) {
    if (drawing.points.length < 3) return { hit: false, drawing: null, anchorIndex: null };
    const p1 = logicalToScreen(drawing.points[0], transformer, candles);
    const p2 = logicalToScreen(drawing.points[1], transformer, candles);
    const p3 = logicalToScreen(drawing.points[2], transformer, candles);

    if (Math.hypot(screenX - p1.x, screenY - p1.y) <= 8) return { hit: true, drawing, anchorIndex: 0 };
    if (Math.hypot(screenX - p2.x, screenY - p2.y) <= 8) return { hit: true, drawing, anchorIndex: 1 };
    if (Math.hypot(screenX - p3.x, screenY - p3.y) <= 8) return { hit: true, drawing, anchorIndex: 2 };

    const minX = Math.min(p1.x, p2.x, p3.x) - 10;
    const maxX = Math.max(p1.x, p2.x, p3.x) + 400;
    const minY = Math.min(p1.y, p2.y, p3.y) - 50;
    const maxY = Math.max(p1.y, p2.y, p3.y) + 50;

    if (screenX >= minX && screenX <= maxX && screenY >= minY && screenY <= maxY) {
      return { hit: true, drawing, anchorIndex: null };
    }
    return { hit: false, drawing: null, anchorIndex: null };
  }
});

import { registerExtendedDrawingTools } from './drawing-tools-extended';
registerExtendedDrawingTools();
