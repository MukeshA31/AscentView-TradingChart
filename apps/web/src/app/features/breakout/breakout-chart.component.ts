import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { BreakoutSetupView, CandlePoint, formatCurrencyPrice } from './breakout-models';

interface CandleSvgItem {
  x: number;
  w: number;
  wickTop: number;
  wickBot: number;
  bodyTop: number;
  bodyH: number;
  bull: boolean;
  candle: CandlePoint;
  volTop: number;
  volH: number;
}

@Component({
  selector: 'app-breakout-chart',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chart-shell" [class.light-mode]="lightMode()">
      <div class="chart-legend-bar">
        <div class="legend-left">
          <span class="leg-symbol">{{ setup().symbol }} · {{ setup().timeframe }}</span>
          <span class="leg-pill leg-now">NOW {{ fmt(lastPrice()) }}</span>
          <span class="leg-pill leg-bo">ENTRY/BO {{ fmt(setup().breakoutLevel) }}</span>
          <span class="leg-pill leg-t1">T1 {{ fmt(setup().exitPlan.target1) }}</span>
          <span class="leg-pill leg-sl">SL {{ fmt(setup().exitPlan.stopLoss) }}</span>
          @if (setup().vwap !== null) {
            <span class="leg-pill leg-vwap">VWAP {{ fmt(setup().vwap!) }}</span>
          }
        </div>
        <div class="legend-right">
          @if (hoveredCandle(); as hc) {
            <span class="ohlc-hover">
              O {{ fmt(hc.open) }} · H {{ fmt(hc.high) }} · L {{ fmt(hc.low) }} · C {{ fmt(hc.close) }}
            </span>
          } @else {
            <span class="ohlc-muted">{{ visibleCandles().length }} closed bars</span>
          }
        </div>
      </div>

      @if (visibleCandles().length < 2) {
        <div class="chart-empty">Insufficient historical bars to render chart.</div>
      } @else {
        <svg
          class="candlestick-svg"
          [attr.viewBox]="'0 0 ' + svgW + ' ' + svgH"
          preserveAspectRatio="none"
          role="img"
          [attr.aria-label]="setup().symbol + ' breakout price chart'"
          (mouseleave)="hoveredCandle.set(null)">
          <!-- Horizontal gridlines & right price ticks -->
          @for (tick of priceTicks(); track tick.y) {
            <line
              x1="8"
              [attr.x2]="plotW"
              [attr.y1]="tick.y"
              [attr.y2]="tick.y"
              class="grid-line" />
            <text
              [attr.x]="plotW + 6"
              [attr.y]="tick.y + 3"
              class="axis-text">{{ fmt(tick.price) }}</text>
          }

          <!-- Opening Range Shaded Box (first 6 visible bars) -->
          @if (orBox(); as box) {
            <rect
              [attr.x]="box.x"
              [attr.y]="box.y"
              [attr.width]="box.w"
              [attr.height]="box.h"
              class="or-box" />
            <text [attr.x]="box.x + 6" [attr.y]="box.y + 12" class="or-label">OR Zone</text>
          }

          <!-- Target 2 line -->
          <line x1="8" [attr.x2]="plotW" [attr.y1]="yOf(setup().exitPlan.target2)" [attr.y2]="yOf(setup().exitPlan.target2)" class="lvl-line lvl-t2" />
          <text [attr.x]="plotW + 6" [attr.y]="yOf(setup().exitPlan.target2) + 3" class="lvl-tag lvl-tag-bull">T2 {{ fmt(setup().exitPlan.target2) }}</text>

          <!-- Target 1 line -->
          <line x1="8" [attr.x2]="plotW" [attr.y1]="yOf(setup().exitPlan.target1)" [attr.y2]="yOf(setup().exitPlan.target1)" class="lvl-line lvl-t1" />
          <rect [attr.x]="plotW + 2" [attr.y]="yOf(setup().exitPlan.target1) - 8" width="76" height="16" rx="3" class="tag-bg-bull" />
          <text [attr.x]="plotW + 6" [attr.y]="yOf(setup().exitPlan.target1) + 3" class="tag-fg-dark">T1 {{ fmt(setup().exitPlan.target1) }}</text>

          <!-- Breakout Level line -->
          <line x1="8" [attr.x2]="plotW" [attr.y1]="yOf(setup().breakoutLevel)" [attr.y2]="yOf(setup().breakoutLevel)" class="lvl-line lvl-bo" />
          <rect [attr.x]="plotW + 2" [attr.y]="yOf(setup().breakoutLevel) - 8" width="76" height="16" rx="3" class="tag-bg-gold" />
          <text [attr.x]="plotW + 6" [attr.y]="yOf(setup().breakoutLevel) + 3" class="tag-fg-dark">BO {{ fmt(setup().breakoutLevel) }}</text>

          <!-- Stop Loss line -->
          <line x1="8" [attr.x2]="plotW" [attr.y1]="yOf(setup().exitPlan.stopLoss)" [attr.y2]="yOf(setup().exitPlan.stopLoss)" class="lvl-line lvl-sl" />
          <rect [attr.x]="plotW + 2" [attr.y]="yOf(setup().exitPlan.stopLoss) - 8" width="76" height="16" rx="3" class="tag-bg-bear" />
          <text [attr.x]="plotW + 6" [attr.y]="yOf(setup().exitPlan.stopLoss) + 3" class="tag-fg-light">SL {{ fmt(setup().exitPlan.stopLoss) }}</text>

          <!-- VWAP line -->
          @if (setup().vwap !== null) {
            <line x1="8" [attr.x2]="plotW" [attr.y1]="yOf(setup().vwap!)" [attr.y2]="yOf(setup().vwap!)" class="lvl-line lvl-vwap" />
          }

          <!-- Volume bars + Candlesticks -->
          @for (item of candleItems(); track item.candle.timestamp) {
            <rect
              [attr.x]="item.x"
              [attr.y]="item.volTop"
              [attr.width]="item.w"
              [attr.height]="item.volH"
              [class]="item.bull ? 'vol-bull' : 'vol-bear'" />
            <line
              [attr.x1]="item.x + item.w / 2"
              [attr.x2]="item.x + item.w / 2"
              [attr.y1]="item.wickTop"
              [attr.y2]="item.wickBot"
              [class]="item.bull ? 'wick-bull' : 'wick-bear'" />
            <rect
              [attr.x]="item.x"
              [attr.y]="item.bodyTop"
              [attr.width]="item.w"
              [attr.height]="item.bodyH"
              rx="1"
              [class]="item.bull ? 'body-bull' : 'body-bear'"
              (mouseenter)="hoveredCandle.set(item.candle)" />
          }

          <!-- Current Price Marker -->
          <line x1="8" [attr.x2]="plotW" [attr.y1]="yOf(lastPrice())" [attr.y2]="yOf(lastPrice())" class="lvl-line lvl-last" />
          <rect [attr.x]="plotW + 2" [attr.y]="yOf(lastPrice()) - 8" width="80" height="16" rx="3" class="tag-bg-now" />
          <text [attr.x]="plotW + 6" [attr.y]="yOf(lastPrice()) + 3" class="tag-fg-light">NOW {{ fmt(lastPrice()) }}</text>
        </svg>
      }
    </div>
  `,
  styles: [`
    .chart-shell {
      display: flex;
      flex-direction: column;
      background: var(--bg-primary, #FFFDF9);
      border: 1px solid var(--border-primary, #D2C5B2);
      border-radius: 10px;
      padding: 10px 12px;
      gap: 6px;
    }
    .chart-legend-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11px;
    }
    .legend-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .leg-symbol { font-weight: 700; color: var(--av-text, #F1F5F9); font-family: 'JetBrains Mono', monospace; }
    .leg-pill {
      padding: 2px 6px;
      border-radius: 4px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 10px;
      font-weight: 600;
    }
    .leg-now { background: var(--text-primary, #2B1703); color: var(--bg-primary, #FFFDF9); }
    .leg-bo { background: rgba(217, 181, 108, 0.16); color: var(--av-gold, #D9B56C); }
    .leg-t1 { background: rgba(34, 201, 154, 0.15); color: var(--av-bull, #22C99A); }
    .leg-sl { background: rgba(241, 106, 121, 0.15); color: var(--av-bear, #F16A79); }
    .leg-vwap { background: rgba(96, 165, 250, 0.15); color: #60A5FA; }
    .ohlc-hover { font-family: 'JetBrains Mono', monospace; color: var(--av-text, #F1F5F9); }
    .ohlc-muted { color: var(--av-muted, #64748B); font-family: 'JetBrains Mono', monospace; }
    .chart-empty {
      height: 220px;
      display: grid;
      place-items: center;
      color: var(--av-muted, #64748B);
      font-size: 12px;
    }
    .candlestick-svg { width: 100%; height: 235px; display: block; overflow: visible; }
    .grid-line { stroke: var(--av-border, #253041); stroke-width: 0.7; stroke-dasharray: 2 3; opacity: 0.65; }
    .axis-text { fill: var(--av-muted, #64748B); font-size: 9.5px; font-family: 'JetBrains Mono', monospace; }
    .or-box { fill: rgba(217, 181, 108, 0.08); stroke: rgba(217, 181, 108, 0.45); stroke-dasharray: 3 3; stroke-width: 1; }
    .or-label { fill: var(--av-gold, #D9B56C); font-size: 9px; font-weight: 600; }
    .lvl-line { stroke-width: 1.15; }
    .lvl-t2 { stroke: rgba(0, 230, 118, 0.6); stroke-dasharray: 4 3; }
    .lvl-t1 { stroke: #00E676; stroke-dasharray: 4 3; }
    .lvl-bo { stroke: #FFB800; stroke-dasharray: 5 3; }
    .lvl-sl { stroke: #FF3D57; stroke-dasharray: 4 3; }
    .lvl-vwap { stroke: #38BDF8; stroke-dasharray: 2 3; opacity: 0.95; }
    .lvl-last { stroke: var(--av-text, #F1F5F9); stroke-dasharray: 2 2; opacity: 0.65; }
    .lvl-tag { font-size: 9px; font-family: 'JetBrains Mono', monospace; }
    .lvl-tag-bull { fill: #00C853; }
    .tag-bg-bull { fill: #00E676; }
    .tag-bg-gold { fill: #FFB800; }
    .tag-bg-bear { fill: #FF3D57; }
    .tag-bg-now { fill: #2B1703; }
    .tag-fg-dark { fill: #090D14; font-size: 9px; font-weight: 700; font-family: 'JetBrains Mono', monospace; }
    .tag-fg-light { fill: #FFFFFF; font-size: 9px; font-weight: 700; font-family: 'JetBrains Mono', monospace; }
    .wick-bull { stroke: #089981; stroke-width: 1.3; }
    .wick-bear { stroke: #F23645; stroke-width: 1.3; }
    .body-bull { fill: #089981; cursor: crosshair; }
    .body-bear { fill: #F23645; cursor: crosshair; }
    .vol-bull { fill: rgba(8, 153, 129, 0.32); }
    .vol-bear { fill: rgba(242, 54, 69, 0.32); }
  `]
})
export class BreakoutChartComponent {
  readonly setup = input.required<BreakoutSetupView>();
  readonly lightMode = input<boolean>(false);
  readonly replayIndex = input<number | null>(null);

  readonly hoveredCandle = signal<CandlePoint | null>(null);

  readonly svgW = 680;
  readonly svgH = 235;
  readonly plotW = 595;
  readonly padTop = 16;
  readonly priceH = 172;
  readonly volTopBase = 194;
  readonly volHMax = 34;

  readonly visibleCandles = computed(() => {
    const all = this.setup().candles ?? [];
    const slice = all.slice(-55);
    const idx = this.replayIndex();
    if (idx !== null && idx >= 0 && idx < slice.length) {
      return slice.slice(0, Math.max(2, idx + 1));
    }
    return slice;
  });

  readonly lastPrice = computed(() => {
    const vc = this.visibleCandles();
    return vc.length > 0 ? vc[vc.length - 1].close : this.setup().lastPrice;
  });

  readonly bounds = computed(() => {
    const s = this.setup();
    const vc = this.visibleCandles();
    const prices: number[] = [
      s.breakoutLevel,
      s.exitPlan.stopLoss,
      s.exitPlan.target1,
      s.exitPlan.target2
    ];
    if (s.vwap !== null) prices.push(s.vwap);
    for (const c of vc) {
      prices.push(c.high, c.low);
    }
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const pad = Math.max((max - min) * 0.08, 0.0001);
    return { min: min - pad, max: max + pad };
  });

  yOf(price: number): number {
    const { min, max } = this.bounds();
    const span = Math.max(max - min, 1e-8);
    return this.padTop + this.priceH - ((price - min) / span) * this.priceH;
  }

  readonly priceTicks = computed(() => {
    const { min, max } = this.bounds();
    const steps = 4;
    const out: Array<{ price: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const p = min + ((max - min) * i) / steps;
      out.push({ price: p, y: this.yOf(p) });
    }
    return out;
  });

  readonly orBox = computed(() => {
    const vc = this.visibleCandles();
    if (vc.length < 8) return null;
    const orSlice = vc.slice(0, 6);
    const hi = Math.max(...orSlice.map(c => c.high));
    const lo = Math.min(...orSlice.map(c => c.low));
    const y1 = this.yOf(hi);
    const y2 = this.yOf(lo);
    const step = (this.plotW - 16) / vc.length;
    return {
      x: 10,
      y: y1,
      w: Math.max(24, step * 6),
      h: Math.max(8, y2 - y1)
    };
  });

  readonly candleItems = computed<CandleSvgItem[]>(() => {
    const vc = this.visibleCandles();
    if (vc.length === 0) return [];
    const maxVol = Math.max(...vc.map(c => c.volume || 0), 1);
    const usableW = this.plotW - 18;
    const step = usableW / vc.length;
    const w = Math.max(2.5, Math.min(11, step * 0.68));

    return vc.map((c, idx) => {
      const x = 10 + idx * step + (step - w) / 2;
      const bull = c.close >= c.open;
      const yHigh = this.yOf(c.high);
      const yLow = this.yOf(c.low);
      const yOpen = this.yOf(c.open);
      const yClose = this.yOf(c.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
      const volH = Math.max(1.5, ((c.volume || 0) / maxVol) * this.volHMax);
      return {
        x,
        w,
        wickTop: yHigh,
        wickBot: yLow,
        bodyTop,
        bodyH,
        bull,
        candle: c,
        volTop: this.volTopBase + (this.volHMax - volH),
        volH
      };
    });
  });

  fmt(value: number): string {
    return formatCurrencyPrice(value, this.setup().assetClass);
  }
}
