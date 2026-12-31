import { Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { exhaustMap, timer } from 'rxjs';

interface Print {
  tradeId: string;
  tradeTimestamp: number;
  quantity: string;
  price: string;
  aggressorSide: string;
}
interface Depth {
  price: string;
  quantity: string;
  cumulative: string;
}
interface Frame {
  time: number;
  asks: Depth[];
  bids: Depth[];
  mid: string;
  spread: string;
  imbalance: number;
}
interface PanelData {
  trades?: Print[];
  status?: string;
  snapshots?: Frame[];
  gaps?: number[];
  connected?: boolean;
  profile?: {
    partial: boolean;
    poc: string;
    val: string;
    vah: string;
    levels: { price: string; total: string; delta: string; buy: string; sell: string; node: string }[];
  };
}
@Component({
  selector: 'app-flow-details',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <nav>
      <select
        aria-label="Market detail"
        [ngModel]="mode()"
        (ngModelChange)="mode.set($event); paused.set(false)"
      >
        <option value="trades">Time &amp; Sales</option>
        <option value="order-book">Depth &amp; liquidity</option>
        <option value="volume-profile">Volume profile</option>
      </select>
      <button type="button" (click)="paused.set(!paused())">{{ paused() ? 'Resume' : 'Pause' }}</button>
    </nav>
    <small>Binance Spot · {{ symbol() }} · {{ paused() ? 'Paused' : message() }}</small>
    @if (mode() === 'trades') {
      <div>
        <select aria-label="Aggressor" [ngModel]="side()" (ngModelChange)="side.set($event)">
          <option value="">All</option>
          <option>BUY</option>
          <option>SELL</option>
        </select>
        <label>
          Min qty <input type="number" min="0" step="any" [ngModel]="min()" (ngModelChange)="min.set($event)"
        /></label>
      </div>
      <small>Latest 40 aggregates · bold ≥ 10× minimum</small>
      <table>
        <thead>
          <tr>
            <th>UTC</th>
            <th>Side</th>
            <th>Price</th>
            <th>Qty</th>
            <th>USDT</th>
          </tr>
        </thead>
        <tbody>
          @for (t of prints(); track t.tradeId) {
            <tr [class.large]="min() > 0 && +t.quantity >= min() * 10">
              <td>{{ t.tradeTimestamp | date: 'HH:mm:ss' : 'UTC' }}</td>
              <td>{{ t.aggressorSide }}</td>
              <td>{{ +t.price }}</td>
              <td>{{ +t.quantity }}</td>
              <td>{{ +t.price * +t.quantity | number: '1.2-2' }}</td>
            </tr>
          }
        </tbody>
      </table>
    }
    @if (mode() === 'order-book') {
      @if (latest(); as f) {
        <p>
          Resting · mid {{ f.mid }} · spread {{ f.spread }} · imbalance {{ f.imbalance | percent: '1.1-1' }}
        </p>
        <canvas #heat width="360" height="120" aria-label="Resting liquidity by price over time"></canvas>
        <small
          >Bid teal · ask amber · high to low price<br />
          {{ data()?.snapshots?.[0]?.time | date: 'HH:mm:ss' : 'UTC' }} –
          {{ f.time | date: 'HH:mm:ss' : 'UTC' }} UTC · {{ data()?.gaps?.length }} recent resets</small
        >
        <table>
          <thead>
            <tr>
              <th>Bid Σ</th>
              <th>Qty</th>
              <th>Bid</th>
              <th>Ask</th>
              <th>Qty</th>
              <th>Ask Σ</th>
            </tr>
          </thead>
          <tbody>
            @for (b of f.bids; track b.price; let i = $index) {
              <tr>
                <td>{{ b.cumulative }}</td>
                <td>{{ b.quantity }}</td>
                <td>{{ b.price }}</td>
                <td>{{ f.asks[i]?.price }}</td>
                <td>{{ f.asks[i]?.quantity }}</td>
                <td>{{ f.asks[i]?.cumulative }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
    }
    @if (mode() === 'volume-profile') {
      <label
        >Value area %
        <input type="number" min="1" max="100" [ngModel]="area()" (ngModelChange)="area.set($event)"
      /></label>
      @if (data()?.profile; as p) {
        <p>
          Latest ≤150 bars · {{ p.partial ? 'Partial' : 'Closed' }}<br />VAL {{ p.val }} · POC {{ p.poc }} ·
          VAH {{ p.vah }}
        </p>
        <small>Largest 60 levels by volume</small>
        <table>
          <thead>
            <tr>
              <th>Price</th>
              <th>Sell</th>
              <th>Buy</th>
              <th>Volume</th>
              <th>Δ</th>
              <th>Node</th>
            </tr>
          </thead>
          <tbody>
            @for (l of levels(); track l.price) {
              <tr [class.large]="l.price === p.poc">
                <td>{{ l.price }}</td>
                <td>{{ l.sell }}</td>
                <td>{{ l.buy }}</td>
                <td>{{ l.total }}</td>
                <td>{{ l.delta }}</td>
                <td>{{ l.node }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
        position: absolute;
        bottom: 105%;
        left: 0;
        width: min(410px, 98%);
        max-height: 48vh;
        overflow: auto;
        background: var(--bg-secondary);
        border: 1px solid var(--border-primary);
        border-radius: 6px;
        padding: 10px;
        pointer-events: auto;
      }
      nav {
        display: flex;
        justify-content: space-between;
      }
      select,
      input,
      button {
        background: var(--bg-primary);
        color: inherit;
        border: 1px solid var(--border-primary);
        padding: 5px;
      }
      input {
        width: 75px;
      }
      table {
        width: 100%;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .large {
        font-weight: bold;
        color: var(--accent-primary, var(--text-primary));
      }
      small {
        display: block;
        font-size: 12px;
        margin: 5px 0;
      }
      canvas {
        background: #101c26;
        width: 100%;
      }
    `,
  ],
})
export class FlowDetailsComponent {
  symbol = input.required<string>();
  timeframe = input.required<string>();
  ticks = input.required<number>();
  mode = signal('trades');
  side = signal('');
  area = signal(70);
  min = signal(0);
  paused = signal(false);
  data = signal<PanelData | null>(null);
  message = signal('');
  heat = viewChild<ElementRef<HTMLCanvasElement>>('heat');
  prints = computed(() =>
    (this.data()?.trades ?? [])
      .filter((t) => +t.quantity >= this.min() && (!this.side() || t.aggressorSide === this.side()))
      .slice(-40)
      .reverse(),
  );
  levels = computed(() =>
    [...(this.data()?.profile?.levels ?? [])].sort((a, b) => +b.total - Number(a.total)).slice(0, 60),
  );
  latest = computed(() => this.data()?.snapshots?.at(-1));
  private http = inject(HttpClient);
  constructor() {
    effect(() => {
      this.symbol();
      this.timeframe();
      this.mode();
      this.ticks();
      this.area();
      this.data.set(null);
    });
    effect((cleanup) => {
      if (this.paused()) return;
      const mode = this.mode();
      const params = {
        symbol: this.symbol(),
        timeframe: this.timeframe(),
        ticks: this.ticks(),
        area: this.area(),
      };
      this.message.set('Connecting…');
      const sub = timer(0, mode === 'volume-profile' ? 3000 : 1000)
        .pipe(exhaustMap(() => this.http.get<PanelData>('/api/v1/order-flow/' + mode, { params })))
        .subscribe({
          next: (d) => {
            this.data.set(d);
            this.message.set(d.status ?? (d.connected ? 'Streaming' : 'Waiting for synchronized depth'));
          },
          error: () => {
            this.data.set(null);
            this.message.set('Unavailable');
          },
        });
      cleanup(() => sub.unsubscribe());
    });
    effect(() => {
      const ctx = this.heat()?.nativeElement.getContext('2d');
      const frames = this.data()?.snapshots;
      if (!ctx || !frames?.length) return;
      ctx.clearRect(0, 0, 360, 120);
      const all = frames.flatMap((f) => [...f.bids, ...f.asks]);
      const hi = Math.max(...all.map((l) => +l.price)),
        lo = Math.min(...all.map((l) => +l.price));
      const max = Math.max(...all.map((l) => +l.quantity));
      const start = frames[0].time,
        span = Math.max(1000, frames.at(-1)!.time - start + 1000);
      for (const f of frames)
        for (const side of ['asks', 'bids'] as const) {
          ctx.fillStyle = side === 'asks' ? '#ffb958' : '#3cdec5';
          for (const l of f[side]) {
            ctx.globalAlpha = Math.sqrt(+l.quantity / max);
            ctx.fillRect(
              ((f.time - start) * 360) / span,
              ((hi - Number(l.price)) * 118) / (hi - lo),
              360000 / span,
              2,
            );
          }
        }
    });
  }
}
