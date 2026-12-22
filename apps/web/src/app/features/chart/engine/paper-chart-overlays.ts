export interface IPaperOverlayHitRegion {
  kind:
    | 'POS_BODY'
    | 'POS_SL'
    | 'POS_TP'
    | 'POS_ADD_SL'
    | 'POS_ADD_TP'
    | 'POS_REMOVE_SL'
    | 'POS_REMOVE_TP'
    | 'POS_CLOSE'
    | 'POS_EDIT'
    | 'ORD_BODY'
    | 'ORD_PRICE'
    | 'ORD_CANCEL'
    | 'PREVIEW_BODY'
    | 'PREVIEW_PRICE'
    | 'PREVIEW_QTY'
    | 'PREVIEW_TYPE'
    | 'PREVIEW_SL'
    | 'PREVIEW_TP'
    | 'PREVIEW_ADD_SL'
    | 'PREVIEW_ADD_TP'
    | 'PREVIEW_REMOVE_SL'
    | 'PREVIEW_REMOVE_TP'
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
  kind:
    | 'POS_SL'
    | 'POS_TP'
    | 'ORD_PRICE'
    | 'PREVIEW_PRICE'
    | 'PREVIEW_QTY'
    | 'PREVIEW_TYPE'
    | 'PREVIEW_SL'
    | 'PREVIEW_TP';
  id: string;
  proposedPrice: number;
  originalPrice: number;
}

function normSym(s: string): string {
  return String(s ?? '').trim().toUpperCase().replace(/^(FX|BINANCE|CRYPTO):/i, '');
}

function currencySymbol(code?: string): string {
  const c = String(code ?? 'USD').toUpperCase();
  if (c === 'INR') return '₹';
  if (c === 'JPY') return '¥';
  if (c === 'EUR') return '€';
  if (c === 'GBP') return '£';
  return '$';
}

function resolvePosCurrency(pos: any): { code: string; sym: string; fx: number } {
  const upper = String(pos?.instrument ?? pos?.symbol ?? '').toUpperCase();
  const inferred = upper.startsWith('NSE:') || upper.startsWith('BSE:')
    ? 'INR'
    : upper.includes('JPY')
      ? 'JPY'
      : 'USD';
  const code = String(pos?.quoteCurrency ?? inferred).toUpperCase();
  const fx = Number(pos?.fxRateToAccount ?? (code === 'INR' ? 0.012 : code === 'JPY' ? 1 / 155 : 1));
  return { code, sym: currencySymbol(code), fx: Number.isFinite(fx) && fx > 0 ? fx : 1 };
}

function resolveDefaultMultiplier(symbol?: string): number {
  const clean = normSym(String(symbol ?? ''));
  if (clean === 'XAUUSD') return 100; // MT5 standard gold lot = 100 troy oz
  if (/^(EURUSD|GBPUSD|USDJPY|AUDUSD|NZDUSD|USDCAD|USDCHF|EURGBP|EURJPY|GBPJPY)$/.test(clean)) return 100_000;
  return 1;
}

function formatPnlLabel(pos: any, pnlUsd: number): string {
  const { code, sym, fx } = resolvePosCurrency(pos);
  const sign = pnlUsd >= 0 ? '+' : '-';
  const usdText = `${sign}$${Math.abs(pnlUsd).toFixed(2)}`;
  if (code === 'USD' || code === 'USDT') return usdText;
  const nativeVal = pos?.unrealizedPnlNative !== undefined
    ? Number(pos.unrealizedPnlNative)
    : pnlUsd / fx;
  const nSign = nativeVal >= 0 ? '+' : '-';
  return `${nSign}${sym}${Math.abs(nativeVal).toFixed(2)} (${usdText})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 1
): { x1: number; y1: number; x2: number; y2: number } {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
  return { x1: x, y1: y, x2: x + w, y2: y + h };
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  fg: string,
  border?: string,
  height = 22
): { x1: number; y1: number; x2: number; y2: number } {
  ctx.font = '600 11px Inter, system-ui, sans-serif';
  const padX = 8;
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  const top = Math.round(y - height / 2);
  const box = drawRoundedRect(ctx, x, top, w, height, 4, bg, border, 1.2);
  ctx.save();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + padX, top + height / 2 + 0.5);
  ctx.restore();
  return box;
}

function drawCircleBtn(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  glyph: string,
  bg: string,
  border: string,
  fg: string
): { x1: number; y1: number; x2: number; y2: number } {
  ctx.save();
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = '700 13px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, cx, cy + 0.5);
  ctx.restore();
  return { x1: cx - radius, y1: cy - radius, x2: cx + radius, y2: cy + radius };
}

function drawAxisPriceBadge(
  ctx: CanvasRenderingContext2D,
  plotWidth: number,
  priceScaleWidth: number,
  y: number,
  priceText: string,
  bg: string,
  fg = '#ffffff',
  border?: string
): void {
  if (priceScaleWidth < 28) return;
  const h = 19;
  const x = Math.round(plotWidth) + 1;
  const w = Math.max(48, Math.round(priceScaleWidth) - 2);
  const top = Math.round(y - h / 2);
  drawRoundedRect(ctx, x, top, w, h, 3, bg, border, 1);
  ctx.save();
  ctx.fillStyle = fg;
  ctx.font = '700 10.5px "JetBrains Mono", Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(priceText, x + w / 2, top + h / 2 + 0.5);
  ctx.restore();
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
  precision = 2,
  priceScaleWidth = 72,
  hoveredId: string | null = null
): IPaperOverlayHitRegion[] {
  const regions: IPaperOverlayHitRegion[] = [];
  const symKey = normSym(activeSymbol);
  const w = viewportWidth;
  const h = viewportHeight;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return regions;

  const drawHorizontalLine = (y: number, color: string, style: 'solid' | 'dashed' | 'dotted' = 'solid') => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = style === 'dotted' ? 1.6 : 1.4;
    if (style === 'dashed') ctx.setLineDash([6, 4]);
    if (style === 'dotted') ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.restore();
  };

  // Track placed pill Y centers to prevent overlapping labels for separate hedged positions
  const occupiedPillYs: number[] = [];
  const resolvePillY = (targetY: number): number => {
    let candidate = targetY;
    for (let step = 0; step < 14; step++) {
      const collides = occupiedPillYs.some(py => Math.abs(py - candidate) < 25);
      if (!collides) break;
      const offset = Math.ceil((step + 1) / 2) * 26 * (step % 2 === 0 ? -1 : 1);
      candidate = Math.max(26, Math.min(h - 26, targetY + offset));
    }
    occupiedPillYs.push(candidate);
    return candidate;
  };

  // 1. Open Positions (TradingView-style pill chain + colored right-side entry badge + hover SL/TP chips)
  for (const pos of positions) {
    if (normSym(pos.instrument) !== symKey) continue;
    const isLong = pos.direction === 'LONG';
    const entryColor = isLong ? '#0f9f74' : '#e03e4b';
    const entryLightBg = isLong ? '#ecfdf5' : '#fef2f2';
    const { fx } = resolvePosCurrency(pos);
    const yEntry = transformer.priceToScreenY(pos.entryPrice);
    const isHovered = hoveredId === pos.id;
    const slPrice =
      dragState?.kind === 'POS_SL' && dragState.id === pos.id ? dragState.proposedPrice : Number(pos.stopLoss ?? 0);
    const tpPrice =
      dragState?.kind === 'POS_TP' && dragState.id === pos.id ? dragState.proposedPrice : Number(pos.takeProfit ?? 0);

    if (yEntry >= 0 && yEntry <= h) {
      drawHorizontalLine(yEntry, entryColor, 'solid');
      drawAxisPriceBadge(ctx, w, priceScaleWidth, yEntry, Number(pos.entryPrice).toFixed(precision), entryColor);

      const pnl = Number(pos.unrealizedPnl ?? 0);
      const pnlStr = formatPnlLabel(pos, pnl);
      const qtyText = `⋮⋮ ${pos.quantity} ${isLong ? 'L' : 'S'}  |  ${pnlStr}`;
      const pillY = resolvePillY(yEntry);

      ctx.font = '600 11px Inter, system-ui, sans-serif';
      const mainW = Math.ceil(ctx.measureText(qtyText).width) + 16;
      const totalChainW = 24 + 5 + mainW;
      const startX = Math.max(12, w - totalChainW - 10);

      // Circular close (-) button
      const closeBox = drawCircleBtn(ctx, startX + 11, pillY, 10, '−', '#ffffff', entryColor, entryColor);
      // Main qty + P&L pill (no edit button per TradingView minimal design)
      const mainBox = drawPill(ctx, startX + 27, pillY, qtyText, isHovered ? entryColor : entryLightBg, isHovered ? '#ffffff' : entryColor, entryColor, 22);

      regions.unshift({ kind: 'POS_CLOSE', id: pos.id, ...closeBox });
      regions.push({
        kind: 'POS_BODY',
        id: pos.id,
        x1: startX - 6,
        y1: pillY - 34,
        x2: mainBox.x2 + 8,
        y2: pillY + 34
      });

      // Hover-revealed SL/TP chips when SL or TP is NOT yet set (unshift so they beat POS_BODY!)
      if (isHovered && (slPrice <= 0 || tpPrice <= 0)) {
        const chipX = mainBox.x1;
        if (slPrice <= 0) {
          const slChipY = isLong ? pillY + 24 : pillY - 24;
          const slAdd = drawPill(ctx, chipX, Math.max(14, Math.min(h - 14, slChipY)), '⋮⋮ SL', '#ffffff', '#e03e4b', '#e03e4b', 19);
          regions.unshift({ kind: 'POS_ADD_SL', id: pos.id, ...slAdd, originalPrice: pos.entryPrice });
        }
        if (tpPrice <= 0) {
          const tpChipY = isLong ? pillY - 24 : pillY + 24;
          const tpAdd = drawPill(ctx, chipX, Math.max(14, Math.min(h - 14, tpChipY)), '⋮⋮ TP', '#ffffff', '#0f9f74', '#0f9f74', 19);
          regions.unshift({ kind: 'POS_ADD_TP', id: pos.id, ...tpAdd, originalPrice: pos.entryPrice });
        }
      }
    }

    // Shaded R:R zones + vertical connector between Entry and SL/TP (TradingView style)
    if (yEntry >= -h && yEntry <= h * 2) {
      if (slPrice > 0) {
        const ySlZone = transformer.priceToScreenY(slPrice);
        ctx.save();
        ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
        const top = Math.min(yEntry, ySlZone);
        const zoneH = Math.abs(ySlZone - yEntry);
        if (zoneH > 1) ctx.fillRect(0, top, w, zoneH);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w - 6, yEntry);
        ctx.lineTo(w - 6, ySlZone);
        ctx.stroke();
        ctx.restore();
      }
      if (tpPrice > 0) {
        const yTpZone = transformer.priceToScreenY(tpPrice);
        ctx.save();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.09)';
        const top = Math.min(yEntry, yTpZone);
        const zoneH = Math.abs(yTpZone - yEntry);
        if (zoneH > 1) ctx.fillRect(0, top, w, zoneH);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w - 6, yEntry);
        ctx.lineTo(w - 6, yTpZone);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Active Stop Loss line + colored right-side badge + (-) remove button
    if (slPrice > 0) {
      const ySl = transformer.priceToScreenY(slPrice);
      if (ySl >= 0 && ySl <= h) {
        drawHorizontalLine(ySl, '#e03e4b', 'dashed');
        drawAxisPriceBadge(ctx, w, priceScaleWidth, ySl, slPrice.toFixed(precision), '#dc2626');
        const estLoss = Math.abs(pos.entryPrice - slPrice) * pos.quantity * (pos.contractMultiplier ?? 1) * fx;
        const slPillY = resolvePillY(ySl);
        const slLabel = `⋮⋮ ${pos.quantity}  |  -$${estLoss.toFixed(2)} USD`;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const slW = Math.ceil(ctx.measureText(slLabel).width) + 16;
        const slStartX = Math.max(14, w - slW - 36);
        const rmSl = drawCircleBtn(ctx, slStartX + 10, slPillY, 9.5, '−', '#ffffff', '#e03e4b', '#e03e4b');
        const slBox = drawPill(ctx, slStartX + 24, slPillY, slLabel, '#fef2f2', '#b91c1c', '#ef4444', 20);
        regions.unshift({ kind: 'POS_SL', id: pos.id, ...slBox, originalPrice: slPrice });
        regions.unshift({ kind: 'POS_REMOVE_SL', id: pos.id, ...rmSl });
        regions.push({ kind: 'POS_SL', id: pos.id, x1: 0, y1: ySl - 6, x2: w, y2: ySl + 6, originalPrice: slPrice });
      }
    }

    // Active Take Profit line + colored right-side badge + (-) remove button
    if (tpPrice > 0) {
      const yTp = transformer.priceToScreenY(tpPrice);
      if (yTp >= 0 && yTp <= h) {
        drawHorizontalLine(yTp, '#0f9f74', 'dashed');
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yTp, tpPrice.toFixed(precision), '#059669');
        const estProfit = Math.abs(tpPrice - pos.entryPrice) * pos.quantity * (pos.contractMultiplier ?? 1) * fx;
        const tpPillY = resolvePillY(yTp);
        const tpLabel = `⋮⋮ ${pos.quantity}  |  +$${estProfit.toFixed(2)} USD`;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const tpW = Math.ceil(ctx.measureText(tpLabel).width) + 16;
        const tpStartX = Math.max(14, w - tpW - 36);
        const rmTp = drawCircleBtn(ctx, tpStartX + 10, tpPillY, 9.5, '−', '#ffffff', '#0f9f74', '#0f9f74');
        const tpBox = drawPill(ctx, tpStartX + 24, tpPillY, tpLabel, '#ecfdf5', '#047857', '#10b981', 20);
        regions.unshift({ kind: 'POS_TP', id: pos.id, ...tpBox, originalPrice: tpPrice });
        regions.unshift({ kind: 'POS_REMOVE_TP', id: pos.id, ...rmTp });
        regions.push({ kind: 'POS_TP', id: pos.id, x1: 0, y1: yTp - 6, x2: w, y2: yTp + 6, originalPrice: tpPrice });
      }
    }
  }

  // 2. Working Pending Orders (draggable entry + colored right-side price tag)
  for (const ord of pendingOrders) {
    if (normSym(ord.instrument) !== symKey) continue;
    const basePx = Number(ord.limitPrice ?? ord.stopPrice ?? ord.requestedPrice);
    const px = dragState?.kind === 'ORD_PRICE' && dragState.id === ord.id ? dragState.proposedPrice : basePx;
    if (px <= 0) continue;
    const yOrd = transformer.priceToScreenY(px);
    if (yOrd >= 0 && yOrd <= h) {
      const isLong = ord.direction === 'LONG';
      const color = isLong ? '#2563eb' : '#e03e4b';
      drawHorizontalLine(yOrd, color, 'dotted');
      drawAxisPriceBadge(ctx, w, priceScaleWidth, yOrd, px.toFixed(precision), '#ffffff', color, color);

      const pillY = resolvePillY(yOrd);
      const qtyLabel = `⋮⋮ ${ord.quantity} | ${ord.orderType === 'LIMIT' ? 'Limit' : ord.orderType === 'STOP' ? 'Stop' : ord.orderType}`;
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      const mainW = Math.ceil(ctx.measureText(qtyLabel).width) + 16;
      const sideW = 40;
      const totalW = 22 + 5 + sideW + 5 + mainW;
      const startX = Math.max(12, w - totalW - 10);

      const cancelBox = drawCircleBtn(ctx, startX + 10, pillY, 10, '−', '#ffffff', color, color);
      const sideBox = drawPill(ctx, startX + 25, pillY, isLong ? 'Buy' : 'Sell', '#f1f5f9', '#64748b', '#cbd5e1', 22);
      const mainBox = drawPill(ctx, sideBox.x2 + 4, pillY, qtyLabel, '#ffffff', color, color, 22);

      regions.push({ kind: 'ORD_CANCEL', id: ord.id, ...cancelBox });
      regions.push({ kind: 'ORD_PRICE', id: ord.id, ...mainBox, originalPrice: basePx });
      regions.push({ kind: 'ORD_PRICE', id: ord.id, x1: 0, y1: yOrd - 6, x2: w, y2: yOrd + 6, originalPrice: basePx });
      regions.push({ kind: 'ORD_BODY', id: ord.id, x1: startX, y1: pillY - 14, x2: mainBox.x2, y2: pillY + 14 });
    }
  }

  // 3. Unconfirmed Chart Order Preview (EXACT TradingView-style inline Buy/Sell + hover SL/TP + colored entry badge)
  if (preview && normSym(preview.symbol) === symKey) {
    const px = dragState?.kind === 'PREVIEW_PRICE' ? dragState.proposedPrice : Number(preview.price);
    const isLong = preview.direction === 'LONG';
    const color = isLong ? '#2563eb' : '#ef4444';
    const isHovered = hoveredId === preview.id || hoveredId === '__PREVIEW__';
    const slPrice =
      dragState?.kind === 'PREVIEW_SL' ? dragState.proposedPrice : Number(preview.stopLoss ?? 0);
    const tpPrice =
      dragState?.kind === 'PREVIEW_TP' ? dragState.proposedPrice : Number(preview.takeProfit ?? 0);

    if (px > 0) {
      const yPrev = transformer.priceToScreenY(px);
      if (yPrev >= 0 && yPrev <= h) {
        drawHorizontalLine(yPrev, color, 'dotted');
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yPrev, px.toFixed(precision), color);

        const pillY = resolvePillY(yPrev);
        const typeLabel =
          preview.orderType === 'LIMIT'
            ? 'Limit'
            : preview.orderType === 'STOP'
              ? 'Stop'
              : 'Market';
        const handleText = '⋮⋮';
        const qtyValText = String(preview.quantity);
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const handleW = Math.ceil(ctx.measureText(handleText).width) + 10;
        const qtyValW = Math.ceil(ctx.measureText(qtyValText).width) + 12;
        const typeW = Math.ceil(ctx.measureText(typeLabel).width) + 14;
        const combinedW = handleW + qtyValW + 1 + typeW;
        const actionText = isLong ? 'Buy' : 'Sell';
        const actionW = Math.ceil(ctx.measureText(actionText).width) + 18;
        const totalW = 22 + 5 + actionW + 5 + combinedW;
        const startX = Math.max(12, w - totalW - 10);

        // (-) Cancel button
        const cancelBox = drawCircleBtn(ctx, startX + 10, pillY, 10, '−', '#ffffff', color, color);
        // [Buy] or [Sell] confirm button
        const okBox = drawPill(ctx, startX + 25, pillY, actionText, color, '#ffffff', color, 22);
        // Combined segmented pill: [⋮⋮] [qty] | [Market/Limit/Stop]
        const segX = okBox.x2 + 4;
        const segTop = Math.round(pillY - 11);
        const qtyBox = drawRoundedRect(ctx, segX, segTop, combinedW, 22, 4, '#ffffff', color, 1.2);
        ctx.save();
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillStyle = color;
        ctx.fillText(handleText, segX + handleW / 2, segTop + 11.5);
        const qtySegX = segX + handleW;
        ctx.fillText(qtyValText, qtySegX + qtyValW / 2, segTop + 11.5);
        const divX = qtySegX + qtyValW;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(divX + 0.5, segTop + 4);
        ctx.lineTo(divX + 0.5, segTop + 18);
        ctx.stroke();
        ctx.fillText(typeLabel, divX + 1 + typeW / 2, segTop + 11.5);
        ctx.restore();

        regions.unshift({ kind: 'PREVIEW_TYPE', id: preview.id, x1: divX + 1, y1: segTop, x2: segX + combinedW, y2: segTop + 22 });
        regions.unshift({ kind: 'PREVIEW_QTY', id: preview.id, x1: qtySegX, y1: segTop, x2: divX, y2: segTop + 22 });
        regions.unshift({ kind: 'PREVIEW_CANCEL', id: preview.id, ...cancelBox });
        regions.unshift({ kind: 'PREVIEW_CONFIRM', id: preview.id, ...okBox });
        regions.push({ kind: 'PREVIEW_PRICE', id: preview.id, x1: segX, y1: segTop, x2: qtySegX, y2: segTop + 22, originalPrice: preview.price });
        regions.push({ kind: 'PREVIEW_PRICE', id: preview.id, x1: 0, y1: yPrev - 6, x2: w, y2: yPrev + 6, originalPrice: preview.price });
        regions.push({
          kind: 'PREVIEW_BODY',
          id: preview.id,
          x1: startX - 8,
          y1: pillY - 36,
          x2: qtyBox.x2 + 10,
          y2: pillY + 36
        });

        // Hover-revealed [⋮⋮ SL] and [⋮⋮ TP] tabs when NOT yet configured (unshift so they beat PREVIEW_BODY!)
        if (isHovered || slPrice > 0 || tpPrice > 0) {
          const chipX = qtyBox.x1;
          if (slPrice <= 0 && isHovered) {
            const slChipY = isLong ? pillY + 25 : pillY - 25;
            const slAdd = drawPill(ctx, chipX, Math.max(14, Math.min(h - 14, slChipY)), '⋮⋮ SL', '#ffffff', '#e03e4b', '#e03e4b', 19);
            regions.unshift({ kind: 'PREVIEW_ADD_SL', id: preview.id, ...slAdd, originalPrice: px });
          }
          if (tpPrice <= 0 && isHovered) {
            const tpChipY = isLong ? pillY - 25 : pillY + 25;
            const tpAdd = drawPill(ctx, chipX, Math.max(14, Math.min(h - 14, tpChipY)), '⋮⋮ TP', '#ffffff', '#0f9f74', '#0f9f74', 19);
            regions.unshift({ kind: 'PREVIEW_ADD_TP', id: preview.id, ...tpAdd, originalPrice: px });
          }
        }
      }
    }

    // Preview shaded R:R zones + vertical connector between Entry and SL/TP
    if (px > 0) {
      const yPrevZone = transformer.priceToScreenY(px);
      if (slPrice > 0) {
        const ySlZ = transformer.priceToScreenY(slPrice);
        ctx.save();
        ctx.fillStyle = 'rgba(245, 158, 11, 0.10)';
        ctx.fillRect(0, Math.min(yPrevZone, ySlZ), w, Math.max(1, Math.abs(ySlZ - yPrevZone)));
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w - 6, yPrevZone);
        ctx.lineTo(w - 6, ySlZ);
        ctx.stroke();
        ctx.restore();
      }
      if (tpPrice > 0) {
        const yTpZ = transformer.priceToScreenY(tpPrice);
        ctx.save();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.10)';
        ctx.fillRect(0, Math.min(yPrevZone, yTpZ), w, Math.max(1, Math.abs(yTpZ - yPrevZone)));
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w - 6, yPrevZone);
        ctx.lineTo(w - 6, yTpZ);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Preview Stop Loss line (once dragged or clicked from hover chip)
    if (slPrice > 0) {
      const ySl = transformer.priceToScreenY(slPrice);
      if (ySl >= 0 && ySl <= h) {
        const { fx } = resolvePosCurrency(preview);
        const mult = Number(preview.contractMultiplier ?? resolveDefaultMultiplier(preview.symbol));
        const estLoss = Math.abs(px - slPrice) * Number(preview.quantity ?? 1) * mult * fx;
        drawHorizontalLine(ySl, '#ef4444', 'dashed');
        drawAxisPriceBadge(ctx, w, priceScaleWidth, ySl, slPrice.toFixed(precision), '#dc2626');
        const slPillY = resolvePillY(ySl);
        const slLabel = `⋮⋮ ${preview.quantity}  |  -$${estLoss.toFixed(2)} USD`;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const slW = Math.ceil(ctx.measureText(slLabel).width) + 16;
        const slStartX = Math.max(14, w - slW - 36);
        const rmSl = drawCircleBtn(ctx, slStartX + 10, slPillY, 9.5, '−', '#ffffff', '#ef4444', '#ef4444');
        const slPill = drawPill(ctx, slStartX + 24, slPillY, slLabel, '#fef2f2', '#b91c1c', '#ef4444', 20);
        regions.unshift({ kind: 'PREVIEW_SL', id: preview.id, ...slPill, originalPrice: slPrice });
        regions.unshift({ kind: 'PREVIEW_REMOVE_SL', id: preview.id, ...rmSl });
        regions.push({ kind: 'PREVIEW_SL', id: preview.id, x1: 0, y1: ySl - 6, x2: w, y2: ySl + 6, originalPrice: slPrice });
      }
    }

    // Preview Take Profit line (once dragged or clicked from hover chip)
    if (tpPrice > 0) {
      const yTp = transformer.priceToScreenY(tpPrice);
      if (yTp >= 0 && yTp <= h) {
        const { fx } = resolvePosCurrency(preview);
        const mult = Number(preview.contractMultiplier ?? resolveDefaultMultiplier(preview.symbol));
        const estProfit = Math.abs(tpPrice - px) * Number(preview.quantity ?? 1) * mult * fx;
        drawHorizontalLine(yTp, '#10b981', 'dashed');
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yTp, tpPrice.toFixed(precision), '#059669');
        const tpPillY = resolvePillY(yTp);
        const tpLabel = `⋮⋮ ${preview.quantity}  |  +$${estProfit.toFixed(2)} USD`;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const tpW = Math.ceil(ctx.measureText(tpLabel).width) + 16;
        const tpStartX = Math.max(14, w - tpW - 36);
        const rmTp = drawCircleBtn(ctx, tpStartX + 10, tpPillY, 9.5, '−', '#ffffff', '#10b981', '#10b981');
        const tpPill = drawPill(ctx, tpStartX + 24, tpPillY, tpLabel, '#ecfdf5', '#047857', '#10b981', 20);
        regions.unshift({ kind: 'PREVIEW_TP', id: preview.id, ...tpPill, originalPrice: tpPrice });
        regions.unshift({ kind: 'PREVIEW_REMOVE_TP', id: preview.id, ...rmTp });
        regions.push({ kind: 'PREVIEW_TP', id: preview.id, x1: 0, y1: yTp - 6, x2: w, y2: yTp + 6, originalPrice: tpPrice });
      }
    }
  }

  return regions;
}

/**
 * Draws colored entry, SL, TP, and order-preview value badges on the right-hand price scale.
 * Call this AFTER ChartRenderer.renderScales() so clearRect() on the price scale does not erase them.
 */
export function renderPaperPriceAxisBadges(
  ctx: CanvasRenderingContext2D,
  transformer: { priceToScreenY: (p: number) => number },
  viewportWidth: number,
  viewportHeight: number,
  activeSymbol: string,
  positions: any[],
  pendingOrders: any[],
  preview: any | null,
  dragState: IPaperDragState | null,
  precision = 2,
  priceScaleWidth = 72
): void {
  const symKey = normSym(activeSymbol);
  const w = viewportWidth;
  const h = viewportHeight;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || priceScaleWidth < 28) return;

  // 1. Open Positions (Entry, SL, TP)
  for (const pos of positions) {
    if (normSym(pos.instrument) !== symKey) continue;
    const isLong = pos.direction === 'LONG';
    const entryColor = isLong ? '#0f9f74' : '#e03e4b';
    const yEntry = transformer.priceToScreenY(pos.entryPrice);
    if (yEntry >= 0 && yEntry <= h) {
      drawAxisPriceBadge(ctx, w, priceScaleWidth, yEntry, Number(pos.entryPrice).toFixed(precision), entryColor);
    }
    const slPrice =
      dragState?.kind === 'POS_SL' && dragState.id === pos.id ? dragState.proposedPrice : Number(pos.stopLoss ?? 0);
    if (slPrice > 0) {
      const ySl = transformer.priceToScreenY(slPrice);
      if (ySl >= 0 && ySl <= h) {
        drawAxisPriceBadge(ctx, w, priceScaleWidth, ySl, slPrice.toFixed(precision), '#dc2626');
      }
    }
    const tpPrice =
      dragState?.kind === 'POS_TP' && dragState.id === pos.id ? dragState.proposedPrice : Number(pos.takeProfit ?? 0);
    if (tpPrice > 0) {
      const yTp = transformer.priceToScreenY(tpPrice);
      if (yTp >= 0 && yTp <= h) {
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yTp, tpPrice.toFixed(precision), '#059669');
      }
    }
  }

  // 2. Working Pending Orders
  for (const ord of pendingOrders) {
    if (normSym(ord.instrument) !== symKey) continue;
    const basePx = Number(ord.limitPrice ?? ord.stopPrice ?? ord.requestedPrice);
    const px = dragState?.kind === 'ORD_PRICE' && dragState.id === ord.id ? dragState.proposedPrice : basePx;
    if (px > 0) {
      const yOrd = transformer.priceToScreenY(px);
      if (yOrd >= 0 && yOrd <= h) {
        const isLong = ord.direction === 'LONG';
        const color = isLong ? '#2563eb' : '#e03e4b';
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yOrd, px.toFixed(precision), '#ffffff', color, color);
      }
    }
  }

  // 3. Unconfirmed Chart Order Preview (Entry, SL, TP)
  if (preview && normSym(preview.symbol) === symKey) {
    const isLong = preview.direction === 'LONG';
    const color = isLong ? '#2563eb' : '#ef4444';
    const px = dragState?.kind === 'PREVIEW_PRICE' ? dragState.proposedPrice : Number(preview.price);
    if (px > 0) {
      const yPrev = transformer.priceToScreenY(px);
      if (yPrev >= 0 && yPrev <= h) {
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yPrev, px.toFixed(precision), color);
      }
    }
    const slPrice =
      dragState?.kind === 'PREVIEW_SL' ? dragState.proposedPrice : Number(preview.stopLoss ?? 0);
    if (slPrice > 0) {
      const ySl = transformer.priceToScreenY(slPrice);
      if (ySl >= 0 && ySl <= h) {
        drawAxisPriceBadge(ctx, w, priceScaleWidth, ySl, slPrice.toFixed(precision), '#dc2626');
      }
    }
    const tpPrice =
      dragState?.kind === 'PREVIEW_TP' ? dragState.proposedPrice : Number(preview.takeProfit ?? 0);
    if (tpPrice > 0) {
      const yTp = transformer.priceToScreenY(tpPrice);
      if (yTp >= 0 && yTp <= h) {
        drawAxisPriceBadge(ctx, w, priceScaleWidth, yTp, tpPrice.toFixed(precision), '#059669');
      }
    }
  }
}
