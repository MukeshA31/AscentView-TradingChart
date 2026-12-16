import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnChanges,
  ViewChild,
  input,
  output
} from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-market-flow-map',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mfm-wrap">
      <div class="mfm-header">
        <span class="mfm-title">MARKET FLOW TRAJECTORIES</span>
        <span class="mfm-counts">
          <span class="bull-txt">▲ {{ bullishCount() }}</span>
          <span class="bear-txt">▼ {{ bearishCount() }}</span>
        </span>
      </div>

      <div class="mfm-canvas-box">
        <canvas
          #flowCanvas
          class="mfm-canvas"
          (mousemove)="onMouseMove($event)"
          (mouseleave)="hoveredSymbol.emit(null)"
          (click)="onCanvasClick()"></canvas>

        @if (tooltip(); as tt) {
          <div class="mfm-tooltip" [style.left.px]="tt.x" [style.top.px]="tt.y">
            <div class="tt-sym">{{ tt.symbol }} · {{ tt.sector }}</div>
            <div class="tt-row">Price: {{ tt.lastPrice }} ({{ tt.sessionChangePct >= 0 ? '+' : '' }}{{ tt.sessionChangePct }}%)</div>
            <div class="tt-row">Flow: {{ tt.strengthScore }} · Setup: {{ tt.setupScore }}</div>
          </div>
        }
      </div>

      <!-- Compact Sector Flow Pills -->
      <div class="mfm-sectors" aria-label="Sector Flow">
        @for (s of sectors().slice(0, 10); track s.sector) {
          <button
            type="button"
            class="sec-chip"
            [class.active]="selectedSector() === s.sector"
            (click)="sectorClicked.emit(selectedSector() === s.sector ? 'ALL' : s.sector)">
            <span class="sec-name">{{ s.sector }}</span>
            <span [class.bull-txt]="s.avgChangePct >= 0" [class.bear-txt]="s.avgChangePct < 0">
              {{ s.avgChangePct >= 0 ? '+' : '' }}{{ s.avgChangePct }}%
            </span>
          </button>
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .mfm-wrap { display: flex; flex-direction: column; height: 100%; gap: 6px; padding: 8px; background: var(--glass-surface-base, rgba(15,23,42,0.5)); border: 1px solid var(--border-primary, rgba(255,255,255,0.08)); border-radius: 6px; }
    .mfm-header { display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 600; }
    .mfm-title { letter-spacing: 0.04em; opacity: 0.85; }
    .mfm-counts { display: flex; gap: 10px; font-variant-numeric: tabular-nums; }
    .mfm-canvas-box { position: relative; flex: 1; min-height: 220px; width: 100%; }
    .mfm-canvas { width: 100%; height: 100%; display: block; cursor: crosshair; }
    .mfm-tooltip { position: absolute; pointer-events: none; z-index: 10; background: rgba(12,14,20,0.92); color: #f8fafc; border: 1px solid rgba(255,255,255,0.16); border-radius: 4px; padding: 6px 8px; font-size: 11px; white-space: nowrap; }
    .tt-sym { font-weight: 700; margin-bottom: 2px; }
    .tt-row { opacity: 0.85; font-variant-numeric: tabular-nums; }
    .mfm-sectors { display: flex; flex-wrap: wrap; gap: 4px; max-height: 68px; overflow-y: auto; }
    .sec-chip { display: flex; gap: 5px; align-items: center; padding: 2px 7px; border-radius: 3px; border: 1px solid var(--border-primary, rgba(255,255,255,0.1)); background: rgba(255,255,255,0.03); color: inherit; font-size: 10px; cursor: pointer; }
    .sec-chip.active { border-color: var(--accent-brand, #d1a450); background: rgba(209,164,80,0.16); font-weight: 600; }
    .bull-txt { color: #10b981; }
    .bear-txt { color: #ef4444; }
  `]
})
export class MarketFlowMapComponent implements AfterViewInit, OnChanges {
  @ViewChild('flowCanvas') canvasRef?: ElementRef<HTMLCanvasElement>;

  instruments = input<any[]>([]);
  sectors = input<any[]>([]);
  selectedSector = input<string>('ALL');
  activeHoverSymbol = input<string | null>(null);
  bullishCount = input<number>(0);
  bearishCount = input<number>(0);

  hoveredSymbol = output<string | null>();
  symbolSelected = output<string>();
  sectorClicked = output<string>();

  private lastEndpoints: Array<{ symbol: string; x: number; y: number; inst: any }> = [];
  tooltip = input<{ x: number; y: number; symbol: string; sector: string; lastPrice: number; sessionChangePct: number; strengthScore: number; setupScore: number } | null>(null);
  private localTooltip: any = null;

  ngAfterViewInit(): void {
    this.draw();
  }

  ngOnChanges(): void {
    this.draw();
  }

  private draw(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const midY = h / 2;
    ctx.clearRect(0, 0, w, h);

    // Zero-change baseline
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    const list = this.instruments();
    if (list.length === 0) return;

    let maxAbsPct = 1;
    for (const inst of list) {
      for (const pt of inst.trajectory ?? []) {
        maxAbsPct = Math.max(maxAbsPct, Math.abs(pt.pct ?? 0));
      }
    }

    const hoverSym = this.activeHoverSymbol();
    const endpoints: Array<{ symbol: string; x: number; y: number; inst: any }> = [];
    const padR = 22;
    const plotW = Math.max(40, w - padR);

    for (const inst of list) {
      const traj: Array<{ pct: number }> = inst.trajectory ?? [];
      if (traj.length < 2) continue;

      const isHovered = hoverSym === inst.symbol;
      const dimmed = hoverSym !== null && !isHovered;
      const isBull = (inst.sessionChangePct ?? 0) >= 0;

      ctx.strokeStyle = isBull
        ? dimmed ? 'rgba(16,185,129,0.12)' : isHovered ? '#34d399' : 'rgba(16,185,129,0.45)'
        : dimmed ? 'rgba(239,68,68,0.12)' : isHovered ? '#f87171' : 'rgba(239,68,68,0.45)';
      ctx.lineWidth = isHovered ? 2.2 : 1.1;

      ctx.beginPath();
      let endX = plotW;
      let endY = midY;
      for (let i = 0; i < traj.length; i++) {
        const x = (i / (traj.length - 1)) * plotW;
        const norm = Math.max(-1, Math.min(1, (traj[i].pct ?? 0) / maxAbsPct));
        const y = midY - norm * (midY - 14);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        if (i === traj.length - 1) { endX = x; endY = y; }
      }
      ctx.stroke();

      // Endpoint dot
      ctx.fillStyle = isBull ? '#10b981' : '#ef4444';
      ctx.beginPath();
      ctx.arc(endX, endY, isHovered ? 4 : 2.2, 0, Math.PI * 2);
      ctx.fill();

      endpoints.push({ symbol: inst.symbol, x: endX, y: endY, inst });
    }

    this.lastEndpoints = endpoints;
  }

  onMouseMove(ev: MouseEvent): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || this.lastEndpoints.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;

    let closest: { symbol: string; dist: number; inst: any } | null = null;
    for (const ep of this.lastEndpoints) {
      const d = Math.hypot(ep.x - mx, ep.y - my);
      if (d < 28 && (!closest || d < closest.dist)) {
        closest = { symbol: ep.symbol, dist: d, inst: ep.inst };
      }
    }
    this.hoveredSymbol.emit(closest ? closest.symbol : null);
    this.localTooltip = closest ? closest.inst : null;
  }

  onCanvasClick(): void {
    if (this.localTooltip?.symbol) {
      this.symbolSelected.emit(this.localTooltip.symbol);
    }
  }
}
