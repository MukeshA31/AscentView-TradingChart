import { IDrawing, HitTestResult } from '../models/drawing-models';
import { CoordinateTransformer } from '../../engine/coordinate-transformer';
import { GeometryMath } from './geometry-math';
import { ICandle } from '../../models/chart-models';
import { DrawingToolRegistry, logicalToScreen, renderAnchorHandle, resolveBarIndex } from './drawing-registry';

function hitTestAnchorsAndSegments(
  screenX: number,
  screenY: number,
  drawing: IDrawing,
  pts: { x: number; y: number }[],
  closed: boolean = false
): HitTestResult {
  for (let i = 0; i < pts.length; i++) {
    if (Math.hypot(screenX - pts[i].x, screenY - pts[i].y) <= 8) {
      return { hit: true, drawing, anchorIndex: i };
    }
  }
  const limit = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < limit; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (GeometryMath.distanceToSegment(screenX, screenY, a.x, a.y, b.x, b.y) <= 7) {
      return { hit: true, drawing, anchorIndex: null };
    }
  }
  return { hit: false, drawing: null, anchorIndex: null };
}

function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg: string = '#ffffff'): void {
  ctx.save();
  ctx.font = '600 10px "Chivo Mono", monospace';
  const w = ctx.measureText(text).width + 12;
  const h = 18;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect?.(x, y, w, h, 4);
  if (!ctx.roundRect) ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y + h / 2);
  ctx.restore();
}

function drawArrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, size: number = 9): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

function findBarIndex(candles: ICandle[], time: number): number {
  return Math.round(resolveBarIndex(candles, time));
}

export function registerExtendedDrawingTools(): void {
  // 1. LINE VARIANTS
  DrawingToolRegistry.register({
    type: 'info_line',
    name: 'Info Line',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const dp = drawing.points[1].price - drawing.points[0].price;
      const pct = drawing.points[0].price ? (dp / drawing.points[0].price) * 100 : 0;
      const deg = ((Math.atan2(-(p2.y - p1.y), p2.x - p1.x) * 180) / Math.PI).toFixed(1);

      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      drawBadge(ctx, (p1.x + p2.x) / 2 - 40, (p1.y + p2.y) / 2 - 22, `${dp >= 0 ? '+' : ''}${dp.toFixed(2)} (${pct.toFixed(2)}%) ${deg}°`, drawing.style.strokeColor);
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  DrawingToolRegistry.register({
    type: 'trend_angle',
    name: 'Trend Angle',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const deg = ((Math.atan2(-(p2.y - p1.y), p2.x - p1.x) * 180) / Math.PI).toFixed(1);

      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p1.x + 55, p1.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = drawing.style.strokeColor;
      ctx.font = '600 11px "Chivo Mono", monospace';
      ctx.fillText(`${deg}°`, p1.x + 28, p1.y - 6);
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  DrawingToolRegistry.register({
    type: 'horizontal_ray',
    name: 'Horizontal Ray',
    requiredPoints: 1,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 1) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(ctx.canvas.width, p1.y);
      ctx.stroke();
      if (drawing.selected) renderAnchorHandle(ctx, p1.x, p1.y);
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 8) return { hit: true, drawing: d, anchorIndex: 0 };
      if (sx >= p1.x && Math.abs(sy - p1.y) <= 6) return { hit: true, drawing: d, anchorIndex: null };
      return { hit: false, drawing: null, anchorIndex: null };
    },
  });

  DrawingToolRegistry.register({
    type: 'crossline',
    name: 'Crossline',
    requiredPoints: 1,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 1) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, p1.y);
      ctx.lineTo(ctx.canvas.width, p1.y);
      ctx.moveTo(p1.x, 0);
      ctx.lineTo(p1.x, ctx.canvas.height);
      ctx.stroke();
      if (drawing.selected) renderAnchorHandle(ctx, p1.x, p1.y);
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 8) return { hit: true, drawing: d, anchorIndex: 0 };
      if (Math.abs(sx - p1.x) <= 6 || Math.abs(sy - p1.y) <= 6) return { hit: true, drawing: d, anchorIndex: null };
      return { hit: false, drawing: null, anchorIndex: null };
    },
  });

  // 2. CHANNELS & PITCHFORKS
  DrawingToolRegistry.register({
    type: 'regression_trend',
    name: 'Regression Trend',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2 || candles.length < 2) return;
      const i1 = findBarIndex(candles, drawing.points[0].time);
      const i2 = findBarIndex(candles, drawing.points[1].time);
      const lo = Math.min(i1, i2);
      const hi = Math.max(i1, i2);
      const count = hi - lo + 1;
      if (count < 2) return;

      let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
      for (let k = 0; k < count; k++) {
        const y = candles[lo + k].close;
        sumX += k;
        sumY += y;
        sumXY += k * y;
        sumXX += k * k;
      }
      const slope = (count * sumXY - sumX * sumY) / Math.max(1e-6, count * sumXX - sumX * sumX);
      const intercept = (sumY - slope * sumX) / count;
      let varSum = 0;
      for (let k = 0; k < count; k++) {
        const err = candles[lo + k].close - (intercept + slope * k);
        varSum += err * err;
      }
      const sd = Math.sqrt(varSum / count) * 2;

      const x1 = transformer.indexToScreenX(lo, candles.length);
      const x2 = transformer.indexToScreenX(hi, candles.length);
      const y1Mid = transformer.priceToScreenY(intercept);
      const y2Mid = transformer.priceToScreenY(intercept + slope * (count - 1));
      const y1Up = transformer.priceToScreenY(intercept + sd);
      const y2Up = transformer.priceToScreenY(intercept + slope * (count - 1) + sd);
      const y1Dn = transformer.priceToScreenY(intercept - sd);
      const y2Dn = transformer.priceToScreenY(intercept + slope * (count - 1) - sd);

      ctx.save();
      ctx.fillStyle = drawing.style.fillColor || 'rgba(41, 98, 255, 0.12)';
      ctx.beginPath();
      ctx.moveTo(x1, y1Up); ctx.lineTo(x2, y2Up); ctx.lineTo(x2, y2Dn); ctx.lineTo(x1, y1Dn);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(x1, y1Up); ctx.lineTo(x2, y2Up);
      ctx.moveTo(x1, y1Dn); ctx.lineTo(x2, y2Dn);
      ctx.stroke();

      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y1Mid); ctx.lineTo(x2, y2Mid);
      ctx.stroke();
      if (drawing.selected) {
        renderAnchorHandle(ctx, x1, y1Mid);
        renderAnchorHandle(ctx, x2, y2Mid);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  for (const [type, name] of [
    ['flat_channel', 'Flat Top/Bottom'],
    ['disjoint_channel', 'Disjoint Channel'],
    ['fib_channel', 'Fib Channel'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 3,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 3) return;
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        const p3 = logicalToScreen(drawing.points[2], transformer, candles);
        const dy = p3.y - p1.y;
        const p4 = { x: p2.x, y: type === 'flat_channel' ? p3.y : p2.y + dy };
        const p3Actual = type === 'flat_channel' ? { x: p1.x, y: p3.y } : p3;

        ctx.save();
        ctx.fillStyle = drawing.style.fillColor || 'rgba(41, 98, 255, 0.10)';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p4.x, p4.y); ctx.lineTo(p3Actual.x, p3Actual.y);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = drawing.style.strokeWidth;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
        ctx.moveTo(p3Actual.x, p3Actual.y); ctx.lineTo(p4.x, p4.y);
        ctx.stroke();

        if (type === 'fib_channel') {
          ctx.setLineDash([3, 3]);
          for (const lvl of [0.382, 0.5, 0.618]) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y + dy * lvl);
            ctx.lineTo(p2.x, p2.y + dy * lvl);
            ctx.stroke();
          }
        }
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
          renderAnchorHandle(ctx, p3.x, p3.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 3 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, d.points.map(p => logicalToScreen(p, tf, c))),
    });
  }

  for (const [type, name] of [
    ['schiff_pitchfork', 'Schiff Pitchfork'],
    ['modified_schiff_pitchfork', 'Modified Schiff Pitchfork'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 3,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 3) return;
        const p0 = logicalToScreen(drawing.points[0], transformer, candles);
        const p1 = logicalToScreen(drawing.points[1], transformer, candles);
        const p2 = logicalToScreen(drawing.points[2], transformer, candles);
        const anchor = type === 'schiff_pitchfork'
          ? { x: p0.x, y: (p0.y + p1.y) / 2 }
          : { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
        const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const dx = mid.x - anchor.x;
        const dy = mid.y - anchor.y;

        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = drawing.style.strokeWidth;
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y); ctx.lineTo(mid.x + dx * 2, mid.y + dy * 2);
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p1.x + dx * 2, p1.y + dy * 2);
        ctx.moveTo(p2.x, p2.y); ctx.lineTo(p2.x + dx * 2, p2.y + dy * 2);
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        if (drawing.selected) {
          renderAnchorHandle(ctx, p0.x, p0.y);
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 3 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, d.points.map(p => logicalToScreen(p, tf, c))),
    });
  }

  // 3. FIBONACCI & GANN TOOLS
  for (const [type, name] of [
    ['fib_time_zone', 'Fib Time Zone'],
    ['fib_trend_time', 'Trend-Based Fib Time'],
    ['cyclic_lines', 'Cyclic Lines'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 2,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        const step = Math.max(8, Math.abs(p2.x - p1.x));
        const dir = p2.x >= p1.x ? 1 : -1;
        const multipliers = type === 'cyclic_lines' ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 3, 5, 8, 13, 21];

        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = 1;
        ctx.font = '10px "Chivo Mono", monospace';
        ctx.fillStyle = drawing.style.strokeColor;

        for (const m of multipliers) {
          const x = p1.x + dir * step * m;
          if (x < 0 || x > ctx.canvas.width) continue;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, ctx.canvas.height);
          ctx.stroke();
          ctx.fillText(String(m), x + 3, 14);
        }
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
    });
  }

  for (const [type, name] of [
    ['fib_fan', 'Fib Speed Resistance Fan'],
    ['pitchfan', 'Pitchfan'],
    ['gann_fan', 'Gann Fan'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 2,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const ratios = type === 'gann_fan' ? [0.25, 0.5, 1, 2, 4] : [0.236, 0.382, 0.5, 0.618, 0.786, 1];

        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = 1.2;
        for (const r of ratios) {
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p1.x + dx * 3, p1.y + dy * r * 3);
          ctx.stroke();
        }
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
    });
  }

  for (const [type, name] of [
    ['fib_circles', 'Fib Circles'],
    ['fib_spiral', 'Fib Spiral'],
    ['fib_arcs', 'Fib Speed Resistance Arcs'],
    ['time_cycles', 'Time Cycles'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 2,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        const rBase = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const ratios = type === 'time_cycles' ? [0.5, 1, 1.5, 2] : [0.382, 0.618, 1, 1.618];

        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = 1.2;
        for (const r of ratios) {
          ctx.beginPath();
          if (type === 'fib_arcs') {
            ctx.arc(p1.x, p1.y, rBase * r, 0, Math.PI);
          } else {
            ctx.arc(p1.x, p1.y, rBase * r, 0, Math.PI * 2);
          }
          ctx.stroke();
        }
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
    });
  }

  for (const [type, name] of [
    ['fib_wedge', 'Fib Wedge'],
    ['gann_box', 'Gann Box'],
    ['gann_square_fixed', 'Gann Square Fixed'],
    ['gann_square', 'Gann Square'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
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
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.fillStyle = drawing.style.fillColor || 'rgba(209, 164, 80, 0.08)';
        ctx.lineWidth = 1.2;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        for (const f of [0.25, 0.5, 0.75]) {
          ctx.beginPath();
          ctx.moveTo(x + w * f, y); ctx.lineTo(x + w * f, y + h);
          ctx.moveTo(x, y + h * f); ctx.lineTo(x + w, y + h * f);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x + w, y + h);
        ctx.moveTo(x, y + h); ctx.lineTo(x + w, y);
        ctx.stroke();
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
    });
  }

  // 4. PATTERNS & ELLIOTT WAVES
  const waveSpecs: { type: string; name: string; labels: string[]; closed?: boolean }[] = [
    { type: 'xabcd_pattern', name: 'XABCD Pattern', labels: ['X', 'A', 'B', 'C', 'D'] },
    { type: 'cypher_pattern', name: 'Cypher Pattern', labels: ['X', 'A', 'B', 'C', 'D'] },
    { type: 'head_and_shoulders', name: 'Head and Shoulders', labels: ['LS', 'N1', 'H', 'N2', 'RS'] },
    { type: 'abcd_pattern', name: 'ABCD Pattern', labels: ['A', 'B', 'C', 'D'] },
    { type: 'triangle_pattern', name: 'Triangle Pattern', labels: ['A', 'B', 'C'], closed: true },
    { type: 'three_drives', name: 'Three Drives', labels: ['0', '1', 'A', '2', 'B', '3'] },
    { type: 'elliott_impulse', name: 'Elliott Impulse Wave', labels: ['0', '1', '2', '3', '4', '5'] },
    { type: 'elliott_correction', name: 'Elliott Correction Wave', labels: ['0', 'A', 'B', 'C'] },
    { type: 'elliott_triangle', name: 'Elliott Triangle Wave', labels: ['0', 'A', 'B', 'C', 'D', 'E'] },
    { type: 'elliott_double_combo', name: 'Elliott Double Combo', labels: ['0', 'W', 'X', 'Y'] },
    { type: 'elliott_triple_combo', name: 'Elliott Triple Combo', labels: ['0', 'W', 'X', 'Y', 'X2', 'Z'] },
  ];

  for (const spec of waveSpecs) {
    DrawingToolRegistry.register({
      type: spec.type,
      name: spec.name,
      requiredPoints: spec.labels.length,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const pts = drawing.points.map(p => logicalToScreen(p, transformer, candles));
        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = drawing.style.strokeWidth;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        if (spec.closed && pts.length === spec.labels.length) ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = drawing.style.strokeColor;
        ctx.font = '700 11px "Chivo Mono", monospace';
        pts.forEach((pt, idx) => {
          ctx.fillText(spec.labels[idx] || String(idx), pt.x - 4, pt.y - 10);
          if (drawing.selected) renderAnchorHandle(ctx, pt.x, pt.y);
        });
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) => hitTestAnchorsAndSegments(sx, sy, d, d.points.map(p => logicalToScreen(p, tf, c)), spec.closed),
    });
  }

  DrawingToolRegistry.register({
    type: 'sine_line',
    name: 'Sine Line',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const w = Math.max(10, p2.x - p1.x);
      const amp = (p2.y - p1.y) / 2;
      const midY = (p1.y + p2.y) / 2;

      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const x = p1.x + w * t;
        const y = midY + Math.sin(t * Math.PI * 2) * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  // 5. FORECASTING, VOLUME-BASED & MEASURERS
  DrawingToolRegistry.register({
    type: 'anchored_vwap',
    name: 'Anchored VWAP',
    requiredPoints: 1,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 1 || candles.length === 0) return;
      const startIdx = findBarIndex(candles, drawing.points[0].time);
      let cumPV = 0;
      let cumV = 0;

      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor || '#9c27b0';
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      for (let i = startIdx; i < candles.length; i++) {
        const tp = (candles[i].high + candles[i].low + candles[i].close) / 3;
        cumPV += tp * candles[i].volume;
        cumV += candles[i].volume;
        const vwap = cumV > 0 ? cumPV / cumV : tp;
        const x = transformer.indexToScreenX(i, candles.length);
        const y = transformer.priceToScreenY(vwap);
        if (i === startIdx) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const anchor = logicalToScreen(drawing.points[0], transformer, candles);
      if (drawing.selected) renderAnchorHandle(ctx, anchor.x, anchor.y);
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 10) return { hit: true, drawing: d, anchorIndex: 0 };
      return { hit: false, drawing: null, anchorIndex: null };
    },
  });

  for (const [type, name] of [
    ['fixed_volume_profile', 'Fixed Range Volume Profile'],
    ['anchored_volume_profile', 'Anchored Volume Profile'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 2,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2 || candles.length === 0) return;
        const i1 = findBarIndex(candles, drawing.points[0].time);
        const i2 = findBarIndex(candles, drawing.points[1].time);
        const lo = Math.min(i1, i2);
        const hi = Math.max(i1, i2);
        let minP = Infinity, maxP = -Infinity;
        for (let i = lo; i <= hi; i++) {
          minP = Math.min(minP, candles[i].low);
          maxP = Math.max(maxP, candles[i].high);
        }
        if (maxP <= minP) return;

        const bins = 18;
        const volBins = new Array(bins).fill(0);
        for (let i = lo; i <= hi; i++) {
          const idx = Math.min(bins - 1, Math.max(0, Math.floor(((candles[i].close - minP) / (maxP - minP)) * bins)));
          volBins[idx] += candles[i].volume;
        }
        const maxVol = Math.max(1, ...volBins);
        const xStart = transformer.indexToScreenX(lo, candles.length);
        const xEnd = transformer.indexToScreenX(hi, candles.length);
        const profileW = Math.max(40, Math.abs(xEnd - xStart) * 0.45);
        const yTop = transformer.priceToScreenY(maxP);
        const yBot = transformer.priceToScreenY(minP);
        const binH = Math.abs(yBot - yTop) / bins;

        ctx.save();
        ctx.fillStyle = 'rgba(209, 164, 80, 0.35)';
        for (let b = 0; b < bins; b++) {
          const w = (volBins[b] / maxVol) * profileW;
          const y = Math.min(yTop, yBot) + (bins - 1 - b) * binH;
          ctx.fillRect(Math.min(xStart, xEnd), y, w, Math.max(1, binH - 1));
        }
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
    });
  }

  DrawingToolRegistry.register({
    type: 'date_price_range',
    name: 'Date and Price Range',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const dp = drawing.points[1].price - drawing.points[0].price;
      const pct = drawing.points[0].price ? (dp / drawing.points[0].price) * 100 : 0;
      const bars = Math.abs(findBarIndex(candles, drawing.points[1].time) - findBarIndex(candles, drawing.points[0].time));
      const color = dp >= 0 ? '#34A878' : '#D95B5B';

      ctx.save();
      ctx.fillStyle = dp >= 0 ? 'rgba(52, 168, 120, 0.14)' : 'rgba(217, 91, 91, 0.14)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
      ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
      drawBadge(ctx, Math.min(p1.x, p2.x) + 6, Math.min(p1.y, p2.y) - 22, `${dp >= 0 ? '+' : ''}${dp.toFixed(2)} (${pct.toFixed(2)}%) · ${bars} bars`, color);
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  for (const [type, name] of [
    ['position_forecast', 'Position Forecast'],
    ['bars_pattern', 'Bars Pattern'],
    ['ghost_feed', 'Ghost Feed'],
    ['sector', 'Sector'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 2,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
        drawBadge(ctx, Math.min(p1.x, p2.x) + 4, Math.min(p1.y, p2.y) + 4, name, drawing.style.strokeColor);
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) =>
        d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
    });
  }

  // 6. BRUSHES, ARROWS & SHAPES
  for (const [type, name, alpha, widthMul] of [
    ['brush', 'Brush', 1, 1],
    ['highlighter', 'Highlighter', 0.35, 5],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 2, // Handled as continuous freehand stroke in ChartContainerComponent
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const pts = drawing.points.map(p => logicalToScreen(p, transformer, candles));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.lineWidth = drawing.style.strokeWidth * widthMul;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
        if (drawing.selected) {
          renderAnchorHandle(ctx, pts[0].x, pts[0].y);
          renderAnchorHandle(ctx, pts[pts.length - 1].x, pts[pts.length - 1].y);
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) => hitTestAnchorsAndSegments(sx, sy, d, d.points.map(p => logicalToScreen(p, tf, c))),
    });
  }

  for (const [type, name, symbol, color] of [
    ['arrow_up', 'Arrow Mark Up', '▲', '#34A878'],
    ['arrow_down', 'Arrow Mark Down', '▼', '#D95B5B'],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 1,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 1) return;
        const p = logicalToScreen(drawing.points[0], transformer, candles);
        ctx.save();
        ctx.fillStyle = color;
        ctx.font = '700 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(symbol, p.x, p.y);
        if (drawing.selected) renderAnchorHandle(ctx, p.x, p.y);
        ctx.restore();
      },
      hitTest(sx, sy, d, tf, c) {
        if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
        const p = logicalToScreen(d.points[0], tf, c);
        return Math.hypot(sx - p.x, sy - p.y) <= 12 ? { hit: true, drawing: d, anchorIndex: 0 } : { hit: false, drawing: null, anchorIndex: null };
      },
    });
  }

  DrawingToolRegistry.register({
    type: 'arrow_marker',
    name: 'Arrow Marker',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.fillStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth + 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      drawArrowHead(ctx, p1.x, p1.y, p2.x, p2.y, 12);
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  DrawingToolRegistry.register({
    type: 'ellipse',
    name: 'Ellipse',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2;
      const rx = Math.max(4, Math.abs(p2.x - p1.x) / 2);
      const ry = Math.max(4, Math.abs(p2.y - p1.y) / 2);
      ctx.save();
      ctx.fillStyle = drawing.style.fillColor || 'rgba(41, 98, 255, 0.12)';
      ctx.strokeStyle = drawing.style.strokeColor;
      ctx.lineWidth = drawing.style.strokeWidth;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest: (sx, sy, d, tf, c) =>
      d.points.length < 2 ? { hit: false, drawing: null, anchorIndex: null } : hitTestAnchorsAndSegments(sx, sy, d, [logicalToScreen(d.points[0], tf, c), logicalToScreen(d.points[1], tf, c)]),
  });

  for (const [type, name, ptsCount] of [
    ['triangle', 'Triangle', 3],
    ['rotated_rectangle', 'Rotated Rectangle', 3],
    ['arc', 'Arc', 3],
    ['curve', 'Curve', 3],
    ['double_curve', 'Double Curve', 4],
    ['path', 'Path', 4],
    ['polyline', 'Polyline', 4],
  ] as const) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: ptsCount,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const pts = drawing.points.map(p => logicalToScreen(p, transformer, candles));
        ctx.save();
        ctx.strokeStyle = drawing.style.strokeColor;
        ctx.fillStyle = drawing.style.fillColor || 'rgba(41, 98, 255, 0.12)';
        ctx.lineWidth = drawing.style.strokeWidth;

        ctx.beginPath();
        if (type === 'curve' && pts.length >= 3) {
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.quadraticCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y);
        } else if (type === 'double_curve' && pts.length >= 4) {
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.bezierCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y, pts[3].x, pts[3].y);
        } else {
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          if (type === 'triangle' || type === 'rotated_rectangle') {
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.stroke();

        if (type === 'path' && pts.length >= 2) {
          ctx.fillStyle = drawing.style.strokeColor;
          drawArrowHead(ctx, pts[pts.length - 2].x, pts[pts.length - 2].y, pts[pts.length - 1].x, pts[pts.length - 1].y);
        }
        if (drawing.selected) {
          pts.forEach(pt => renderAnchorHandle(ctx, pt.x, pt.y));
        }
        ctx.restore();
      },
      hitTest: (sx, sy, d, tf, c) => hitTestAnchorsAndSegments(sx, sy, d, d.points.map(p => logicalToScreen(p, tf, c)), type === 'triangle'),
    });
  }

  // 7. TEXT, NOTES, CONTENT & STAMPS
  const annotationTools: [string, string, string][] = [
    ['note', 'Note', 'Note'],
    ['price_note', 'Price Note', 'Price'],
    ['pin', 'Pin', 'Pin'],
    ['table', 'Table', 'Table'],
    ['callout', 'Callout', 'Callout'],
    ['comment', 'Comment', 'Comment'],
    ['price_label', 'Price Label', 'Label'],
    ['signpost', 'Signpost', 'Sign'],
    ['flag_mark', 'Flag Mark', '⚑ Flag'],
    ['image_marker', 'Image', 'Image'],
    ['post_marker', 'Post', 'Post'],
    ['idea_marker', 'Idea', 'Idea'],
    ['sticker', 'Sticker / Icon', '★'],
  ];

  for (const [type, name, defaultLabel] of annotationTools) {
    DrawingToolRegistry.register({
      type,
      name,
      requiredPoints: 1,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 1) return;
        const p = logicalToScreen(drawing.points[0], transformer, candles);
        const label = type === 'sticker'
          ? (drawing.extraProps?.['glyph'] || '★')
          : type === 'price_note' || type === 'price_label'
            ? `${drawing.points[0].price.toFixed(2)}`
            : (drawing.style.text || drawing.extraProps?.['text'] || defaultLabel);

        ctx.save();
        if (type === 'sticker') {
          ctx.font = '26px "Segoe UI Symbol", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
          ctx.fillStyle = drawing.style.strokeColor || '#D1A450';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, p.x, p.y);
          if (drawing.selected) renderAnchorHandle(ctx, p.x, p.y + 18);
        } else {
          drawBadge(ctx, p.x, p.y - 9, label, drawing.style.strokeColor || '#D1A450', '#FFFFFF');
          if (drawing.selected) renderAnchorHandle(ctx, p.x, p.y);
        }
        ctx.restore();
      },
      hitTest(sx, sy, d, tf, c) {
        if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
        const p = logicalToScreen(d.points[0], tf, c);
        return Math.abs(sx - p.x) <= 44 && Math.abs(sy - p.y) <= 16
          ? { hit: true, drawing: d, anchorIndex: 0 }
          : { hit: false, drawing: null, anchorIndex: null };
      },
    });
  }

  // Extended Line (infinite in both directions)
  DrawingToolRegistry.register({
    type: 'extended_line',
    name: 'Extended Line',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const span = Math.max(ctx.canvas.width, ctx.canvas.height) * 2;
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor || '#D1A450';
      ctx.lineWidth = drawing.style.strokeWidth || 1.5;
      ctx.beginPath();
      ctx.moveTo(p1.x - ux * span, p1.y - uy * span);
      ctx.lineTo(p1.x + ux * span, p1.y + uy * span);
      ctx.stroke();
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      const p2 = logicalToScreen(d.points[1], tf, c);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 8) return { hit: true, drawing: d, anchorIndex: 0 };
      if (Math.hypot(sx - p2.x, sy - p2.y) <= 8) return { hit: true, drawing: d, anchorIndex: 1 };
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      return GeometryMath.distanceToSegment(sx, sy, p1.x - ux * 2000, p1.y - uy * 2000, p1.x + ux * 2000, p1.y + uy * 2000) <= 7
        ? { hit: true, drawing: d, anchorIndex: null }
        : { hit: false, drawing: null, anchorIndex: null };
    },
  });

  // Vertical Line
  DrawingToolRegistry.register({
    type: 'vertical',
    name: 'Vertical Line',
    requiredPoints: 1,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 1) return;
      const p = logicalToScreen(drawing.points[0], transformer, candles);
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor || '#D1A450';
      ctx.lineWidth = drawing.style.strokeWidth || 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, ctx.canvas.height);
      ctx.stroke();
      if (drawing.selected) renderAnchorHandle(ctx, p.x, p.y);
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
      const p = logicalToScreen(d.points[0], tf, c);
      return Math.abs(sx - p.x) <= 7
        ? { hit: true, drawing: d, anchorIndex: 0 }
        : { hit: false, drawing: null, anchorIndex: null };
    },
  });

  // Parallel Channel (3 points)
  DrawingToolRegistry.register({
    type: 'parallel_channel',
    name: 'Parallel Channel',
    requiredPoints: 3,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const p3 = drawing.points[2]
        ? logicalToScreen(drawing.points[2], transformer, candles)
        : { x: p2.x, y: p2.y + 40 };
      const offsetX = p3.x - p2.x;
      const offsetY = p3.y - p2.y;
      const p4 = { x: p1.x + offsetX, y: p1.y + offsetY };

      ctx.save();
      ctx.fillStyle = drawing.style.fillColor || 'rgba(209, 164, 80, 0.12)';
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = drawing.style.strokeColor || '#D1A450';
      ctx.lineWidth = drawing.style.strokeWidth || 1.5;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.moveTo(p4.x, p4.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.stroke();

      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo((p1.x + p4.x) / 2, (p1.y + p4.y) / 2);
      ctx.lineTo((p2.x + p3.x) / 2, (p2.y + p3.y) / 2);
      ctx.stroke();

      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
        if (drawing.points[2]) renderAnchorHandle(ctx, p3.x, p3.y);
      }
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
      const pts = d.points.map(pt => logicalToScreen(pt, tf, c));
      return hitTestAnchorsAndSegments(sx, sy, d, pts, false);
    },
  });

  // Short Position (Risk/Reward)
  DrawingToolRegistry.register({
    type: 'short_position',
    name: 'Short Position',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const left = Math.min(p1.x, p2.x);
      const width = Math.max(80, Math.abs(p2.x - p1.x));
      const targetBottom = Math.max(p1.y + 12, p2.y);
      const riskHeight = Math.max(18, (targetBottom - p1.y) * 0.5);
      const stopTop = p1.y - riskHeight;

      ctx.save();
      // Target profit zone (below entry)
      ctx.fillStyle = 'rgba(52, 168, 120, 0.22)';
      ctx.fillRect(left, p1.y, width, targetBottom - p1.y);
      // Stop loss zone (above entry)
      ctx.fillStyle = 'rgba(217, 91, 91, 0.22)';
      ctx.fillRect(left, stopTop, width, riskHeight);

      ctx.strokeStyle = '#D95B5B';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left, p1.y);
      ctx.lineTo(left + width, p1.y);
      ctx.stroke();

      const rr = ((targetBottom - p1.y) / riskHeight).toFixed(2);
      drawBadge(ctx, left + 6, p1.y - 9, `SHORT R:R ${rr}`, '#D95B5B', '#FFFFFF');
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      const p2 = logicalToScreen(d.points[1], tf, c);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 8) return { hit: true, drawing: d, anchorIndex: 0 };
      if (Math.hypot(sx - p2.x, sy - p2.y) <= 8) return { hit: true, drawing: d, anchorIndex: 1 };
      const left = Math.min(p1.x, p2.x);
      const width = Math.max(80, Math.abs(p2.x - p1.x));
      const targetBottom = Math.max(p1.y + 12, p2.y);
      const stopTop = p1.y - Math.max(18, (targetBottom - p1.y) * 0.5);
      return sx >= left && sx <= left + width && sy >= stopTop && sy <= targetBottom
        ? { hit: true, drawing: d, anchorIndex: null }
        : { hit: false, drawing: null, anchorIndex: null };
    },
  });

  // Price Range & Date Range
  for (const rangeType of ['price_range', 'date_range'] as const) {
    DrawingToolRegistry.register({
      type: rangeType,
      name: rangeType === 'price_range' ? 'Price Range' : 'Date Range',
      requiredPoints: 2,
      render(ctx, drawing, transformer, candles) {
        if (drawing.points.length < 2) return;
        const p1 = logicalToScreen(drawing.points[0], transformer, candles);
        const p2 = logicalToScreen(drawing.points[1], transformer, candles);
        const x = Math.min(p1.x, p2.x);
        const y = Math.min(p1.y, p2.y);
        const w = Math.max(4, Math.abs(p2.x - p1.x));
        const h = Math.max(4, Math.abs(p2.y - p1.y));
        const color = rangeType === 'price_range' ? '#34A878' : '#2962FF';

        ctx.save();
        ctx.fillStyle = rangeType === 'price_range' ? 'rgba(52, 168, 120, 0.14)' : 'rgba(41, 98, 255, 0.14)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x, y, w, h);

        let label = '';
        if (rangeType === 'price_range') {
          const dPrice = drawing.points[1].price - drawing.points[0].price;
          const pct = drawing.points[0].price ? (dPrice / drawing.points[0].price) * 100 : 0;
          label = `${dPrice >= 0 ? '+' : ''}${dPrice.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
        } else {
          const bars = Math.abs(
            transformer.screenXToIndex(p2.x, candles.length) -
            transformer.screenXToIndex(p1.x, candles.length)
          );
          label = `${bars} bars`;
        }
        drawBadge(ctx, x + w / 2 - 42, y + h / 2 - 9, label, color, '#FFFFFF');
        if (drawing.selected) {
          renderAnchorHandle(ctx, p1.x, p1.y);
          renderAnchorHandle(ctx, p2.x, p2.y);
        }
        ctx.restore();
      },
      hitTest(sx, sy, d, tf, c) {
        if (d.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
        const p1 = logicalToScreen(d.points[0], tf, c);
        const p2 = logicalToScreen(d.points[1], tf, c);
        if (Math.hypot(sx - p1.x, sy - p1.y) <= 8) return { hit: true, drawing: d, anchorIndex: 0 };
        if (Math.hypot(sx - p2.x, sy - p2.y) <= 8) return { hit: true, drawing: d, anchorIndex: 1 };
        const x = Math.min(p1.x, p2.x);
        const y = Math.min(p1.y, p2.y);
        const w = Math.abs(p2.x - p1.x);
        const h = Math.abs(p2.y - p1.y);
        return GeometryMath.pointInRect(sx, sy, x, y, w, h)
          ? { hit: true, drawing: d, anchorIndex: null }
          : { hit: false, drawing: null, anchorIndex: null };
      },
    });
  }

  // Arrow (2-point vector with arrowhead)
  DrawingToolRegistry.register({
    type: 'arrow',
    name: 'Arrow',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const headLen = 11;
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor || '#D1A450';
      ctx.fillStyle = drawing.style.strokeColor || '#D1A450';
      ctx.lineWidth = drawing.style.strokeWidth || 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p2.x, p2.y);
      ctx.lineTo(p2.x - headLen * Math.cos(angle - Math.PI / 6), p2.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(p2.x - headLen * Math.cos(angle + Math.PI / 6), p2.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();

      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      const p2 = logicalToScreen(d.points[1], tf, c);
      return hitTestAnchorsAndSegments(sx, sy, d, [p1, p2], false);
    },
  });

  // Circle (center + radius point)
  DrawingToolRegistry.register({
    type: 'circle',
    name: 'Circle',
    requiredPoints: 2,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 2) return;
      const p1 = logicalToScreen(drawing.points[0], transformer, candles);
      const p2 = logicalToScreen(drawing.points[1], transformer, candles);
      const r = Math.max(4, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      ctx.save();
      ctx.strokeStyle = drawing.style.strokeColor || '#D1A450';
      ctx.fillStyle = drawing.style.fillColor || 'rgba(209, 164, 80, 0.14)';
      ctx.lineWidth = drawing.style.strokeWidth || 1.5;
      ctx.beginPath();
      ctx.arc(p1.x, p1.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (drawing.selected) {
        renderAnchorHandle(ctx, p1.x, p1.y);
        renderAnchorHandle(ctx, p2.x, p2.y);
      }
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 2) return { hit: false, drawing: null, anchorIndex: null };
      const p1 = logicalToScreen(d.points[0], tf, c);
      const p2 = logicalToScreen(d.points[1], tf, c);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 8) return { hit: true, drawing: d, anchorIndex: 0 };
      if (Math.hypot(sx - p2.x, sy - p2.y) <= 8) return { hit: true, drawing: d, anchorIndex: 1 };
      const r = Math.max(4, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      return Math.abs(Math.hypot(sx - p1.x, sy - p1.y) - r) <= 8
        ? { hit: true, drawing: d, anchorIndex: null }
        : { hit: false, drawing: null, anchorIndex: null };
    },
  });

  // Text annotation (1 point)
  DrawingToolRegistry.register({
    type: 'text',
    name: 'Text',
    requiredPoints: 1,
    render(ctx, drawing, transformer, candles) {
      if (drawing.points.length < 1) return;
      const p = logicalToScreen(drawing.points[0], transformer, candles);
      const label = drawing.style.text || drawing.extraProps?.['text'] || 'Text';
      ctx.save();
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = drawing.style.strokeColor || '#D1A450';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, p.x, p.y);
      if (drawing.selected) renderAnchorHandle(ctx, p.x, p.y);
      ctx.restore();
    },
    hitTest(sx, sy, d, tf, c) {
      if (d.points.length < 1) return { hit: false, drawing: null, anchorIndex: null };
      const p = logicalToScreen(d.points[0], tf, c);
      return Math.abs(sx - p.x) <= 44 && Math.abs(sy - p.y) <= 16
        ? { hit: true, drawing: d, anchorIndex: 0 }
        : { hit: false, drawing: null, anchorIndex: null };
    },
  });
}
