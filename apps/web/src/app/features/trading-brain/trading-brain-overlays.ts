import { CoordinateTransformer } from '../chart/engine/coordinate-transformer';
import {
  DetectedChartPattern,
  SrZone,
  TradePlan,
  TradingBrainAnalysis,
} from './trading-brain.models';

export interface TradingBrainOverlayState {
  analysis: TradingBrainAnalysis | null;
  addedPatterns: DetectedChartPattern[];
  showSrZones: boolean;
  showMainSr: boolean;
  showSubSr: boolean;
  showIctOverlays: boolean;
  activeTradePlan: TradePlan | null;
  showTradePlanOnChart: boolean;
  isDark: boolean;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg: string,
  border?: string,
  align: 'left' | 'right' | 'center' = 'left'
): void {
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 5;
  const w = Math.ceil(metrics.width) + padX * 2;
  const h = 16;
  let drawX = x;
  if (align === 'right') drawX = x - w;
  else if (align === 'center') drawX = x - w / 2;
  const drawY = Math.round(y - h / 2);

  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(Math.round(drawX), drawY, w, h, 3);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, Math.round(drawX + padX), drawY + h / 2 + 0.5);
}

/**
 * Renders Trading Brain Vault overlays directly on the AscentView chart canvas:
 * 1) 1-Day / 2-Day Windowed Main & Sub-Main Support & Resistance Areas
 * 2) Optional ICT Order Blocks / FVGs / OTE (62-79%)
 * 3) User-selected Chart Patterns ("Add to chart") with geometry, neckline, labels & target projections
 * 4) Trade Plan lines (Entry, Initial SL, Trailing SL, TP1, TP2)
 */
export function renderTradingBrainOverlays(
  ctx: CanvasRenderingContext2D,
  transformer: CoordinateTransformer,
  width: number,
  height: number,
  totalBars: number,
  state: TradingBrainOverlayState
): void {
  if (totalBars <= 0) return;

  ctx.save();

  // ── 1. Windowed 1D / 2D Main & Sub-Main Support / Resistance Areas ──────────
  if (state.showSrZones && state.analysis?.srAnalysis) {
    const sr = state.analysis.srAnalysis;
    const xStartRaw = transformer.indexToScreenX(sr.windowStartIndex, totalBars);
    const xStart = Math.max(0, Math.min(width - 40, xStartRaw));
    const xEnd = width;

    // Subtle vertical divider marking the start of the 1D / 2D S/R window
    if (xStartRaw > 2 && xStartRaw < width - 10) {
      ctx.strokeStyle = state.isDark ? 'rgba(217, 181, 108, 0.35)' : 'rgba(154, 110, 28, 0.38)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(Math.round(xStartRaw) + 0.5, 0);
      ctx.lineTo(Math.round(xStartRaw) + 0.5, height);
      ctx.stroke();
      ctx.setLineDash([]);
      drawPill(
        ctx,
        `${sr.windowDays}D S/R`,
        xStartRaw + 4,
        48,
        state.isDark ? 'rgba(25, 35, 50, 0.88)' : 'rgba(255, 250, 240, 0.92)',
        state.isDark ? '#D9B56C' : '#8A5F14',
        state.isDark ? 'rgba(217, 181, 108, 0.45)' : 'rgba(154, 110, 28, 0.4)'
      );
    }

    const renderZone = (z: SrZone) => {
      const yTop = transformer.priceToScreenY(z.top);
      const yBot = transformer.priceToScreenY(z.bottom);
      if (yBot < -4 || yTop > height + 4) return;
      const bandTop = Math.round(Math.min(yTop, yBot));
      const bandH = Math.max(4, Math.round(Math.abs(yBot - yTop)));
      const isMain = z.tier === 'MAIN';
      const isRes = z.kind === 'RESISTANCE';

      const fillColor = isRes
        ? (isMain
            ? (state.isDark ? 'rgba(241, 106, 121, 0.22)' : 'rgba(220, 48, 63, 0.16)')
            : (state.isDark ? 'rgba(241, 106, 121, 0.10)' : 'rgba(220, 48, 63, 0.08)'))
        : (isMain
            ? (state.isDark ? 'rgba(34, 201, 154, 0.22)' : 'rgba(0, 168, 120, 0.16)')
            : (state.isDark ? 'rgba(34, 201, 154, 0.10)' : 'rgba(0, 168, 120, 0.08)'));

      const borderColor = isRes
        ? (isMain ? '#E5303F' : 'rgba(229, 48, 63, 0.6)')
        : (isMain ? '#00A878' : 'rgba(0, 168, 120, 0.6)');

      // Band strictly inside 1D/2D window [xStart, xEnd]
      ctx.fillStyle = fillColor;
      ctx.fillRect(xStart, bandTop, Math.max(0, xEnd - xStart), bandH);

      ctx.strokeStyle = borderColor;
      ctx.lineWidth = isMain ? 1.4 : 1;
      ctx.setLineDash(isMain ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(xStart, bandTop + 0.5);
      ctx.lineTo(xEnd, bandTop + 0.5);
      ctx.moveTo(xStart, bandTop + bandH - 0.5);
      ctx.lineTo(xEnd, bandTop + bandH - 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

      const labelBg = isRes
        ? (isMain ? '#C82333' : (state.isDark ? 'rgba(56, 22, 28, 0.9)' : 'rgba(255, 240, 242, 0.95)'))
        : (isMain ? '#008962' : (state.isDark ? 'rgba(12, 48, 38, 0.9)' : 'rgba(235, 252, 245, 0.95)'));
      const labelFg = isMain ? '#FFFFFF' : (isRes ? '#C82333' : '#007A57');
      drawPill(
        ctx,
        `${z.label} (${z.touches}t)`,
        xStart + 6,
        bandTop + bandH / 2,
        labelBg,
        labelFg,
        isMain ? undefined : borderColor,
        'left'
      );
    };

    for (const z of sr.zones) {
      if (z.tier === 'MAIN' && !state.showMainSr) continue;
      if (z.tier === 'SUB_MAIN' && !state.showSubSr) continue;
      renderZone(z);
    }
  }

  // ── 2. Optional ICT Overlays (Order Blocks, FVGs, OTE 62-79%) ───────────────
  if (state.showIctOverlays && state.analysis) {
    for (const ob of state.analysis.orderBlocks) {
      const x1 = Math.max(0, transformer.indexToScreenX(ob.startIndex, totalBars));
      const y1 = transformer.priceToScreenY(ob.top);
      const y2 = transformer.priceToScreenY(ob.bottom);
      const isBull = ob.type === 'BULLISH_OB';
      ctx.fillStyle = isBull ? 'rgba(49, 121, 245, 0.14)' : 'rgba(247, 124, 128, 0.14)';
      ctx.fillRect(x1, Math.min(y1, y2), width - x1, Math.max(4, Math.abs(y2 - y1)));
      drawPill(ctx, isBull ? 'Bull OB' : 'Bear OB', x1 + 4, (y1 + y2) / 2, isBull ? 'rgba(49,121,245,0.85)' : 'rgba(215,65,75,0.85)', '#FFFFFF');
    }
    for (const fvg of state.analysis.fvgs) {
      const x1 = Math.max(0, transformer.indexToScreenX(fvg.startIndex, totalBars));
      const y1 = transformer.priceToScreenY(fvg.top);
      const y2 = transformer.priceToScreenY(fvg.bottom);
      const isBull = fvg.type === 'BULLISH_FVG';
      ctx.fillStyle = isBull ? 'rgba(0, 200, 120, 0.11)' : 'rgba(240, 80, 90, 0.11)';
      ctx.fillRect(x1, Math.min(y1, y2), width - x1, Math.max(3, Math.abs(y2 - y1)));
    }
    if (state.analysis.dealingRange) {
      const dr = state.analysis.dealingRange;
      const yOte = transformer.priceToScreenY(dr.ote705);
      if (yOte > 0 && yOte < height) {
        ctx.strokeStyle = 'rgba(217, 181, 108, 0.75)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(width * 0.55, yOte);
        ctx.lineTo(width, yOte);
        ctx.stroke();
        ctx.setLineDash([]);
        drawPill(ctx, `OTE 70.5%`, width * 0.55 + 4, yOte, '#9A6E1C', '#FFFFFF');
      }
    }
  }

  // ── 3. Added Chart Patterns ("Add to chart") ────────────────────────────────
  for (const pat of state.addedPatterns) {
    const primary = pat.bias === 'BULLISH' ? '#00A878' : pat.bias === 'BEARISH' ? '#E5303F' : '#D99B26';
    const fillRgba =
      pat.bias === 'BULLISH'
        ? (state.isDark ? 'rgba(34, 201, 154, 0.12)' : 'rgba(0, 168, 120, 0.10)')
        : pat.bias === 'BEARISH'
          ? (state.isDark ? 'rgba(241, 106, 121, 0.12)' : 'rgba(229, 48, 63, 0.10)')
          : 'rgba(217, 155, 38, 0.10)';

    // Shaded channel/triangle/flag polygon
    if (pat.shadedPolygon && pat.shadedPolygon.length >= 3) {
      ctx.beginPath();
      pat.shadedPolygon.forEach((pt, idx) => {
        const px = transformer.indexToScreenX(pt.index, totalBars);
        const py = transformer.priceToScreenY(pt.price);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = fillRgba;
      ctx.fill();
    }

    // Pattern boundary, neckline, pole lines
    for (const line of pat.lines) {
      const x1 = transformer.indexToScreenX(line.startIndex, totalBars);
      const y1 = transformer.priceToScreenY(line.startPrice);
      const x2 = transformer.indexToScreenX(line.endIndex, totalBars);
      const y2 = transformer.priceToScreenY(line.endPrice);

      ctx.strokeStyle = line.color || (line.role === 'neckline' ? '#D99B26' : line.role === 'pole' ? '#3B82F6' : primary);
      ctx.lineWidth = line.role === 'neckline' || line.role === 'pole' ? 2.2 : 1.9;
      ctx.setLineDash(line.style === 'dashed' ? [6, 4] : line.style === 'dotted' ? [2, 3] : []);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);

      if (line.label) {
        drawPill(
          ctx,
          line.label,
          Math.min(width - 60, x2),
          y2 - 10,
          state.isDark ? 'rgba(18, 26, 38, 0.9)' : 'rgba(255, 253, 247, 0.94)',
          line.role === 'neckline' ? '#B87D14' : primary,
          line.role === 'neckline' ? '#D99B26' : primary,
          'center'
        );
      }
    }

    // Key points (LS, HEAD, RS, T1, T2, B1, B2, NL, POLE, FLAG)
    for (const kp of pat.keyPoints) {
      const px = transformer.indexToScreenX(kp.index, totalBars);
      const py = transformer.priceToScreenY(kp.price);
      if (px < -10 || px > width + 10) continue;
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.arc(px, py, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = state.isDark ? '#0E141E' : '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      drawPill(ctx, kp.label, px, py - 15, primary, '#FFFFFF', undefined, 'center');
    }

    // Pattern badge anchored clearly above the pattern's top structure line
    const badgeX = Math.max(84, Math.min(width - 140, transformer.indexToScreenX(Math.round((pat.startIndex + pat.endIndex) / 2), totalBars)));
    const allYs = [
      ...pat.lines.flatMap((l) => [transformer.priceToScreenY(l.startPrice), transformer.priceToScreenY(l.endPrice)]),
      ...pat.keyPoints.map((kp) => transformer.priceToScreenY(kp.price)),
    ];
    const topMostY = allYs.length ? Math.min(...allYs) : transformer.priceToScreenY(pat.breakoutLevel);
    const badgeY = Math.max(54, Math.min(height - 24, topMostY - 24));
    drawPill(ctx, `${pat.name} · ${pat.status} (${pat.confidence}%)`, badgeX, badgeY, primary, '#FFFFFF', undefined, 'center');

    // Measured-move projection arrow to TP2 in future space
    const lastX = transformer.indexToScreenX(totalBars - 1, totalBars);
    const arrowEndX = transformer.indexToScreenX(totalBars + 5, totalBars);
    const brkY = transformer.priceToScreenY(pat.breakoutLevel);
    const tp2Y = transformer.priceToScreenY(pat.targetPrice2);
    if (arrowEndX < width && Math.abs(tp2Y - brkY) > 6) {
      ctx.strokeStyle = primary;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.min(width - 20, lastX + 8), brkY);
      ctx.lineTo(Math.min(width - 16, arrowEndX), tp2Y);
      ctx.stroke();
      ctx.setLineDash([]);
      drawPill(ctx, `Target ${pat.targetPrice2}`, Math.min(width - 6, arrowEndX + 2), tp2Y, primary, '#FFFFFF', undefined, 'left');
    }
  }

  // ── 4. Trade Plan Overlay (Entry, Initial SL, Trailing SL, TP1, TP2) ────────
  if (state.showTradePlanOnChart && state.activeTradePlan) {
    const plan = state.activeTradePlan;
    const xStart = Math.max(0, width * 0.5);

    const drawLevelLine = (
      price: number,
      color: string,
      label: string,
      dash: number[] = [],
      lineWidth = 1.6,
      alpha = 1
    ) => {
      const y = Math.round(transformer.priceToScreenY(price)) + 0.5;
      if (y < -4 || y > height + 4) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(xStart, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const pillY = Math.max(46, Math.min(height - 16, y));
      drawPill(ctx, `${label}  ${price}`, width - 6, pillY, color, '#FFFFFF', undefined, 'right');
      ctx.restore();
    };

    // Shaded Reward & Risk zones
    const yEntry = transformer.priceToScreenY(plan.entry);
    const yTp2 = transformer.priceToScreenY(plan.tp2);
    const yTrail = transformer.priceToScreenY(plan.trailingStopLoss);
    ctx.fillStyle = state.isDark ? 'rgba(34, 201, 154, 0.08)' : 'rgba(0, 168, 120, 0.07)';
    ctx.fillRect(xStart, Math.min(yEntry, yTp2), width - xStart, Math.abs(yTp2 - yEntry));
    ctx.fillStyle = state.isDark ? 'rgba(241, 106, 121, 0.08)' : 'rgba(229, 48, 63, 0.07)';
    ctx.fillRect(xStart, Math.min(yEntry, yTrail), width - xStart, Math.abs(yTrail - yEntry));

    // TP2, TP1, Entry, Initial SL (dimmed if trailed), Trailing SL
    drawLevelLine(plan.tp2, '#007A57', `TP2 (1:${plan.rrTp2})`, [6, 3], 1.7);
    drawLevelLine(plan.tp1, '#00A878', plan.tp1Hit ? `TP1 ✓` : `TP1 (1:${plan.rrTp1})`, [4, 3], 1.5);
    drawLevelLine(plan.entry, '#2563EB', `${plan.side} ENTRY`, [], 1.8);
    if (plan.trailingStopLoss !== plan.initialStopLoss) {
      drawLevelLine(plan.initialStopLoss, '#8B7B65', 'INIT SL', [2, 3], 1.1, 0.6);
    }
    const rText = plan.lockedRMultiple >= 0 ? `+${plan.lockedRMultiple}R` : `${plan.lockedRMultiple}R`;
    drawLevelLine(
      plan.trailingStopLoss,
      plan.movedToBreakeven || plan.lockedPnlPerUnit > 0 ? '#D99B26' : '#E5303F',
      `TRAIL SL (${rText})`,
      [],
      2.1
    );
  }

  ctx.restore();
}
