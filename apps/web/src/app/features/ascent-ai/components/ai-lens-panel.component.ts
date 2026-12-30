import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AiAdvisorStateService } from '../services/ai-advisor-state.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';

@Component({
  selector: 'app-ai-lens-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <aside class="advisor-panel" aria-label="AscentAI Trading Advisor">
      <div class="panel-header">
        <div>
          <div class="eyebrow">ADVICE ONLY · NO AUTO-TRADES</div>
          <h3 class="title">AscentAI Advisor</h3>
        </div>
        <div class="header-actions">
          <button type="button" class="icon-btn" (click)="refresh()" title="Refresh outlook">↻</button>
          <button type="button" class="icon-btn" (click)="advisor.aiLensEnabled.set(false)" title="Close AI Lens">✕</button>
        </div>
      </div>

      <div class="tab-bar">
        <button type="button" [class.active]="activeTab() === 'scenarios'" (click)="activeTab.set('scenarios')">
          Scenarios
        </button>
        <button type="button" [class.active]="activeTab() === 'candle'" (click)="activeTab.set('candle')">
          Why Candle
        </button>
        <button type="button" [class.active]="activeTab() === 'check'" (click)="activeTab.set('check')">
          Check My Trade
        </button>
      </div>

      @if (advisor.error(); as err) {
        <div class="error-banner">{{ err }}</div>
      }

      <div class="panel-body">
        @if (activeTab() === 'scenarios') {
          @if (advisor.chartModels(); as ml) {
            <div class="context-card">
              <strong>{{ ml.symbol }} · {{ ml.timeframe }} · Approved models</strong>
              @for (label of ml.labels; track $index) { <div>{{ label }}</div> }
            </div>
          }
          @if (advisor.loadingOutlook()) {
            <div class="muted-box">Building causal market outlook...</div>
          } @else if (advisor.outlook(); as out) {
            <div class="context-card">
              <div class="context-row">
                <span class="badge" [class.bull]="out.context.htfBias === 'BULLISH'" [class.bear]="out.context.htfBias === 'BEARISH'">
                  HTF {{ out.context.htfBias }}
                </span>
                <span class="chip">{{ out.context.regime }}</span>
                <span class="chip">{{ out.context.volatilityState }}</span>
                @if (out.dataSource) {
                  <span class="chip" [class.unavailable]="out.dataSource === 'SYNTHETIC'">{{ out.dataSource }}</span>
                }
              </div>
              <p class="plain-text">{{ out.plainSummary }}</p>
              @if (out.isProvisional) {
                <div class="provisional-tag">PROVISIONAL · Forming candle included</div>
              }
            </div>

            <div class="section-label">Forward Scenarios</div>
            @for (sc of out.scenarios; track sc.id) {
              <div class="scenario-card" [class.bull-border]="sc.direction === 'BULLISH'" [class.bear-border]="sc.direction === 'BEARISH'">
                <div class="sc-head">
                  <strong>{{ sc.title }}</strong>
                  @if (sc.probability.source !== 'UNAVAILABLE' && sc.probability.probability !== null) {
                    <span class="prob-pill">
                      {{ (sc.probability.probability * 100) | number:'1.0-0' }}% · n={{ sc.probability.n }} ({{ sc.probability.source === 'ML_CHAMPION' ? 'ML' : 'Analogs' }})
                    </span>
                  } @else {
                    <span class="prob-pill unavailable">Prob: UNAVAILABLE (n={{ sc.probability.n }})</span>
                  }
                </div>
                <div class="sc-line"><strong>Trigger:</strong> {{ sc.triggerPrice }}</div>
                <div class="sc-line"><strong>Confirm:</strong> {{ sc.confirmationRule }}</div>
                <div class="sc-line">
                  <strong>Invalidation:</strong> {{ sc.invalidationPrice }} ·
                  <strong>Targets:</strong> {{ sc.targetZones.join(', ') }}
                </div>
                <div class="sc-note">{{ sc.probability.note }}</div>
              </div>
            }

            <div class="section-label">Risk Map</div>
            <div class="risk-box">
              <div>Volume: <strong>{{ out.riskMap.lowVolume ? 'Low' : 'Normal/Active' }}</strong> · Vol Spike: <strong>{{ out.riskMap.volatilitySpike ? 'Yes' : 'No' }}</strong></div>
              <div>Analogs: <strong>{{ out.analogs.note }}</strong></div>
              <div>Cone: <strong>{{ out.expectedCone.status === 'AVAILABLE' ? 'Shown on chart (p10-p90)' : (out.expectedCone.note || 'UNAVAILABLE') }}</strong></div>
            </div>
          } @else {
            <div class="muted-box">Click refresh to analyze {{ state.activeSymbol() }}.</div>
          }
        }

        @if (activeTab() === 'candle') {
          @if (advisor.selectedCandleReason(); as cr) {
            <div class="context-card">
              <div class="context-row">
                <span class="chip">{{ cr.bodyType }}</span>
                <span class="chip">{{ cr.closeLocation }}</span>
                @if (cr.isProvisional) {
                  <span class="provisional-tag">PROVISIONAL</span>
                } @else {
                  <span class="chip">CLOSED (Immutable)</span>
                }
              </div>
              <p class="plain-text">{{ cr.llmRephrase || cr.summaryText }}</p>
              <div class="sc-line"><strong>Range / ATR:</strong> {{ cr.rangeVsAtr }}x · <strong>Vol / Avg:</strong> {{ cr.volumeVsAvg !== null ? cr.volumeVsAvg + 'x' : 'N/A' }}</div>
              @if (cr.levelInteractions.length > 0) {
                <div class="sc-line"><strong>Levels:</strong> {{ cr.levelInteractions.join(', ') }}</div>
              }
              @if (cr.structureEvent) {
                <div class="sc-line"><strong>Structure:</strong> {{ cr.structureEvent }}</div>
              }
              <div class="sc-line"><strong>Suggests:</strong> {{ cr.suggests }}</div>
              <div class="sc-line"><strong>Confirms next:</strong> {{ cr.confirmsNext }}</div>
              <div class="sc-line"><strong>Invalidates:</strong> {{ cr.invalidates }}</div>
            </div>

            <div class="section-label">Recent Candles (click to inspect)</div>
            <div class="candle-list">
              @for (item of advisor.candleReasons().slice().reverse().slice(0, 12); track item.timestamp) {
                <button
                  type="button"
                  class="candle-row"
                  [class.selected]="item.timestamp === cr.timestamp"
                  (click)="advisor.selectedCandleReason.set(item)">
                  <span>{{ item.timestamp | date:'HH:mm' }}</span>
                  <span>{{ item.bodyType }}</span>
                  <span>{{ item.close | number:'1.2-2' }}</span>
                  <span>{{ item.isProvisional ? 'LIVE' : 'CLOSED' }}</span>
                </button>
              }
            </div>
          } @else {
            <div class="muted-box">Hover or click any candle on the chart, or refresh to load candle reasons.</div>
          }
        }

        @if (activeTab() === 'check') {
          <form class="thesis-form" (ngSubmit)="submitThesis()">
            <div class="form-row">
              <button type="button" class="side-btn" [class.long-active]="side === 'LONG'" (click)="side = 'LONG'">LONG</button>
              <button type="button" class="side-btn" [class.short-active]="side === 'SHORT'" (click)="side = 'SHORT'">SHORT</button>
            </div>
            <div class="grid-3">
              <label>Entry <input type="number" step="any" [(ngModel)]="entry" name="entry" required /></label>
              <label>Stop <input type="number" step="any" [(ngModel)]="stop" name="stop" required /></label>
              <label>Target <input type="number" step="any" [(ngModel)]="target" name="target" required /></label>
            </div>
            <label>
              Setup
              <select [(ngModel)]="setupTag" name="setupTag">
                <option value="SUPPORT_BOUNCE">Support Bounce</option>
                <option value="RESISTANCE_REJECT">Resistance Reject</option>
                <option value="BREAKOUT_RETEST">Breakout Retest</option>
                <option value="TREND_PULLBACK">Trend Pullback</option>
                <option value="REVERSAL">Reversal</option>
                <option value="RANGE_FADE">Range Fade</option>
                <option value="CUSTOM">Custom</option>
              </select>
            </label>
            <label>
              Your reason
              <textarea rows="2" [(ngModel)]="userReason" name="userReason" placeholder="Why does this trade make sense to you?"></textarea>
            </label>
            <button type="submit" class="primary-btn" [disabled]="advisor.checkingTrade()">
              {{ advisor.checkingTrade() ? 'Evaluating...' : 'Evaluate My Trade Idea' }}
            </button>
          </form>

          @if (advisor.thesisAssessment(); as res) {
            <div class="assessment-card">
              <div class="sc-head">
                <span class="verdict-pill" [attr.data-verdict]="res.verdict">{{ res.verdict }}</span>
                <span class="chip">Net R:R 1:{{ res.realRR.netRR }}</span>
              </div>
              <p class="plain-text">{{ res.llmExplanation || res.plainExplanation }}</p>
              <div class="sc-line"><strong>Entry Location:</strong> {{ res.entryLocation }} — {{ res.entryLocationNote }}</div>
              <div class="sc-line"><strong>Stop Quality:</strong> {{ res.stopQuality.note }}</div>
              <div class="sc-line"><strong>HTF / Regime:</strong> {{ res.htfAgreement }} / {{ res.regimeAgreement }}</div>
              <div class="section-label">What Could Go Wrong (Devil's Advocate)</div>
              <ul class="devils-list">
                @for (d of res.devilsAdvocate; track d) {
                  <li>{{ d }}</li>
                }
              </ul>
              <div class="sc-line"><strong>Proves you wrong:</strong> {{ res.exactInvalidation }}</div>
              <div class="sc-line"><strong>Wait for:</strong> {{ res.whatToWaitFor }}</div>
              <div class="disclaimer">{{ res.disclaimer }}</div>
            </div>
          }
        }
      </div>
    </aside>
  `,
  styles: [`
    .advisor-panel {
      width: 340px;
      height: 100%;
      background: #FCF9F2;
      border-left: 1px solid #E5DEC9;
      display: flex;
      flex-direction: column;
      color: #2B241A;
      font-size: 12px;
      overflow: hidden;
    }
    .panel-header {
      padding: 10px 12px;
      border-bottom: 1px solid #E5DEC9;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #F6F0E2;
    }
    .eyebrow { font-size: 9px; font-weight: 700; letter-spacing: 0.06em; color: #8C6D23; }
    .title { margin: 2px 0 0; font-size: 14px; font-weight: 700; }
    .header-actions { display: flex; gap: 4px; }
    .icon-btn {
      border: 1px solid #DDD3BC;
      background: #FFFDF8;
      border-radius: 5px;
      padding: 3px 7px;
      cursor: pointer;
      font-size: 12px;
    }
    .tab-bar {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      border-bottom: 1px solid #E5DEC9;
      background: #F9F5EB;
    }
    .tab-bar button {
      border: none;
      background: transparent;
      padding: 8px 4px;
      font-size: 11px;
      font-weight: 600;
      color: #6E6250;
      cursor: pointer;
      border-bottom: 2px solid transparent;
    }
    .tab-bar button.active {
      color: #8C6D23;
      border-bottom-color: #B5892D;
      background: #FCF9F2;
    }
    .panel-body {
      flex: 1;
      overflow-y: auto;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .context-card, .scenario-card, .risk-box, .assessment-card {
      background: #FFFFFF;
      border: 1px solid #E8E1CF;
      border-radius: 8px;
      padding: 9px 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .bull-border { border-left: 3px solid #109E6C; }
    .bear-border { border-left: 3px solid #DC4446; }
    .context-row, .sc-head { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; justify-content: space-between; }
    .badge, .chip, .prob-pill, .verdict-pill {
      font-size: 10px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 4px;
      background: #F3EDE0;
      color: #4A3F2E;
    }
    .badge.bull { background: #E3F7EF; color: #0B7A53; }
    .badge.bear { background: #FDECEC; color: #B92B2E; }
    .prob-pill.unavailable { background: #F1EFEA; color: #78716C; }
    .provisional-tag { font-size: 10px; font-weight: 700; color: #B45309; background: #FEF3C7; padding: 2px 6px; border-radius: 4px; }
    .section-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #7B6E5B; margin-top: 2px; }
    .plain-text { margin: 0; line-height: 1.45; color: #2B241A; }
    .sc-line { font-size: 11px; line-height: 1.4; color: #4A3F2E; }
    .sc-note { font-size: 10px; color: #7B6E5B; }
    .error-banner { margin: 8px 12px 0; padding: 6px 8px; background: #FDECEC; color: #B92B2E; border-radius: 6px; font-size: 11px; }
    .muted-box { padding: 14px; text-align: center; color: #7B6E5B; background: #F6F0E2; border-radius: 8px; }
    .candle-list { display: flex; flex-direction: column; gap: 4px; }
    .candle-row {
      display: grid;
      grid-template-columns: 44px 1fr 64px 48px;
      gap: 6px;
      padding: 5px 7px;
      border: 1px solid #EAE3D2;
      background: #FFFFFF;
      border-radius: 5px;
      font-size: 11px;
      text-align: left;
      cursor: pointer;
    }
    .candle-row.selected { border-color: #B5892D; background: #FDF8EC; }
    .thesis-form { display: flex; flex-direction: column; gap: 8px; }
    .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .side-btn { padding: 6px; border-radius: 6px; border: 1px solid #DDD3BC; background: #FFF; font-weight: 700; cursor: pointer; }
    .side-btn.long-active { background: #109E6C; color: #FFF; border-color: #109E6C; }
    .side-btn.short-active { background: #DC4446; color: #FFF; border-color: #DC4446; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    label { display: flex; flex-direction: column; gap: 3px; font-size: 10px; font-weight: 600; color: #6E6250; }
    input, select, textarea {
      border: 1px solid #DDD3BC;
      border-radius: 5px;
      padding: 5px 6px;
      font-size: 11px;
      background: #FFFFFF;
      color: #2B241A;
    }
    .primary-btn {
      background: #9A6E1C;
      color: #FFFFFF;
      border: none;
      border-radius: 6px;
      padding: 8px;
      font-weight: 700;
      cursor: pointer;
    }
    .primary-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .devils-list { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; font-size: 11px; }
    .disclaimer { font-size: 11px; font-weight: 700; color: #8C6D23; padding-top: 4px; border-top: 1px dashed #E5DEC9; }
    .verdict-pill[data-verdict="ALIGNED"] { background: #E3F7EF; color: #0B7A53; }
    .verdict-pill[data-verdict="CONFLICT"] { background: #FDECEC; color: #B92B2E; }
    .verdict-pill[data-verdict="PARTIALLY_ALIGNED"] { background: #FEF3C7; color: #92400E; }
  `]
})
export class AiLensPanelComponent {
  readonly advisor = inject(AiAdvisorStateService);
  readonly state = inject(WorkstationStateService);

  readonly activeTab = signal<'scenarios' | 'candle' | 'check'>('scenarios');

  side: 'LONG' | 'SHORT' = 'LONG';
  entry = 0;
  stop = 0;
  target = 0;
  setupTag = 'TREND_PULLBACK';
  userReason = '';

  constructor() {
    let initial = true;
    effect(() => {
      const symbol = this.state.activeSymbol();
      const timeframe = this.state.activeTimeframe();
      if (!initial) void this.advisor.refreshAll(symbol, timeframe);
      initial = false;
    });
    effect(() => {
      const out = this.advisor.outlook();
      if (out && this.entry === 0 && out.currentPrice > 0) {
        const atr = Math.max(0.01, out.atr14);
        this.entry = Number(out.currentPrice.toFixed(2));
        this.stop = Number((out.currentPrice - atr * 1.2).toFixed(2));
        this.target = Number((out.currentPrice + atr * 2.2).toFixed(2));
      }
    });
  }

  refresh(): void {
    void this.advisor.refreshAll(this.state.activeSymbol(), this.state.activeTimeframe());
  }

  async submitThesis(): Promise<void> {
    await this.advisor.checkTrade({
      symbol: this.state.activeSymbol(),
      timeframe: this.state.activeTimeframe(),
      side: this.side,
      entry: Number(this.entry),
      stop: Number(this.stop),
      targets: [Number(this.target)],
      setupTag: this.setupTag,
      userReason: this.userReason,
    });
  }
}
