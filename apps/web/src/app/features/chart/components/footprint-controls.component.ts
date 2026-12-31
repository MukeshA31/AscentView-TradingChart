import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { exhaustMap, switchMap, timer } from 'rxjs';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { SubscriptionStateService } from '../../subscription/services/subscription-state.service';
import { defaults, FlowResponse, FlowStyle } from '../engine/footprint';
import { FlowDetailsComponent } from './flow-details.component';

@Component({
  selector: 'app-footprint-controls',
  standalone: true,
  imports: [FormsModule, FlowDetailsComponent],
  template: ` <div class="line">
      <span class="fp-symbol-badge" title="Active Footprint Symbol">{{ symbol() }}</span>
      <button type="button" (click)="dialog.showModal()">Footprint settings</button>
      @if (active() && !replay() && !cursor()) {
        <button type="button" [attr.aria-expanded]="details()" (click)="details.set(!details())">
          Market detail
        </button>
        @if (details()) {
          <app-flow-details [symbol]="symbol()" [timeframe]="timeframe()" [ticks]="appliedTicks()" />
        }
      }
      @if (cursor()) {
        <button type="button" aria-label="Previous second" (click)="step(-1)">−1s</button>
        <button type="button" (click)="playing.set(!playing())">{{ playing() ? 'Pause' : 'Play' }}</button>
        <button type="button" aria-label="Next second" (click)="step(1)">+1s</button>
        <button type="button" (click)="playing.set(false); cursor.set(0); date = ''">Exit</button>
      }
      <span role="status">{{ status() }}</span>
    </div>
    @if (hint() && !details()) {
      <div class="hint">{{ hint() }}</div>
    }
    <dialog #dialog aria-label="Footprint settings">
      <form (ngSubmit)="save(); dialog.close()" ngNativeValidate>
        <strong>Footprint · {{ symbol() }} · base volume</strong>
        <label
          >Replay cutoff (local)<input type="datetime-local" name="date" step="1" [(ngModel)]="date"
        /></label>
        <label
          >Seconds per step<input type="number" name="speed" min="1" max="3600" required [(ngModel)]="speed"
        /></label>
        <label
          >Ticks per level (0 auto)
          <input
            type="number"
            name="ticks"
            min="0"
            max="100000"
            required
            list="groups"
            [(ngModel)]="draft.ticks"
          />
          <datalist id="groups">
            @for (n of [0, 1, 2, 5, 10, 50, 100]; track n) {
              <option [value]="n"></option>
            }
          </datalist>
        </label>
        <label
          >Minimum volume<input
            name="minimum"
            type="number"
            min="0"
            step="any"
            required
            [(ngModel)]="draft.minimum"
        /></label>
        <label
          >Decimals<input
            name="precision"
            type="number"
            min="0"
            max="8"
            required
            [(ngModel)]="draft.precision"
        /></label>
        <label
          >Font size<input type="number" name="font" min="11" max="20" required [(ngModel)]="draft.font"
        /></label>
        <label
          >Cell opacity<input type="range" name="opacity" min="0" max="100" [(ngModel)]="draft.opacity"
        /></label>
        <label>Buy<input type="color" name="buy" [(ngModel)]="draft.buy" /></label>
        <label>Sell<input type="color" name="sell" [(ngModel)]="draft.sell" /></label>
        <label>POC color<input type="color" name="highlight" [(ngModel)]="draft.highlight" /></label>
        <label>Highlight POC<input type="checkbox" name="poc" [(ngModel)]="draft.poc" /></label>
        <label
          >Imbalances · closed bars<input type="checkbox" name="imbalance" [(ngModel)]="draft.imbalance"
        /></label>
        @if (draft.imbalance) {
          <label
            >Ratio (%)<input
              type="number"
              name="percent"
              min="101"
              max="10000"
              required
              [(ngModel)]="draft.percent"
          /></label>
          <label
            >Stack levels<input
              type="number"
              name="stack"
              min="2"
              max="100"
              required
              [(ngModel)]="draft.stack"
          /></label>
          <label
            >Min dominant<input
              type="number"
              name="dominant"
              min="0"
              step="any"
              required
              [(ngModel)]="draft.dominant"
          /></label>
          <label
            >Min opposite<input
              type="number"
              name="opposing"
              min="0"
              step="any"
              required
              [(ngModel)]="draft.opposing"
          /></label>
        }
        <label>Summary<input type="checkbox" name="summary" [(ngModel)]="draft.summary" /></label>
        <label>Volume Delta<input type="checkbox" name="delta" [(ngModel)]="draft.delta" /></label>
        <label>CVD line<input type="checkbox" name="cvd" [(ngModel)]="draft.cvd" /></label>
        <label
          >CVD reset
          <select name="reset" [(ngModel)]="draft.reset">
            <option value="continuous">Available history</option>
            <option value="daily">Daily UTC</option>
            <option value="session">Spot session UTC</option>
            <option value="weekly">Monday UTC</option>
            <option value="anchor">Custom</option>
          </select>
        </label>
        @if (draft.reset === 'anchor') {
          <label
            >Anchor (local)<input name="anchor" type="datetime-local" required [(ngModel)]="draft.anchor"
          /></label>
        }
        <button type="submit">Apply</button>
        <button type="button" (click)="cancel(); dialog.close()">Cancel</button>
      </form>
    </dialog>`,
  styles: [
    `
      :host {
        position: absolute;
        z-index: 12;
        left: 8px;
        right: 8px;
        bottom: 30px;
        pointer-events: none;
        font: 12px/1.4 var(--font-mono, monospace);
        color: var(--text-primary);
      }
      .line,
      .hint {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        background: var(--bg-secondary);
        width: fit-content;
        padding: 3px 6px;
        border-radius: 4px;
      }
      .hint {
        position: absolute;
        bottom: 110%;
        max-width: 90%;
      }
      button,
      dialog {
        pointer-events: auto;
      }
      dialog,
      button,
      input,
      select {
        background: var(--bg-secondary);
        color: inherit;
        border: 1px solid var(--border-primary);
        border-radius: 5px;
        padding: 5px;
      }
      button {
        cursor: pointer;
      }
      dialog {
        color: var(--text-primary);
        width: min(330px, 90vw);
        max-height: 80vh;
        padding: 16px;
      }
      dialog::backdrop {
        background: #0006;
      }
      label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin: 6px 0;
      }
      input[type='number'] {
        width: 92px;
      }
      @media (pointer: coarse) {
        button,
        label {
          min-height: 44px;
        }
      }
    `,
  ],
})
export class FootprintControlsComponent {
  symbol = input.required<string>();
  timeframe = input.required<string>();
  scope = input.required<string>();
  hint = input('');
  replay = input(false);
  series = output<{ data: FlowResponse | null; style: FlowStyle }>();
  style = signal({ ...defaults });
  draft = { ...defaults };
  status = signal('');
  active = signal(false);
  details = signal(false);
  appliedTicks = signal(10);
  date = '';
  speed = 1;
  cursor = signal(0);
  playing = signal(false);
  step(seconds: number) {
    this.playing.set(false);
    this.cursor.update((t) => Math.min(Date.now(), t + seconds * 1000));
  }
  private http = inject(HttpClient);
  private auth = inject(AuthStateService);
  private account = inject(SubscriptionStateService);
  private key = '';

  constructor() {
    effect(() => {
      this.key = 'ascentview.flow.' + (this.account.currentUser()?.id ?? 'guest') + '.' + this.scope();
      let saved;
      try {
        saved = JSON.parse(localStorage.getItem(this.key) || '{}');
      } catch {}
      this.draft = { ...defaults, ...saved };
      this.style.set({ ...this.draft });
    });
    effect((cleanup) => {
      const symbol = this.symbol(),
        timeframe = this.timeframe(),
        style = this.style();
      const at = this.cursor();
      this.active.set(false);
      this.details.set(false);
      const emit = (data: FlowResponse | null) => untracked(() => this.series.emit({ data, style }));
      emit(null);
      if (this.replay()) {
        this.status.set('Live footprints paused during replay');
        return;
      }
      if (!this.auth.accessToken()) {
        this.status.set('Sign in to access executed trades');
        return;
      }
      if (at) {
        this.status.set('Reconstructing retained trades…');
        const sub = this.http
          .get<FlowResponse>('/api/v1/order-flow/replay', {
            params: { symbol, timeframe, ticks: style.ticks || 10, at },
          })
          .subscribe({
            next: (data) => {
              emit(data);
              this.status.set(
                'Binance Spot · Replay ' +
                  new Date(at).toISOString() +
                  ' · ' +
                  (data.bars.length
                    ? 'Partial · CVD from ' + new Date(data.first!).toISOString()
                    : 'Missing trades'),
              );
            },
            error: (err) => {
              this.playing.set(false);
              this.status.set(
                err.status === 403 ? 'Replay access unavailable' : 'Replay unavailable for this selection',
              );
            },
          });
        cleanup(() => sub.unsubscribe());
        return;
      }
      this.status.set('Checking trade coverage…');
      const url = '/api/v1/order-flow/';
      let ticks = style.ticks || 10;
      const sub = this.http
        .get<{ footprint: boolean; enabled: boolean; tick: string }>(url + 'capabilities', {
          params: { symbol },
        })
        .pipe(
          switchMap((cap) => {
            if (!cap.footprint || !cap.enabled) {
              this.status.set(
                !cap.footprint ? 'Executed trades unavailable for ' + symbol : 'Trade distribution disabled',
              );
              return [];
            }
            return timer(0, 2000).pipe(
              exhaustMap(() =>
                this.http.get<FlowResponse>(url + 'footprint', {
                  params: {
                    symbol,
                    timeframe,
                    ticks,
                    reset: style.reset,
                    percent: style.percent,
                    stack: style.stack,
                    dominant: style.dominant.toFixed(8),
                    opposing: style.opposing.toFixed(8),
                    ...(style.reset === 'anchor' ? { anchor: Date.parse(style.anchor) } : {}),
                  },
                }),
              ),
            );
          }),
        )
        .subscribe({
          next: (data) => {
            this.appliedTicks.set(ticks);
            this.active.set(true);
            const last = data.bars.at(-1);
            const first = data.first
              ? new Date(Math.max(data.first, style.reset === 'anchor' ? Date.parse(style.anchor) : 0))
                  .toISOString()
                  .slice(0, 19) + 'Z'
              : '—';
            this.status.set(
              [
                'Binance Spot',
                data.status,
                data.gap ? 'GAP' : last?.coverage || 'Waiting for trades',
                ticks + ' ticks',
                'CVD ' + style.reset + ' · history from ' + first,
                last ? (last.cvdPartial ? '~ ' : '') + last.cumulativeDelta : '',
                data.persistence,
              ].join(' · '),
            );
            emit(data);
            if (!style.ticks && last) {
              const recent = data.bars.slice(-8);
              const range = Math.max(...recent.map((b) => +b.high)) - Math.min(...recent.map((b) => +b.low));
              const auto = Math.min(100000, Math.max(1, Math.ceil(range / (+last.bucketSize / ticks) / 18)));
              if (auto > ticks * 1.4 || auto < ticks * 0.65) ticks = auto;
            }
          },
          error: (e: HttpErrorResponse) => {
            this.active.set(false);
            emit(null);
            this.status.set(
              e.error?.error ||
                (e.status === 400 ? 'Check timeframe and CVD reset' : 'Trade feed unavailable'),
            );
          },
        });
      cleanup(() => sub.unsubscribe());
    });
    effect((cleanup) => {
      if (!this.playing() || this.replay() || !this.auth.isAuthenticated()) return;
      const id = setInterval(() => {
        const next = this.cursor() + this.speed * 1000;
        if (next > Date.now()) this.playing.set(false);
        else this.cursor.set(next);
      }, 1000);
      cleanup(() => clearInterval(id));
    });
  }
  cancel() {
    this.draft = { ...this.style() };
  }
  save() {
    this.playing.set(false);
    this.cursor.set(this.date ? Date.parse(this.date) : 0);
    this.style.set({ ...this.draft });
    try {
      localStorage.setItem(this.key, JSON.stringify(this.draft));
    } catch {
      this.status.set('Settings storage unavailable');
    }
  }
}
