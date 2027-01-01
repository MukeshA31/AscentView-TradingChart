import { ICandle, ChartSettings, ViewportTransform } from '../models/chart-models';
import { CoordinateTransformer } from './coordinate-transformer';
import { drawFlow, levelAt } from './footprint';
import { computeNicePriceTicks, computeNiceTimeTicks, PriceTick, TimeTick } from './scale-ticks';
import { computeCandleGeometry, snapStrokeToDevicePixel, snapToDevicePixel } from './pixel-snap';

export class ChartRenderer {
  private transformer: CoordinateTransformer;
  private subPaneTotalHeight = 0;
  private dpr = 1;

  constructor(
    private bgCtx: CanvasRenderingContext2D,
    private seriesCtx: CanvasRenderingContext2D,
    private overlayCtx: CanvasRenderingContext2D,
    private settings: ChartSettings,
    private transform: ViewportTransform
  ) {
    this.transformer = new CoordinateTransformer(
      this.transform,
      this.settings.barSpacing,
      this.settings.scaleMode,
      Boolean(this.settings.invertScale)
    );
  }

  public setDpr(dpr: number): void {
    this.dpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  }

  public updateViewport(transform: ViewportTransform, settings: ChartSettings, subPaneTotalHeight: number = 0): void {
    this.transform = transform;
    this.settings = settings;
    this.subPaneTotalHeight = subPaneTotalHeight;
    this.transformer.update(transform, settings.barSpacing, settings.scaleMode, Boolean(settings.invertScale));
  }

  /**
   * Renders background gridlines and scale boundary lines
   */
  public renderBackground(): void {
    const ctx = this.bgCtx;
    const { width, height } = this.transform;
    const { theme, rightPriceScaleWidth, bottomTimeScaleHeight } = this.settings;
    const fullChartH = height + this.subPaneTotalHeight;

    ctx.clearRect(0, 0, width + rightPriceScaleWidth, fullChartH + bottomTimeScaleHeight);
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, width + rightPriceScaleWidth, fullChartH + bottomTimeScaleHeight);

    // Render scale border lines
    const borderW = snapStrokeToDevicePixel(width, this.dpr);
    const borderH = snapStrokeToDevicePixel(fullChartH, this.dpr);
    ctx.strokeStyle = theme.gridColor;
    ctx.lineWidth = 1 / this.dpr;
    ctx.beginPath();
    ctx.moveTo(borderW, 0);
    ctx.lineTo(borderW, fullChartH);
    ctx.moveTo(0, borderH);
    ctx.lineTo(width + rightPriceScaleWidth, borderH);
    ctx.stroke();
  }

  private renderAlignedGrid(priceTicks: PriceTick[], timeTicks: TimeTick[]): void {
    const ctx = this.bgCtx;
    const { width, height } = this.transform;
    const { theme, showGrid } = this.settings;

    this.renderBackground();
    if (!showGrid) return;

    ctx.save();
    ctx.strokeStyle = theme.gridColor;
    ctx.lineWidth = 1 / this.dpr;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();

    for (const tick of priceTicks) {
      const y = snapStrokeToDevicePixel(tick.y, this.dpr);
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }

    for (const tick of timeTicks) {
      const x = snapStrokeToDevicePixel(tick.x, this.dpr);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }

    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  /**
   * Renders the primary price series (Candles, Bars, Line, or Area) and Volume histogram
   */
  flowHint(x:number,y:number,candles:ICandle[]) {
    return levelAt(candles[this.transformer.screenXToIndex(x,candles.length)],this.transformer.screenYToPrice(y));
  }

  public renderSeries(candles: ICandle[]): void {
    const ctx = this.seriesCtx;
    const { width, height } = this.transform;
    const { theme, chartType, showVolume, barSpacing, volumeHeightPercent, rightPriceScaleWidth, bottomTimeScaleHeight } = this.settings;

    ctx.clearRect(0, 0, width + rightPriceScaleWidth, height + bottomTimeScaleHeight);
    if (!candles || candles.length === 0) return;

    // Determine visible bar indices
    const totalBars = candles.length;
    const startIndex = Math.max(0, this.transformer.screenXToIndex(0, totalBars) - 1);
    const endIndex = Math.min(totalBars - 1, this.transformer.screenXToIndex(width, totalBars) + 1);

    // 1. Render Volume Histogram
    if (chartType.startsWith('footprint-')) {
      drawFlow(ctx,this.transformer,this.settings,candles,startIndex,endIndex,width,height);
      return;
    }
    if (showVolume) {
      let maxVol = 0;
      for (let i = startIndex; i <= endIndex; i++) {
        if (candles[i].volume > maxVol) maxVol = candles[i].volume;
      }
      const volHeight = Math.max(24, height * volumeHeightPercent);
      const volBarWidth = Math.max(2, barSpacing * 0.72);

      for (let i = startIndex; i <= endIndex; i++) {
        const c = candles[i];
        if (!c.volume || c.volume <= 0) continue;
        const x = this.transformer.indexToScreenX(i, totalBars);
        const rawY = this.transformer.volumeToScreenY(c.volume, maxVol, volHeight);
        const barH = Math.max(2, height - rawY);
        const y = height - barH;
        ctx.fillStyle = c.close >= c.open ? theme.volumeBullColor : theme.volumeBearColor;
        ctx.fillRect(Math.round(x - volBarWidth / 2), Math.round(y), Math.round(volBarWidth), Math.round(barH));
      }
    }

    // 2. Render Price Series
    const candleBodyWidth = Math.max(1, barSpacing * 0.75);
    const strokeW = 1 / this.dpr;
    const hollowUp = Boolean(this.settings.hollowUpCandles);

    if (chartType === 'candles' || chartType === 'heikin_ashi') {
      ctx.lineWidth = strokeW;
      for (let i = startIndex; i <= endIndex; i++) {
        const c = candles[i];
        const rawX = this.transformer.indexToScreenX(i, totalBars);
        const geom = computeCandleGeometry(rawX, candleBodyWidth, this.dpr);
        const isBull = c.close >= c.open;
        const fillColor = isBull ? theme.bullColor : theme.bearColor;
        const borderColor = isBull ? (theme.candleUpBorder || theme.bullColor) : (theme.candleDownBorder || theme.bearColor);
        const wickColor = isBull ? (theme.wickUp || borderColor) : (theme.wickDown || borderColor);

        const openY = this.transformer.priceToScreenY(c.open);
        const closeY = this.transformer.priceToScreenY(c.close);
        const highY = snapToDevicePixel(this.transformer.priceToScreenY(c.high), this.dpr);
        const lowY = snapToDevicePixel(this.transformer.priceToScreenY(c.low), this.dpr);

        // Render 1-device-px Wick centered on body
        ctx.strokeStyle = wickColor;
        ctx.beginPath();
        ctx.moveTo(geom.wickX, highY);
        ctx.lineTo(geom.wickX, lowY);
        ctx.stroke();

        // Render Body + 1-device-px darker border
        const topY = snapToDevicePixel(Math.min(openY, closeY), this.dpr);
        const botY = snapToDevicePixel(Math.max(openY, closeY), this.dpr);
        const bodyH = Math.max(strokeW, botY - topY);

        ctx.fillStyle = isBull && hollowUp ? theme.background : fillColor;
        ctx.fillRect(geom.bodyX, topY, geom.bodyWidth, bodyH);

        if (geom.bodyWidth >= 2 * strokeW) {
          const halfStroke = strokeW / 2;
          ctx.strokeStyle = borderColor;
          ctx.strokeRect(
            geom.bodyX + halfStroke,
            topY + halfStroke,
            Math.max(strokeW, geom.bodyWidth - strokeW),
            Math.max(strokeW, bodyH - strokeW)
          );
        }
      }
    } else if (chartType === 'baseline') {
      const basePrice = this.transform.basePrice;
      const baseY = Math.round(this.transformer.priceToScreenY(basePrice)) + 0.5;

      // Draw dashed reference baseline
      ctx.save();
      ctx.strokeStyle = 'rgba(120, 123, 134, 0.6)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      ctx.lineTo(width, baseY);
      ctx.stroke();
      ctx.restore();

      // Render baseline path
      for (let i = startIndex; i < endIndex; i++) {
        const x1 = this.transformer.indexToScreenX(i, totalBars);
        const y1 = this.transformer.priceToScreenY(candles[i].close);
        const x2 = this.transformer.indexToScreenX(i + 1, totalBars);
        const y2 = this.transformer.priceToScreenY(candles[i + 1].close);

        const isAbove = candles[i].close >= basePrice;
        ctx.strokeStyle = isAbove ? theme.bullColor : theme.bearColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    } else if (chartType === 'ohlc' || chartType === 'bars') {
      const tickW = Math.max(2, barSpacing * 0.35);
      for (let i = startIndex; i <= endIndex; i++) {
        const c = candles[i];
        const x = Math.round(this.transformer.indexToScreenX(i, totalBars));
        const color = c.close >= c.open ? theme.bullColor : theme.bearColor;

        const openY = Math.round(this.transformer.priceToScreenY(c.open));
        const closeY = Math.round(this.transformer.priceToScreenY(c.close));
        const highY = Math.round(this.transformer.priceToScreenY(c.high));
        const lowY = Math.round(this.transformer.priceToScreenY(c.low));

        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        // High-low bar
        ctx.moveTo(x + 0.5, highY);
        ctx.lineTo(x + 0.5, lowY);
        // Left Open tick
        ctx.moveTo(x + 0.5 - tickW, openY);
        ctx.lineTo(x + 0.5, openY);
        // Right Close tick
        ctx.moveTo(x + 0.5, closeY);
        ctx.lineTo(x + 0.5 + tickW, closeY);
        ctx.stroke();
      }
    } else if (chartType === 'line' || chartType === 'area') {
      ctx.beginPath();
      let firstX = 0;
      let lastX = 0;

      for (let i = startIndex; i <= endIndex; i++) {
        const x = this.transformer.indexToScreenX(i, totalBars);
        const y = this.transformer.priceToScreenY(candles[i].close);
        if (i === startIndex) {
          ctx.moveTo(x, y);
          firstX = x;
        } else {
          ctx.lineTo(x, y);
        }
        if (i === endIndex) lastX = x;
      }

      ctx.strokeStyle = theme.lineColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (chartType === 'area') {
        ctx.lineTo(lastX, height);
        ctx.lineTo(firstX, height);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, height);
        grad.addColorStop(0, theme.areaTopColor);
        grad.addColorStop(1, theme.areaBottomColor);
        ctx.fillStyle = grad;
        ctx.fill();
      }
    }
  }

  /**
   * Renders Right Price Scale (Y-axis labels) and Bottom Time Scale (X-axis timestamps)
   */
  public renderScales(candles: ICandle[], countdownText?: string): void {
    const ctx = this.seriesCtx;
    const { width, height, minPrice, maxPrice, basePrice } = this.transform;
    const { rightPriceScaleWidth, bottomTimeScaleHeight, theme, scaleMode } = this.settings;

    ctx.save();
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = theme.textColor;
    ctx.textBaseline = 'middle';

    // 1. Right Price Scale Nice Grid Labels
    ctx.clearRect(width, 0, rightPriceScaleWidth, height);
    const priceTicks = computeNicePriceTicks(this.transform, this.transformer, scaleMode);
    for (const tick of priceTicks) {
      ctx.fillText(tick.label, Math.round(width + 8), Math.round(tick.y));
    }

    // 2. Active Price Line & Interactive Countdown Badge
    if (candles && candles.length > 0) {
      const activeCandle = candles[candles.length - 1];
      const livePrice = activeCandle.close;
      const liveY = Math.round(this.transformer.priceToScreenY(livePrice));

      if (liveY >= 0 && liveY <= height) {
        const isBull = activeCandle.close >= activeCandle.open;
        const liveColor = isBull ? theme.bullColor : theme.bearColor;
        const liveStrokeY = snapStrokeToDevicePixel(liveY, this.dpr);

        // Dashed Live Price Line extending horizontally across the chart pane
        ctx.save();
        ctx.strokeStyle = liveColor;
        ctx.lineWidth = 1 / this.dpr;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, liveStrokeY);
        ctx.lineTo(width, liveStrokeY);
        ctx.stroke();
        ctx.restore();

        // Right Scale Live Price Tag
        const badgeH = 20;
        const prec = this.settings.pricePrecision ?? 2;
        const tagText = livePrice >= 1000
          ? livePrice.toLocaleString('en-US', { minimumFractionDigits: prec, maximumFractionDigits: prec })
          : livePrice.toFixed(prec);

        ctx.fillStyle = liveColor;
        ctx.fillRect(width, liveY - badgeH / 2, rightPriceScaleWidth, badgeH);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 11px "Chivo Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.fillText(tagText, Math.round(width + 6), liveY);

        // Live Bar Countdown Timer Badge (below price tag)
        if (countdownText) {
          const timerY = Math.round(liveY + badgeH / 2 + 10);
          if (timerY < height - 10) {
            ctx.fillStyle = theme.isDark ? '#422D00' : '#F2D7A4';
            ctx.fillRect(width + 2, timerY - 7, rightPriceScaleWidth - 4, 14);
            ctx.fillStyle = theme.isDark ? '#F2D7A4' : '#2E1A05';
            ctx.font = '600 9px "Chivo Mono", monospace';
            ctx.fillText(`⏱ ${countdownText}`, Math.round(width + 6), timerY);
          }
        }
      }
    }

    // 3. Bottom Time Scale (Adaptive nice clock-aligned ticks)
    const fullChartH = height + this.subPaneTotalHeight;
    ctx.clearRect(0, fullChartH + 1, width + rightPriceScaleWidth, bottomTimeScaleHeight);
    const timeTicks = candles && candles.length > 0
      ? computeNiceTimeTicks(candles, width, this.settings.barSpacing, this.transformer)
      : [];

    for (const tick of timeTicks) {
      ctx.textAlign = 'center';
      ctx.fillStyle = theme.textColor;
      ctx.font = tick.isMajor
        ? '700 11px "Chivo Mono", monospace'
        : '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(tick.label, Math.round(tick.x), Math.round(fullChartH + bottomTimeScaleHeight / 2));
    }

    // Keep background gridlines aligned with dynamic X/Y ticks
    this.renderAlignedGrid(priceTicks, timeTicks);

    ctx.restore();
  }

  /**
   * Renders indicator overlay plots (SMA, EMA, Bollinger, VWAP) directly onto the price canvas
   */
  public renderIndicatorOverlays(
    indicators: { type: string; visible: boolean; cachedResult?: any; styles: any }[],
    candles: ICandle[]
  ): void {
    if (!indicators || indicators.length === 0 || !candles || candles.length === 0) return;
    const ctx = this.seriesCtx;
    const { width } = this.transform;
    const totalBars = candles.length;
    const startIndex = Math.max(0, this.transformer.screenXToIndex(0, totalBars) - 1);
    const endIndex = Math.min(totalBars - 1, this.transformer.screenXToIndex(width, totalBars) + 1);

    indicators.forEach(ind => {
      if (!ind.visible || !ind.cachedResult) return;

      if (Array.isArray(ind.cachedResult.lines) && ind.cachedResult.lines.length > 0) {
        ctx.save();
        for (const ln of ind.cachedResult.lines) {
          const x1 = this.transformer.indexToScreenX(ln.x1, totalBars);
          const x2 = this.transformer.indexToScreenX(ln.x2, totalBars);
          const y1 = this.transformer.priceToScreenY(ln.y1);
          const y2 = this.transformer.priceToScreenY(ln.y2);
          ctx.strokeStyle = ln.color || '#3b82f6';
          ctx.lineWidth = ln.width || 1;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (!ind.cachedResult.plots) return;

      // Render shaded bands first (e.g. Bollinger Bands)
      if (ind.cachedResult.bands) {
        ind.cachedResult.bands.forEach((b: any) => {
          const upper = ind.cachedResult.plots[b.upperId];
          const lower = ind.cachedResult.plots[b.lowerId];
          if (!upper || !lower) return;

          ctx.save();
          ctx.beginPath();
          let started = false;

          for (let i = startIndex; i <= endIndex; i++) {
            if (upper[i] !== null) {
              const x = this.transformer.indexToScreenX(i, totalBars);
              const y = this.transformer.priceToScreenY(upper[i]!);
              if (!started) { ctx.moveTo(x, y); started = true; }
              else { ctx.lineTo(x, y); }
            }
          }

          for (let i = endIndex; i >= startIndex; i--) {
            if (lower[i] !== null) {
              const x = this.transformer.indexToScreenX(i, totalBars);
              const y = this.transformer.priceToScreenY(lower[i]!);
              ctx.lineTo(x, y);
            }
          }

          ctx.closePath();
          ctx.fillStyle = b.fillColor || 'rgba(38, 166, 154, 0.08)';
          ctx.fill();
          ctx.restore();
        });
      }

      // Render individual line plots
      Object.keys(ind.cachedResult.plots).forEach(plotKey => {
        const plotData = ind.cachedResult.plots[plotKey];
        if (!plotData) return;

        const style = ind.styles[plotKey] || { color: '#ff9800', lineWidth: 2 };
        ctx.save();
        ctx.strokeStyle = style.color;
        ctx.lineWidth = style.lineWidth || 2;
        ctx.beginPath();
        let isStarted = false;

        for (let i = startIndex; i <= endIndex; i++) {
          const val = plotData[i];
          if (val !== null && val !== undefined) {
            const x = this.transformer.indexToScreenX(i, totalBars);
            const y = this.transformer.priceToScreenY(val);
            if (!isStarted) {
              ctx.moveTo(x, y);
              isStarted = true;
            } else {
              ctx.lineTo(x, y);
            }
          } else {
            isStarted = false;
          }
        }
        ctx.stroke();
        ctx.restore();
      });
    });
  }

  /**
   * Renders non-overlay oscillator/volume sub-panes (MACD, RSI, Stochastic, OBV, ATR, etc.)
   * stacked cleanly below the main price chart area (`transform.height`).
   */
  public renderIndicatorSubPanes(
    subPanes: {
      indicator: {
        id: string;
        name: string;
        type: string;
        visible: boolean;
        cachedResult?: any;
        styles: Record<string, any>;
        referenceLevels?: number[];
      };
      top: number;
      height: number;
      verticalZoom: number;
      panOffset?: number;
    }[],
    candles: ICandle[]
  ): void {
    if (!subPanes || subPanes.length === 0 || !candles || candles.length === 0) return;
    const ctx = this.seriesCtx;
    const { width } = this.transform;
    const { rightPriceScaleWidth, barSpacing, theme } = this.settings;
    const totalBars = candles.length;
    const startIndex = Math.max(0, this.transformer.screenXToIndex(0, totalBars) - 1);
    const endIndex = Math.min(totalBars - 1, this.transformer.screenXToIndex(width, totalBars) + 1);

    const formatAxisVal = (v: number, isVol: boolean): string => {
      if (isVol) {
        const abs = Math.abs(v);
        if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
        if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
        return v.toFixed(0);
      }
      return Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
    };

    for (const item of subPanes) {
      const { indicator: ind, top: paneTop, height: paneHeight, verticalZoom, panOffset = 0 } = item;
      ctx.save();
      // Pane background & top divider
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, paneTop, width + rightPriceScaleWidth, paneHeight);
      ctx.strokeStyle = theme.gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, paneTop + 0.5);
      ctx.lineTo(width + rightPriceScaleWidth, paneTop + 0.5);
      ctx.moveTo(width + 0.5, paneTop);
      ctx.lineTo(width + 0.5, paneTop + paneHeight);
      ctx.stroke();

      if (!ind.visible || !ind.cachedResult?.plots || paneHeight <= 28) {
        ctx.restore();
        continue;
      }

      const plotTop = paneTop + 20;
      const plotBottom = paneTop + paneHeight - 6;
      const plotSpan = Math.max(10, plotBottom - plotTop);
      const isVolumePane = ind.type === 'volume';

      // Compute visible min/max across all plots and reference levels
      let minVal = isVolumePane ? 0 : Infinity;
      let maxVal = -Infinity;
      const plotKeys = Object.keys(ind.cachedResult.plots);

      for (const key of plotKeys) {
        const arr = ind.cachedResult.plots[key];
        if (!arr) continue;
        for (let i = startIndex; i <= endIndex; i++) {
          const v = arr[i];
          if (v !== null && v !== undefined && Number.isFinite(v)) {
            if (v < minVal) minVal = v;
            if (v > maxVal) maxVal = v;
          }
        }
      }
      const refLevels = ind.referenceLevels || ind.cachedResult.referenceLevels;
      if (refLevels) {
        for (const lvl of refLevels) {
          if (lvl < minVal) minVal = lvl;
          if (lvl > maxVal) maxVal = lvl;
        }
      }
      if (isVolumePane) {
        const volVals: number[] = [];
        for (const key of plotKeys) {
          const arr = ind.cachedResult.plots[key];
          if (!arr) continue;
          for (let i = startIndex; i <= endIndex; i++) {
            const v = arr[i];
            if (v !== null && v !== undefined && Number.isFinite(v) && v >= 0) volVals.push(v);
          }
        }
        if (volVals.length >= 10) {
          volVals.sort((a, b) => a - b);
          const p95 = volVals[Math.min(volVals.length - 1, Math.floor(volVals.length * 0.95))];
          if (p95 > 0 && maxVal > p95 * 2.5) {
            maxVal = p95 * 2.5;
          }
        }
        minVal = 0;
      }
      if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
        minVal = 0;
        maxVal = 100;
      }
      if (maxVal === minVal) {
        minVal -= 1;
        maxVal += 1;
      }
      const zoom = Math.max(0.2, Math.min(8, verticalZoom || 1));
      const mid = (minVal + maxVal) / 2;
      const halfSpan = ((maxVal - minVal) * 1.08) / (2 * zoom);
      const panShift = panOffset * halfSpan * 2;
      minVal = mid - halfSpan + panShift;
      maxVal = mid + halfSpan + panShift;

      const valToY = (v: number): number => {
        const ratio = (v - minVal) / (maxVal - minVal);
        return plotBottom - ratio * plotSpan;
      };

      // Clip plotting area to main chart width
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, paneTop + 1, width, paneHeight - 1);
      ctx.clip();

      // RSI 30-70 shaded band
      if (ind.type === 'rsi') {
        const y70 = valToY(70);
        const y30 = valToY(30);
        ctx.fillStyle = 'rgba(126, 87, 194, 0.08)';
        ctx.fillRect(0, Math.min(y70, y30), width, Math.abs(y30 - y70));
      }

      // Reference levels (e.g. 70/50/30 for RSI, 0 for MACD)
      if (refLevels && refLevels.length > 0) {
        ctx.strokeStyle = theme.gridColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        for (const lvl of refLevels) {
          const ly = Math.round(valToY(lvl)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(0, ly);
          ctx.lineTo(width, ly);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Render plots (histogram bars or lines)
      const histW = Math.max(1.5, barSpacing * 0.65);
      for (const key of plotKeys) {
        const arr = ind.cachedResult.plots[key];
        if (!arr) continue;
        const style = ind.styles[key] || { color: '#D1A450', lineWidth: 1.5, plotType: 'line' };

        if (style.plotType === 'histogram') {
          const zeroY = Math.min(plotBottom, Math.max(plotTop, valToY(0)));
          for (let i = startIndex; i <= endIndex; i++) {
            const v = arr[i];
            if (v === null || v === undefined || !Number.isFinite(v)) continue;
            const x = this.transformer.indexToScreenX(i, totalBars);
            const vy = Math.max(plotTop, valToY(v));
            if (isVolumePane) {
              const c = candles[i];
              ctx.fillStyle = c && c.close >= c.open ? theme.volumeBullColor : theme.volumeBearColor;
            } else {
              const prevV = i > 0 && arr[i - 1] !== null && arr[i - 1] !== undefined ? arr[i - 1]! : v;
              if (v >= 0) {
                ctx.fillStyle = v >= prevV ? '#26A69A' : 'rgba(38, 166, 154, 0.38)';
              } else {
                ctx.fillStyle = v <= prevV ? '#FF5252' : 'rgba(255, 82, 82, 0.38)';
              }
            }
            const barTop = Math.min(vy, zeroY);
            const barH = Math.max(1.5, Math.abs(vy - zeroY));
            ctx.fillRect(Math.round(x - histW / 2), barTop, Math.round(histW), barH);
          }
        } else {
          ctx.strokeStyle = style.color || '#D1A450';
          ctx.lineWidth = style.lineWidth || 1.5;
          ctx.beginPath();
          let started = false;
          for (let i = startIndex; i <= endIndex; i++) {
            const v = arr[i];
            if (v !== null && v !== undefined && Number.isFinite(v)) {
              const x = this.transformer.indexToScreenX(i, totalBars);
              const y = valToY(v);
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            } else {
              started = false;
            }
          }
          ctx.stroke();
        }
      }
      ctx.restore();

      // Right Y-axis min / mid / max tick labels for vertical axis adjustment
      ctx.fillStyle = theme.textColor;
      ctx.font = '10px "Chivo Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatAxisVal(maxVal, isVolumePane), width + 6, plotTop + 2);
      ctx.fillText(formatAxisVal((minVal + maxVal) / 2, isVolumePane), width + 6, (plotTop + plotBottom) / 2);
      ctx.fillText(formatAxisVal(minVal, isVolumePane), width + 6, plotBottom - 2);

      // Colored live value pills on the right Y-axis for line plots (MACD, Signal, RSI, MA)
      for (const key of plotKeys) {
        const style = ind.styles[key];
        if (!style || style.plotType === 'histogram') continue;
        const arr = ind.cachedResult.plots[key];
        const lv = arr ? arr[totalBars - 1] : null;
        if (lv === null || lv === undefined || !Number.isFinite(lv)) continue;
        const ly = Math.max(plotTop + 6, Math.min(plotBottom - 6, valToY(lv)));
        const pillColor = style.color || '#2962ff';
        ctx.fillStyle = pillColor;
        ctx.fillRect(width + 2, ly - 7, rightPriceScaleWidth - 4, 14);
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 9.5px "Chivo Mono", monospace';
        ctx.fillText(formatAxisVal(lv, isVolumePane), width + 5, ly);
      }

      ctx.restore();
    }
  }

  /**
   * Renders interactive crosshair and coordinate badge indicators on price/time scales
   */
  public renderCrosshair(
    mouseX: number | null,
    mouseY: number | null,
    candles: ICandle[]
  ): void {
    const ctx = this.overlayCtx;
    const { width, height } = this.transform;
    const { rightPriceScaleWidth, bottomTimeScaleHeight, theme } = this.settings;
    const fullChartH = height + this.subPaneTotalHeight;

    ctx.clearRect(0, 0, width + rightPriceScaleWidth, fullChartH + bottomTimeScaleHeight);
    if (mouseX === null || mouseY === null || mouseX < 0 || mouseX > width || mouseY < 0 || mouseY > fullChartH) {
      return;
    }

    ctx.save();
    ctx.strokeStyle = theme.crosshairColor;
    ctx.lineWidth = 1 / this.dpr;
    ctx.setLineDash([4, 4]);

    const cx = snapStrokeToDevicePixel(mouseX, this.dpr);
    const cy = snapStrokeToDevicePixel(mouseY, this.dpr);

    // Crosshair Lines
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, fullChartH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Price Scale Badge (Right Axis — Theme-aware Pill)
    const isDarkCanvas = Boolean(theme.isDark);
    const badgeBg = isDarkCanvas ? '#422D00' : '#F2D7A4';
    const badgeFg = isDarkCanvas ? '#F2D7A4' : '#2E1A05';

    if (mouseY <= height) {
      const cursorPrice = this.transformer.screenYToPrice(mouseY);
      const prec = this.settings.pricePrecision ?? 2;
      const priceText = cursorPrice >= 1000
        ? cursorPrice.toLocaleString('en-US', { minimumFractionDigits: prec, maximumFractionDigits: prec })
        : cursorPrice.toFixed(prec);

      const ry = Math.round(mouseY);
      ctx.fillStyle = badgeBg;
      ctx.fillRect(width, ry - 10, rightPriceScaleWidth, 20);
      ctx.fillStyle = badgeFg;
      ctx.font = '600 11px "Chivo Mono", monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(priceText, Math.round(width + 6), ry);
    }

    // Time Scale Badge (Bottom Axis)
    if (candles && candles.length > 0) {
      const barIdx = this.transformer.screenXToIndex(mouseX, candles.length);
      if (barIdx >= 0 && barIdx < candles.length) {
        const date = new Date(candles[barIdx].timestamp);
        const timeText = `${date.toLocaleDateString()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
        const badgeW = 114;
        ctx.fillStyle = badgeBg;
        ctx.fillRect(Math.round(Math.max(0, Math.min(width - badgeW, mouseX - badgeW / 2))), fullChartH, badgeW, bottomTimeScaleHeight);
        ctx.fillStyle = badgeFg;
        ctx.textAlign = 'center';
        ctx.fillText(timeText, Math.round(Math.max(badgeW / 2, Math.min(width - badgeW / 2, mouseX))), Math.round(fullChartH + bottomTimeScaleHeight / 2));
      }
    }

    ctx.restore();
  }
}
