import { CoordinateTransformer } from './coordinate-transformer';
import { MarketOutlookDto, TradeThesisAssessmentDto } from '../../ascent-ai/services/ai-advisor-state.service';

export function renderAiLensOverlays(
  ctx: CanvasRenderingContext2D,
  transformer: CoordinateTransformer,
  width: number,
  height: number,
  totalBars: number,
  outlook: MarketOutlookDto | null,
  draftThesis: { side: 'LONG' | 'SHORT'; entry: number; stop: number; target: number } | null,
  assessment: TradeThesisAssessmentDto | null
): void {
  if (!outlook || totalBars <= 0) return;

  ctx.save();

  // 1. Key Level Reaction Bands (leading context ahead of price)
  for (const lvl of outlook.context.keyLevels.slice(0, 4)) {
    const y = transformer.priceToScreenY(lvl.price);
    if (y < 0 || y > height) continue;

    ctx.strokeStyle =
      lvl.kind === 'RESISTANCE'
        ? 'rgba(220, 68, 70, 0.45)'
        : lvl.kind === 'SUPPORT'
          ? 'rgba(16, 158, 108, 0.45)'
          : 'rgba(181, 137, 45, 0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 252, 245, 0.85)';
    const label = `${lvl.label} (${lvl.distanceAtr} ATR)`;
    const tw = ctx.measureText(label).width;
    ctx.fillRect(width - tw - 14, y - 9, tw + 10, 16);
    ctx.fillStyle = '#4A3F2E';
    ctx.fillText(label, width - tw - 9, y + 3);
  }

  const lastIdx = totalBars - 1;

  // 2. Empirical Expected-Path Cone (only when sampleSize >= 30 and status === AVAILABLE)
  if (outlook.expectedCone.status === 'AVAILABLE' && outlook.expectedCone.points.length > 1) {
    const pts = outlook.expectedCone.points;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = transformer.indexToScreenX(lastIdx + pts[i].barOffset, totalBars);
      const y = transformer.priceToScreenY(pts[i].p90);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const x = transformer.indexToScreenX(lastIdx + pts[i].barOffset, totalBars);
      const y = transformer.priceToScreenY(pts[i].p10);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(181, 137, 45, 0.12)';
    ctx.fill();

    // Median cone line
    ctx.strokeStyle = 'rgba(181, 137, 45, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = transformer.indexToScreenX(lastIdx + pts[i].barOffset, totalBars);
      const y = transformer.priceToScreenY(pts[i].p50);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 3. Future Dashed Scenario Trajectories (in future space to the right of last candle)
  for (const sc of outlook.scenarios) {
    if (!sc.pathPoints || sc.pathPoints.length < 2) continue;
    const color =
      sc.direction === 'BULLISH'
        ? '#109E6C'
        : sc.direction === 'BEARISH'
          ? '#DC4446'
          : '#8B7B65';

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    sc.pathPoints.forEach((pt, idx) => {
      const x = transformer.indexToScreenX(lastIdx + pt.barOffset, totalBars);
      const y = transformer.priceToScreenY(pt.price);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const endPt = sc.pathPoints[sc.pathPoints.length - 1];
    const ex = transformer.indexToScreenX(lastIdx + endPt.barOffset, totalBars);
    const ey = transformer.priceToScreenY(endPt.price);
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const probStr =
      sc.probability.source !== 'UNAVAILABLE' && sc.probability.probability !== null
        ? ` ${Math.round(sc.probability.probability * 100)}%`
        : '';
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.fillText(`${sc.kind.replace(/_/g, ' ')}${probStr}`, Math.min(width - 110, ex + 6), ey + 3);
  }

  // 4. User's "Check my trade" thesis levels (Entry / Stop / Target)
  const activeTrade = assessment
    ? {
        side: assessment.input.side,
        entry: assessment.input.entry,
        stop: assessment.input.stop,
        target: assessment.input.targets[0] ?? assessment.input.entry,
      }
    : draftThesis;

  if (activeTrade) {
    const drawThesisLine = (price: number, color: string, label: string) => {
      const y = transformer.priceToScreenY(price);
      if (y < 0 || y > height) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(width * 0.45, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '600 10px JetBrains Mono, monospace';
      ctx.fillStyle = color;
      ctx.fillText(`${label} ${price}`, width * 0.46, y - 4);
    };

    drawThesisLine(activeTrade.entry, '#2563EB', `THESIS ${activeTrade.side} ENTRY`);
    drawThesisLine(activeTrade.stop, '#DC4446', 'THESIS STOP');
    drawThesisLine(activeTrade.target, '#109E6C', 'THESIS TARGET');
  }

  ctx.restore();
}
