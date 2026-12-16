import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-setup-card',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (setup(); as s) {
      <article
        class="sc-card"
        [class.bull]="isBull()"
        [class.bear]="!isBull()"
        [class.highlighted]="highlighted()"
        (mouseenter)="hovered.emit(s.symbol)"
        (mouseleave)="hovered.emit(null)">
        <div class="sc-main">
          <div class="sc-left">
            <div class="sc-head">
              <div class="sc-title">
                <span class="sc-avatar">{{ shortSym(s.symbol).slice(0, 2) }}</span>
                <div>
                  <strong>{{ shortSym(s.symbol) }}</strong>
                  <span class="sc-sector">{{ s.sector }}</span>
                </div>
              </div>
              <div class="sc-badges">
                <span class="sc-bias" [class.bull]="isBull()" [class.bear]="!isBull()">
                  {{ s.side === 'FLAT' ? (isBull() ? 'BULL' : 'BEAR') : s.side }} · {{ s.setupScore }}
                </span>
                <span class="sc-pips" title="Confluence">{{ s.agreeCount }}/{{ s.maxChecks }}</span>
              </div>
            </div>

            <div class="sc-price-row">
              <span class="sc-pct" [class.bull-txt]="s.sessionChangePct >= 0" [class.bear-txt]="s.sessionChangePct < 0">
                {{ s.sessionChangePct >= 0 ? '+' : '' }}{{ s.sessionChangePct }}%
              </span>
              <span class="sc-ltp">{{ s.lastPrice }} <small>({{ s.absChange >= 0 ? '+' : '' }}{{ s.absChange }})</small></span>
            </div>

            <div class="sc-metrics-row">
              <span>VWAP: <strong>{{ s.vwap ?? 'N/A' }}</strong></span>
              <span>POC: <strong>{{ s.poc ?? 'N/A' }}</strong></span>
              <span>Buy%: <strong>{{ s.buyPct !== null ? s.buyPct + '%' : 'N/A' }}</strong></span>
              <span>CVD: <strong>{{ s.cvd !== null ? s.cvd : 'N/A' }}</strong></span>
            </div>
          </div>

          <!-- Real Historical Trajectory + OB Zone Mini-Chart -->
          <div class="sc-chart">
            <svg class="sc-svg" viewBox="0 0 180 54" aria-hidden="true">
              @if (obRect(); as r) {
                <rect x="4" [attr.y]="r.y" width="172" [attr.height]="r.h" rx="2"
                  [attr.fill]="isBull() ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)'"
                  [attr.stroke]="isBull() ? '#10b981' : '#ef4444'" stroke-width="0.8" />
              }
              <polyline fill="none" [attr.stroke]="isBull() ? '#10b981' : '#ef4444'" stroke-width="1.5" [attr.points]="polyPoints()" />
            </svg>
            <div class="sc-levels">
              <span>S1: {{ s.support1 ?? '—' }}</span>
              <span>R1: {{ s.resistance1 ?? '—' }}</span>
              <span>R:R {{ s.riskRewardRatio ? '1:' + s.riskRewardRatio : '—' }}</span>
            </div>
          </div>
        </div>

        <!-- Bottom Action & Expand Row -->
        <div class="sc-footer">
          <span class="sc-zone-txt">
            @if (s.topOrderBlock; as ob) {
              OB [{{ ob.zoneLow }}–{{ ob.zoneHigh }}] · {{ ob.status }}
            } @else {
              No active OB within 1.5%
            }
          </span>
          <div class="sc-actions">
            <button type="button" class="sc-btn" (click)="expanded.set(!expanded())">{{ expanded() ? 'Less' : 'Details' }}</button>
            <button type="button" class="sc-btn" (click)="createAlert.emit(s)">Alert</button>
            <button type="button" class="sc-btn sc-btn-primary" (click)="openChart.emit(s.symbol)">Open Chart</button>
          </div>
        </div>

        @if (expanded()) {
          <div class="sc-details">
            <div><strong>Score Breakdown:</strong> Flow {{ s.scoreBreakdown.flowPts }} + Mom {{ s.scoreBreakdown.momentumPts }} + OB {{ s.scoreBreakdown.obPts }}</div>
            <div><strong>Levels:</strong> S2 {{ s.support2 }} · S1 {{ s.support1 }} · R1 {{ s.resistance1 }} · R2 {{ s.resistance2 }} · Inv {{ s.invalidationLevel }}</div>
            <div><strong>Data Quality:</strong> {{ s.dataQuality.provider }} · {{ s.dataQuality.isEstimatedOrderFlow ? 'Candle-derived approximation' : 'Tick-level' }} · Missing: {{ s.dataQuality.missingMetrics.join(', ') }}</div>
          </div>
        }
      </article>
    }
  `,
  styles: [`
    .sc-card { border-radius: 6px; padding: 9px; border: 1px solid var(--border-primary, rgba(255,255,255,0.1)); background: var(--glass-surface-base, rgba(255,255,255,0.03)); display: flex; flex-direction: column; gap: 6px; font-variant-numeric: tabular-nums; }
    .sc-card.bull { border-left: 3px solid #10b981; background: rgba(16,185,129,0.05); }
    .sc-card.bear { border-left: 3px solid #ef4444; background: rgba(239,68,68,0.05); }
    .sc-card.highlighted { border-color: var(--accent-brand, #d1a450); }
    .sc-main { display: grid; grid-template-columns: 1fr 175px; gap: 8px; }
    .sc-left { display: flex; flex-direction: column; gap: 4px; }
    .sc-head { display: flex; justify-content: space-between; align-items: center; }
    .sc-title { display: flex; align-items: center; gap: 6px; font-size: 12px; }
    .sc-avatar { width: 22px; height: 22px; border-radius: 4px; background: rgba(255,255,255,0.08); display: grid; place-items: center; font-size: 10px; font-weight: 700; }
    .sc-sector { display: block; font-size: 9px; opacity: 0.7; }
    .sc-badges { display: flex; align-items: center; gap: 5px; }
    .sc-bias { font-size: 10px; padding: 2px 6px; border-radius: 3px; font-weight: 700; }
    .sc-bias.bull { background: rgba(16,185,129,0.18); color: #10b981; }
    .sc-bias.bear { background: rgba(239,68,68,0.18); color: #ef4444; }
    .sc-pips { font-size: 10px; opacity: 0.75; }
    .sc-price-row { display: flex; align-items: baseline; justify-content: space-between; }
    .sc-pct { font-size: 16px; font-weight: 700; }
    .sc-ltp { font-size: 12px; font-weight: 600; }
    .sc-metrics-row { display: flex; flex-wrap: wrap; gap: 7px; font-size: 10px; opacity: 0.85; }
    .sc-chart { display: flex; flex-direction: column; justify-content: space-between; gap: 3px; }
    .sc-svg { width: 100%; height: 54px; background: rgba(0,0,0,0.18); border-radius: 4px; }
    .sc-levels { display: flex; justify-content: space-between; font-size: 9px; opacity: 0.8; }
    .sc-footer { display: flex; justify-content: space-between; align-items: center; gap: 6px; border-top: 1px solid var(--border-primary, rgba(255,255,255,0.08)); padding-top: 5px; font-size: 10px; }
    .sc-zone-txt { opacity: 0.8; }
    .sc-actions { display: flex; gap: 4px; }
    .sc-btn { padding: 2px 7px; border-radius: 3px; border: 1px solid var(--border-primary, rgba(255,255,255,0.14)); background: transparent; color: inherit; cursor: pointer; font-size: 10px; }
    .sc-btn-primary { background: var(--accent-brand, #d1a450); color: #0c0e14; border-color: transparent; font-weight: 600; }
    .sc-details { font-size: 10px; opacity: 0.85; background: rgba(0,0,0,0.2); padding: 6px; border-radius: 4px; display: flex; flex-direction: column; gap: 3px; }
    .bull-txt { color: #10b981; }
    .bear-txt { color: #ef4444; }
  `]
})
export class SetupCardComponent {
  setup = input<any>(null);
  highlighted = input<boolean>(false);

  hovered = output<string | null>();
  openChart = output<string>();
  createAlert = output<any>();

  expanded = signal<boolean>(false);

  isBull = computed(() => {
    const s = this.setup();
    return s?.side === 'BULL' || (s?.side === 'FLAT' && (s?.sessionChangePct ?? 0) >= 0);
  });

  polyPoints = computed(() => {
    const traj: Array<{ close: number }> = this.setup()?.trajectory ?? [];
    if (traj.length < 2) return '4,27 176,27';
    let min = Infinity;
    let max = -Infinity;
    for (const p of traj) {
      min = Math.min(min, p.close);
      max = Math.max(max, p.close);
    }
    const span = Math.max(max - min, 1e-8);
    return traj
      .map((p, i) => {
        const x = 4 + (i / (traj.length - 1)) * 172;
        const y = 48 - ((p.close - min) / span) * 42;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  });

  obRect = computed(() => {
    const s = this.setup();
    const ob = s?.topOrderBlock;
    const traj: Array<{ close: number }> = s?.trajectory ?? [];
    if (!ob || traj.length < 2) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const p of traj) { min = Math.min(min, p.close); max = Math.max(max, p.close); }
    const span = Math.max(max - min, 1e-8);
    const yTop = Math.max(4, Math.min(46, 48 - ((ob.zoneHigh - min) / span) * 42));
    const yBot = Math.max(6, Math.min(50, 48 - ((ob.zoneLow - min) / span) * 42));
    return { y: Math.min(yTop, yBot), h: Math.max(6, Math.abs(yBot - yTop)) };
  });

  shortSym(sym: string): string {
    return String(sym ?? '').replace(/^[^:]+:/, '');
  }
}
