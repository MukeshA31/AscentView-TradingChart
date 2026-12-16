export interface IPaperOverlayHitRegion {
  kind:
    | 'POS_SL'
    | 'POS_TP'
    | 'POS_CLOSE'
    | 'POS_EDIT'
    | 'ORD_PRICE'
    | 'ORD_CANCEL'
    | 'PREVIEW_PRICE'
    | 'PREVIEW_CONFIRM'
    | 'PREVIEW_CANCEL';
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  originalPrice?: number;
}

export interface IPaperDragState {
  kind: 'POS_SL' | 'POS_TP' | 'ORD_PRICE' | 'PREVIEW_PRICE';
  id: string;
  proposedPrice: number;
  originalPrice: number;
}

function normSym(s: string): string {
  return String(s ?? '').trim().toUpperCase().replace(/^(FX|BINANCE|CRYPTO):/i, '');
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  fg: string,
  border?: string
): { x1: number; y1: number; x2: number; y2: number } {
  ctx.font = '600 11px Inter, system-ui, sans-serif';
  const padX = 8;
  const h = 20;
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  const top = Math.round(y - h / 2);
  ctx.save();
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, top, w, h, 4);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + padX, y + 0.5);
  ctx.restore();
  return { x1: x, y1: top, x2: x + w, y2: top + h };
}

export function renderPaperChartOverlays(
  ctx: CanvasRenderingContext2D,
  transformer: { priceToScreenY: (p: number) => number },
  viewportWidth: number,
  viewportHeight: number,
  activeSymbol: string,
  positions: any[],
  pendingOrders: any[],
  preview: any | null,
  dragState: IPaperDragState | null,
  precision = 2
): IPaperOverlayHitRegion[] {
  const regions: IPaperOverlayHitRegion[] = [];
  const symKey = normSym(activeSymbol);
  const w = viewportWidth;
  const h = viewportHeight;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return regions;

  const drawHorizontalLine = (y: number, color: string, dashed: boolean) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.restore();
  };

  // 1. Open Positions
  for (const pos of positions) {
    if (normSym(pos.instrument) !== symKey) continue;
    const isLong = pos.direction === 'LONG';
    const entryColor = isLong ? '#10b981' : '#ef4444';
    const yEntry = transformer.priceToScreenY(pos.entryPrice);
    if (yEntry >= 0 && yEntry <= h) {
      drawHorizontalLine(yEntry, entryColor, false);
      const pnl = Number(pos.unrealizedPnl ?? 0);
      const pnlStr = `${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`;
      const qtyLabel = `${isLong ? '+' : '-'}${pos.quantity}`;
      const label = `${qtyLabel} ${isLong ? 'LONG' : 'SHORT'} @ ${Number(pos.entryPrice).toFixed(precision)} | ${pnlStr}`;
      const rightAnchor = Math.max(14, w - 285);
      const mainBox = drawPill(ctx, rightAnchor, yEntry, label, entryColor, '#ffffff');
      const editBox = drawPill(ctx, mainBox.x2 + 4, yEntry, '✎', '#1e293b', '#f8fafc', entryColor);
      const closeBox = drawPill(ctx, editBox.x2 + 4, yEntry, '✕', '#1e293b', '#f8fafc', entryColor);
      regions.push({ kind: 'POS_EDIT', id: pos.id, ...editBox });
      regions.push({ kind: 'POS_CLOSE', id: pos.id, ...closeBox });
    }

    // Stop Loss line
    const slPrice =
      dragState?.kind === 'POS_SL' && dragState.id === pos.id ? dragState.proposedPrice : Number(pos.stopLoss ?? 0);
    if (slPrice > 0) {
      const ySl = transformer.priceToScreenY(slPrice);
      if (ySl >= 0 && ySl <= h) {
        drawHorizontalLine(ySl, '#ef4444', true);
        const estLoss = Math.abs(pos.entryPrice - slPrice) * pos.quantity * (pos.contractMultiplier ?? 1);
        const slBox = drawPill(
          ctx,
          Math.max(14, w - 210),
          ySl,
          `⇅ SL ${slPrice.toFixed(precision)} (-$${estLoss.toFixed(2)})`,
          '#7f1d1d',
          '#fecaca',
          '#ef4444'
        );
        regions.push({ kind: 'POS_SL', id: pos.id, x1: 0, y1: ySl - 7, x2: w, y2: ySl + 7, originalPrice: pos.stopLoss });
        regions.push({ kind: 'POS_SL', id: pos.id, ...slBox, originalPrice: pos.stopLoss });
      }
    }

    // Take Profit line
    const tpPrice =
      dragState?.kind === 'POS_TP' && dragState.id === pos.id ? dragState.proposedPrice : Number(pos.takeProfit ?? 0);
    if (tpPrice > 0) {
      const yTp = transformer.priceToScreenY(tpPrice);
      if (yTp >= 0 && yTp <= h) {
        drawHorizontalLine(yTp, '#10b981', true);
        const estProfit = Math.abs(tpPrice - pos.entryPrice) * pos.quantity * (pos.contractMultiplier ?? 1);
        const tpBox = drawPill(
          ctx,
          Math.max(14, w - 210),
          yTp,
          `⇅ TP ${tpPrice.toFixed(precision)} (+$${estProfit.toFixed(2)})`,
          '#064e3b',
          '#a7f3d0',
          '#10b981'
        );
        regions.push({ kind: 'POS_TP', id: pos.id, x1: 0, y1: yTp - 7, x2: w, y2: yTp + 7, originalPrice: pos.takeProfit });
        regions.push({ kind: 'POS_TP', id: pos.id, ...tpBox, originalPrice: pos.takeProfit });
      }
    }
  }

  // 2. Working Pending Orders
  for (const ord of pendingOrders) {
    if (normSym(ord.instrument) !== symKey) continue;
    const basePx = Number(ord.limitPrice ?? ord.stopPrice ?? ord.requestedPrice);
    const px = dragState?.kind === 'ORD_PRICE' && dragState.id === ord.id ? dragState.proposedPrice : basePx;
    if (px <= 0) continue;
    const yOrd = transformer.priceToScreenY(px);
    if (yOrd >= 0 && yOrd <= h) {
      const isLong = ord.direction === 'LONG';
      const color = isLong ? '#3b82f6' : '#f59e0b';
      drawHorizontalLine(yOrd, color, true);
      const box = drawPill(
        ctx,
        14,
        yOrd,
        `⇅ ${isLong ? 'BUY' : 'SELL'} ${ord.orderType} ${ord.quantity} @ ${px.toFixed(precision)}`,
        '#0f172a',
        '#f8fafc',
        color
      );
      const cancelBox = drawPill(ctx, box.x2 + 4, yOrd, '✕', '#7f1d1d', '#fecaca', '#ef4444');
      regions.push({ kind: 'ORD_CANCEL', id: ord.id, ...cancelBox });
      regions.push({ kind: 'ORD_PRICE', id: ord.id, ...box, originalPrice: basePx });
      regions.push({ kind: 'ORD_PRICE', id: ord.id, x1: 0, y1: yOrd - 6, x2: w, y2: yOrd + 6, originalPrice: basePx });
    }
  }

  // 3. Unconfirmed Chart Order Preview (from right-click context menu)
  if (preview && normSym(preview.symbol) === symKey) {
    const px = dragState?.kind === 'PREVIEW_PRICE' ? dragState.proposedPrice : Number(preview.price);
    if (px > 0) {
      const yPrev = transformer.priceToScreenY(px);
      if (yPrev >= 0 && yPrev <= h) {
        drawHorizontalLine(yPrev, '#d1a450', true);
        const box = drawPill(
          ctx,
          14,
          yPrev,
          `⇅ PREVIEW ${preview.direction === 'LONG' ? 'BUY' : 'SELL'} ${preview.orderType} ${preview.quantity} @ ${px.toFixed(precision)}`,
          '#29200a',
          '#fde68a',
          '#d1a450'
        );
        const okBox = drawPill(ctx, box.x2 + 4, yPrev, '✓ Confirm', '#059669', '#ffffff');
        const noBox = drawPill(ctx, okBox.x2 + 4, yPrev, '✕ Cancel', '#dc2626', '#ffffff');
        regions.push({ kind: 'PREVIEW_CONFIRM', id: preview.id, ...okBox });
        regions.push({ kind: 'PREVIEW_CANCEL', id: preview.id, ...noBox });
        regions.push({ kind: 'PREVIEW_PRICE', id: preview.id, ...box, originalPrice: preview.price });
        regions.push({ kind: 'PREVIEW_PRICE', id: preview.id, x1: 0, y1: yPrev - 6, x2: w, y2: yPrev + 6, originalPrice: preview.price });
      }
    }
  }

  return regions;
}
