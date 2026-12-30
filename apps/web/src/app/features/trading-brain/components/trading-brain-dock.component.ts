import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TradingBrainStateService } from '../services/trading-brain-state.service';
import { PaperTradingStateService } from '../../paper-trading/services/paper-trading-state.service';
import { DetectedChartPattern, TrailingSlMode } from '../trading-brain.models';
import {
  OPTIONS_STRATEGIES,
  OptionsBias,
  IvRegime,
  OptionsStrategyId,
  computeOptionsPayoff,
  recommendStrategies,
} from '../options-payoff';

type TbSection = 'patterns' | 'plan' | 'brain' | 'options';

@Component({
  selector: 'app-trading-brain-dock',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="tb-root">
      <!-- Live Confluence Header -->
      @if (tb.analysis(); as a) {
        <div class="tb-hero" [class.bull]="a.bias === 'BULLISH'" [class.bear]="a.bias === 'BEARISH'">
          <div class="tb-hero-top">
            <div class="tb-bias-wrap">
              <span class="tb-live-dot" title="Live evaluation"></span>
              <span class="tb-bias-badge" [class.bull]="a.bias === 'BULLISH'" [class.bear]="a.bias === 'BEARISH'">
                {{ a.bias }}
              </span>
              <span class="tb-score">{{ a.confluenceScore }}<small>/100</small></span>
            </div>
            <span class="tb-clock">{{ a.session.istTime }}</span>
          </div>
          <div class="tb-score-track">
            <div class="tb-score-fill" [class.bull]="a.bias === 'BULLISH'" [class.bear]="a.bias === 'BEARISH'" [style.width.%]="a.confluenceScore"></div>
          </div>
          <div class="tb-narrative">{{ a.narrative }}</div>
          <div class="tb-session-line">
            <span>{{ a.session.name }}</span>
            <span>ATR {{ a.atr14 }}</span>
          </div>
        </div>

        <!-- Compact Inner Tabs -->
        <div class="tb-tabs" role="tablist">
          <button type="button" class="tb-tab" [class.active]="section() === 'patterns'" (click)="section.set('patterns')">
            Patterns &amp; S/R ({{ a.chartPatterns.length }})
          </button>
          <button type="button" class="tb-tab" [class.active]="section() === 'plan'" (click)="section.set('plan')">
            Entry &amp; Trail SL
          </button>
          <button type="button" class="tb-tab" [class.active]="section() === 'brain'" (click)="section.set('brain')">
            Vault
          </button>
          <button type="button" class="tb-tab" [class.active]="section() === 'options'" (click)="section.set('options')">
            Options Lab
          </button>
        </div>

        <!-- ── TAB 1: CHART PATTERNS ("Add to chart") + 1D/2D MAIN/SUB S/R ── -->
        @if (section() === 'patterns') {
          <!-- 1D / 2D Windowed Main & Sub-Main Support & Resistance -->
          <div class="tb-card">
            <div class="tb-card-head">
              <span class="tb-card-title">Support &amp; Resistance Areas</span>
              <button
                type="button"
                class="tb-chip-btn"
                [class.active]="tb.showSrZones()"
                (click)="tb.toggleSrZones()">
                {{ tb.showSrZones() ? 'Shown' : 'Hidden' }}
              </button>
            </div>
            <div class="tb-sr-controls">
              <div class="tb-seg">
                <button type="button" [class.active]="tb.srWindowDays() === 1" (click)="tb.setSrWindowDays(1)">1 Day</button>
                <button type="button" [class.active]="tb.srWindowDays() === 2" (click)="tb.setSrWindowDays(2)">2 Days</button>
              </div>
              <label class="tb-chk">
                <input type="checkbox" [checked]="tb.showMainSr()" (change)="tb.toggleMainSr()" />
                Main
              </label>
              <label class="tb-chk">
                <input type="checkbox" [checked]="tb.showSubSr()" (change)="tb.toggleSubSr()" />
                Sub
              </label>
            </div>
            @if (a.srAnalysis.isHigherTimeframeNote) {
              <div class="tb-note">{{ a.srAnalysis.isHigherTimeframeNote }}</div>
            }
            @if (a.srAnalysis.zones.length > 0) {
              <div class="tb-sr-list">
                @for (z of a.srAnalysis.zones; track z.id) {
                  <div class="tb-sr-row" [class.res]="z.kind === 'RESISTANCE'" [class.sup]="z.kind === 'SUPPORT'" [class.main]="z.tier === 'MAIN'">
                    <span class="tb-sr-tag">{{ z.label }}</span>
                    <span class="tb-sr-range">{{ z.bottom }} – {{ z.top }}</span>
                    <span class="tb-sr-meta">{{ z.touches }}t · {{ z.strength }}%</span>
                  </div>
                }
              </div>
            } @else {
              <div class="tb-empty-sm">No clustered S/R zones in current window.</div>
            }
          </div>

          <!-- Geometric Chart Patterns (NOT candlestick patterns) -->
          <div class="tb-card">
            <div class="tb-card-head">
              <span class="tb-card-title">Chart Patterns (Structure)</span>
              <div class="tb-head-actions">
                <button type="button" class="tb-chip-btn" (click)="tb.recomputeAnalysis()">Scan</button>
                @if (tb.addedPatterns().length > 0) {
                  <button type="button" class="tb-chip-btn warn" (click)="tb.clearAllPatterns()">
                    Clear ({{ tb.addedPatterns().length }})
                  </button>
                }
              </div>
            </div>

            @if (a.chartPatterns.length === 0) {
              <div class="tb-empty-sm">
                No classic chart pattern (H&amp;S, Double Top/Bottom, Triangle, Wedge, Flag, Rectangle) detected in current view. Try switching timeframe (e.g. 5m, 15m, 1h, D).
              </div>
            } @else {
              <div class="tb-pat-list">
                @for (p of a.chartPatterns; track p.id) {
                  <div class="tb-pat-card" [class.bull]="p.bias === 'BULLISH'" [class.bear]="p.bias === 'BEARISH'">
                    <div class="tb-pat-top">
                      <span class="tb-pat-name">{{ p.name }}</span>
                      <span class="tb-status-pill" [class.confirmed]="p.status === 'CONFIRMED'">
                        {{ p.status }} · {{ p.confidence }}%
                      </span>
                    </div>
                    <div class="tb-pat-desc">{{ p.description }}</div>
                    <div class="tb-pat-levels">
                      <span>Brk <strong>{{ p.breakoutLevel }}</strong></span>
                      <span>SL <strong>{{ p.invalidationLevel }}</strong></span>
                      <span>TP1 <strong>{{ p.targetPrice1 }}</strong></span>
                      <span>TP2 <strong>{{ p.targetPrice2 }}</strong></span>
                    </div>
                    <div class="tb-pat-actions">
                      <button
                        type="button"
                        class="tb-btn"
                        [class.primary]="!isPatternAdded(p)"
                        [class.active-remove]="isPatternAdded(p)"
                        (click)="tb.togglePatternOnChart(p)">
                        {{ isPatternAdded(p) ? '✓ On Chart (Remove)' : '+ Add to Chart' }}
                      </button>
                      <button
                        type="button"
                        class="tb-btn"
                        (click)="usePatternPlan(p)">
                        Set Entry / SL / TP
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Optional ICT Overlay Toggle -->
          <div class="tb-card tb-row-card">
            <div>
              <div class="tb-card-title">ICT Overlays (OB / FVG / OTE 70.5%)</div>
              <div class="tb-sub">{{ a.orderBlocks.length }} OB · {{ a.fvgs.length }} FVG · Zone: {{ a.dealingRange?.zone || '—' }}</div>
            </div>
            <button type="button" class="tb-chip-btn" [class.active]="tb.showIctOverlays()" (click)="tb.toggleIctOverlays()">
              {{ tb.showIctOverlays() ? 'ON' : 'OFF' }}
            </button>
          </div>
        }

        <!-- ── TAB 2: ENTRY PRICE, SL, TP1, TP2 & TRAILING SL ── -->
        @if (section() === 'plan') {
          <div class="tb-card">
            <div class="tb-card-head">
              <span class="tb-card-title">Trade Plan &amp; Trailing SL</span>
              <button
                type="button"
                class="tb-chip-btn"
                [class.active]="tb.showTradePlanOnChart()"
                (click)="tb.toggleTradePlanOnChart()">
                {{ tb.showTradePlanOnChart() ? 'On Chart' : 'Hidden' }}
              </button>
            </div>

            <div class="tb-side-btns">
              <button type="button" class="tb-btn bull-btn" (click)="tb.applySuggestedTradePlan('LONG')">
                Auto LONG Plan
              </button>
              <button type="button" class="tb-btn bear-btn" (click)="tb.applySuggestedTradePlan('SHORT')">
                Auto SHORT Plan
              </button>
            </div>

            @if (tb.activeTradePlan(); as plan) {
              <div class="tb-plan-status" [class.hit-tp]="plan.tp2Hit || plan.tp1Hit" [class.hit-sl]="plan.slHit" [class.trailing]="plan.status === 'TRAILING' || plan.status === 'TP1_HIT_BE'">
                <span><strong>{{ plan.side }}</strong> · {{ plan.sourcePatternName || 'Structure Plan' }}</span>
                <span class="tb-status-tag">{{ plan.status.replace('_', ' ') }}</span>
              </div>

              <div class="tb-level-grid">
                <label class="tb-field">
                  <span>Entry Price</span>
                  <input type="number" step="any" [ngModel]="plan.entry" (ngModelChange)="tb.updateTradePlanLevels({ entry: $event })" />
                </label>
                <label class="tb-field">
                  <span>Initial SL</span>
                  <input type="number" step="any" [ngModel]="plan.initialStopLoss" (ngModelChange)="tb.updateTradePlanLevels({ initialStopLoss: $event })" />
                </label>
                <label class="tb-field">
                  <span>TP1 (1:{{ plan.rrTp1 }})</span>
                  <input type="number" step="any" [ngModel]="plan.tp1" (ngModelChange)="tb.updateTradePlanLevels({ tp1: $event })" />
                </label>
                <label class="tb-field">
                  <span>TP2 (1:{{ plan.rrTp2 }})</span>
                  <input type="number" step="any" [ngModel]="plan.tp2" (ngModelChange)="tb.updateTradePlanLevels({ tp2: $event })" />
                </label>
              </div>

              <div class="tb-trail-box">
                <div class="tb-trail-top">
                  <label class="tb-chk">
                    <input type="checkbox" [checked]="tb.trailingConfig().enabled" (change)="toggleTrailEnabled()" />
                    <strong>Trailing SL</strong>
                  </label>
                  <span class="tb-trail-val" [class.locked-pos]="plan.lockedRMultiple >= 0">
                    {{ plan.trailingStopLoss }} ({{ plan.lockedRMultiple >= 0 ? '+' : '' }}{{ plan.lockedRMultiple }}R)
                  </span>
                </div>
                <div class="tb-trail-row">
                  <select class="tb-select" [ngModel]="tb.trailingConfig().mode" (ngModelChange)="setTrailMode($event)">
                    <option value="ATR">ATR Trail</option>
                    <option value="PERCENT">% Trail</option>
                    <option value="STRUCTURE">Swing Structure</option>
                  </select>
                  @if (tb.trailingConfig().mode === 'ATR') {
                    <label class="tb-mini-num">
                      <span>× ATR</span>
                      <input type="number" step="0.1" min="0.4" max="5" [ngModel]="tb.trailingConfig().atrMultiplier" (ngModelChange)="tb.updateTrailingConfig({ atrMultiplier: +$event || 1.5 })" />
                    </label>
                  }
                  @if (tb.trailingConfig().mode === 'PERCENT') {
                    <label class="tb-mini-num">
                      <span>%</span>
                      <input type="number" step="0.1" min="0.05" max="10" [ngModel]="tb.trailingConfig().percentTrail" (ngModelChange)="tb.updateTrailingConfig({ percentTrail: +$event || 0.5 })" />
                    </label>
                  }
                </div>
                <label class="tb-chk">
                  <input type="checkbox" [checked]="tb.trailingConfig().moveToBreakevenAtTp1" (change)="toggleBeAtTp1()" />
                  Auto-move SL to Breakeven when TP1 hits
                </label>
              </div>

              <div class="tb-pat-actions">
                <button type="button" class="tb-btn primary" (click)="sendToPaperTicket(plan)">
                  Load Paper Ticket
                </button>
                <button type="button" class="tb-btn" (click)="tb.clearTradePlan()">Clear Plan</button>
              </div>
            } @else {
              <div class="tb-empty-sm">
                Click <strong>Auto LONG Plan</strong>, <strong>Auto SHORT Plan</strong>, or <strong>Set Entry / SL / TP</strong> on any detected chart pattern to plot Entry, SL, TP1, TP2 &amp; live Trailing SL on the chart.
              </div>
            }
          </div>

          <!-- 2% Position Sizing Calculator -->
          <div class="tb-card">
            <div class="tb-card-title">2% Risk Position Sizing</div>
            <div class="tb-level-grid cols3">
              <label class="tb-field">
                <span>Capital</span>
                <input type="number" [ngModel]="tb.capital()" (ngModelChange)="tb.updateRiskInputs($event, tb.riskPct(), tb.lotSize())" />
              </label>
              <label class="tb-field">
                <span>Risk %</span>
                <input type="number" step="0.5" [ngModel]="tb.riskPct()" (ngModelChange)="tb.updateRiskInputs(tb.capital(), $event, tb.lotSize())" />
              </label>
              <label class="tb-field">
                <span>Lot</span>
                <input type="number" min="1" [ngModel]="tb.lotSize()" (ngModelChange)="tb.updateRiskInputs(tb.capital(), tb.riskPct(), $event)" />
              </label>
            </div>
            <div class="tb-kv-grid">
              <div><span>Max Loss</span><strong>{{ a.positionSizing.maxLoss }}</strong></div>
              <div><span>Qty / Shares</span><strong>{{ a.positionSizing.shares }}</strong></div>
              <div><span>Lots Allowed</span><strong>{{ a.positionSizing.lotsAllowed }}</strong></div>
              <div><span>R:R (TP2)</span><strong>1:{{ a.positionSizing.rr }}</strong></div>
            </div>
          </div>
        }

        <!-- ── TAB 3: SECOND BRAIN VAULT & INDICATORS ── -->
        @if (section() === 'brain') {
          <div class="tb-card">
            <div class="tb-card-title">Second Brain Confluence</div>
            <div class="tb-kv-grid">
              <div><span>EMA 4-9-18</span><strong>{{ a.maAlignment.replace(/_/g, ' ') }}</strong></div>
              <div><span>RSI 14</span><strong>{{ a.rsiValue ?? '—' }} ({{ a.rsiZone }})</strong></div>
              <div><span>Bollinger</span><strong>{{ a.bbIsSqueeze ? 'SQUEEZE' : a.bbPosition }}</strong></div>
              <div><span>MACD</span><strong>{{ a.macdCrossover || a.macdHistTurn || 'NEUTRAL' }}</strong></div>
              <div><span>Trend</span><strong>{{ a.trend }}</strong></div>
              <div><span>Structure</span><strong>{{ a.structureSignal || 'NONE' }}</strong></div>
            </div>
          </div>

          <div class="tb-card">
            <div class="tb-card-title">Active Vault Knowledge Nodes</div>
            <div class="tb-node-grid">
              @for (node of a.vaultNodes; track node.id) {
                <span class="tb-node-pill" [class.active]="isNodeActive(node.id)" [title]="node.ref">
                  {{ node.label }}
                </span>
              }
            </div>
          </div>
        }

        <!-- ── TAB 4: OPTIONS PAYOFF & STRATEGY LAB ── -->
        @if (section() === 'options') {
          <div class="tb-card">
            <div class="tb-card-title">Bias &times; IV Regime Selector</div>
            <div class="tb-level-grid">
              <label class="tb-field">
                <span>Bias</span>
                <select [ngModel]="optBias()" (ngModelChange)="onOptBiasChange($event)">
                  <option value="BULLISH">Bullish</option>
                  <option value="BEARISH">Bearish</option>
                  <option value="NEUTRAL">Neutral</option>
                </select>
              </label>
              <label class="tb-field">
                <span>IV Regime</span>
                <select [ngModel]="optIv()" (ngModelChange)="onOptIvChange($event)">
                  <option value="LOW">Low IV</option>
                  <option value="NORMAL">Normal IV</option>
                  <option value="HIGH">High IV</option>
                </select>
              </label>
            </div>
            <label class="tb-field">
              <span>Strategy (Recommended: {{ recommendedOptNames() }})</span>
              <select [ngModel]="optStrategy()" (ngModelChange)="optStrategy.set($event)">
                @for (s of allStrategies; track s.id) {
                  <option [value]="s.id">{{ s.name }} ({{ s.bias }} / {{ s.idealIv }} IV)</option>
                }
              </select>
            </label>
            <div class="tb-level-grid cols3">
              <label class="tb-field">
                <span>Strike 1</span>
                <input type="number" [ngModel]="optK1()" (ngModelChange)="optK1.set(+$event || 100)" />
              </label>
              <label class="tb-field">
                <span>Strike 2</span>
                <input type="number" [ngModel]="optK2()" (ngModelChange)="optK2.set(+$event || 105)" />
              </label>
              <label class="tb-field">
                <span>Premium</span>
                <input type="number" step="0.5" [ngModel]="optPrem()" (ngModelChange)="optPrem.set(+$event || 0)" />
              </label>
            </div>
            @if (payoffResult(); as pr) {
              <div class="tb-kv-grid">
                <div><span>Max Profit</span><strong>{{ pr.maxProfit }}</strong></div>
                <div><span>Max Loss</span><strong>{{ pr.maxLoss }}</strong></div>
                <div><span>Break-Even</span><strong>{{ pr.breakEvens.join(' / ') }}</strong></div>
                <div><span>Lot Size</span><strong>{{ tb.lotSize() }}</strong></div>
              </div>
              <svg viewBox="0 0 260 84" class="tb-payoff-svg" aria-label="Options payoff diagram">
                <line x1="4" [attr.y1]="pr.zeroLineY" x2="256" [attr.y2]="pr.zeroLineY" stroke="rgba(148,163,184,0.35)" stroke-dasharray="3 3" />
                <path [attr.d]="pr.svgPath" fill="none" stroke="#d99b26" stroke-width="2" />
              </svg>
              <div class="tb-empty-sm">{{ pr.strategy.summary }}</div>
            }
          </div>
        }
            </div>
          </div>

          <div class="tb-card">
            <div class="tb-card-title">Options Strategy Fit</div>
            <div class="tb-opt-name">{{ a.optionsStrategy.name }}</div>
            <div class="tb-sub">{{ a.optionsStrategy.legs }}</div>
            <div class="tb-sub">{{ a.optionsStrategy.rationale }}</div>
          </div>

          <div class="tb-card tb-warn-card">
            @for (w of a.warnings; track w.id) {
              <div class="tb-warn-item">
                <strong>{{ w.title }}:</strong> {{ w.text }}
              </div>
            }
          </div>
        }
      } @else {
        <div class="tb-empty-sm">Open a chart symbol to activate live Trading Brain analysis, chart patterns, 1D/2D S/R zones, and Trailing SL.</div>
      }
    </div>
  `,
  styles: [`
    .tb-root { display: flex; flex-direction: column; gap: 8px; padding: 8px; font-size: 11px; color: var(--text-primary); }
    .tb-hero { background: var(--bg-tertiary); border: 1px solid var(--border-primary); border-radius: 8px; padding: 9px; display: flex; flex-direction: column; gap: 6px; }
    .tb-hero.bull { border-left: 3px solid #00A878; }
    .tb-hero.bear { border-left: 3px solid #E5303F; }
    .tb-hero-top { display: flex; justify-content: space-between; align-items: center; }
    .tb-bias-wrap { display: flex; align-items: center; gap: 6px; }
    .tb-live-dot { width: 7px; height: 7px; border-radius: 50%; background: #00A878; box-shadow: 0 0 6px #00A878; }
    .tb-bias-badge { font-weight: 700; font-size: 11px; padding: 2px 6px; border-radius: 4px; background: var(--bg-secondary); color: var(--text-secondary); }
    .tb-bias-badge.bull { background: rgba(0, 168, 120, 0.16); color: #008962; }
    .tb-bias-badge.bear { background: rgba(229, 48, 63, 0.16); color: #C82333; }
    .tb-score { font-weight: 700; font-size: 14px; }
    .tb-score small { font-size: 10px; color: var(--text-secondary); font-weight: 500; }
    .tb-clock { font-size: 10px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
    .tb-score-track { height: 5px; background: var(--bg-secondary); border-radius: 99px; overflow: hidden; }
    .tb-score-fill { height: 100%; background: #D99B26; transition: width 0.2s ease; }
    .tb-score-fill.bull { background: #00A878; }
    .tb-score-fill.bear { background: #E5303F; }
    .tb-narrative { font-size: 10.5px; line-height: 1.38; color: var(--text-primary); }
    .tb-session-line { display: flex; justify-content: space-between; font-size: 10px; color: var(--text-secondary); }

    .tb-tabs { display: grid; grid-template-columns: 1.25fr 1fr 0.7fr; gap: 4px; background: var(--bg-tertiary); padding: 3px; border-radius: 7px; border: 1px solid var(--border-primary); }
    .tb-tab { border: none; background: transparent; color: var(--text-secondary); font-size: 10.5px; font-weight: 600; padding: 5px 4px; border-radius: 5px; cursor: pointer; }
    .tb-tab.active { background: var(--accent-primary); color: var(--accent-on-primary); }

    .tb-card { background: var(--bg-secondary); border: 1px solid var(--border-primary); border-radius: 8px; padding: 8px; display: flex; flex-direction: column; gap: 7px; }
    .tb-row-card { flex-direction: row; align-items: center; justify-content: space-between; }
    .tb-card-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
    .tb-card-title { font-weight: 700; font-size: 11px; color: var(--text-primary); }
    .tb-head-actions { display: flex; gap: 4px; }
    .tb-sub { font-size: 10px; color: var(--text-secondary); line-height: 1.3; }
    .tb-note { font-size: 9.5px; color: #9A6E1C; background: rgba(217, 155, 38, 0.12); padding: 5px 6px; border-radius: 5px; line-height: 1.3; }

    .tb-sr-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .tb-seg { display: flex; border: 1px solid var(--border-primary); border-radius: 5px; overflow: hidden; }
    .tb-seg button { border: none; background: var(--bg-tertiary); color: var(--text-secondary); font-size: 10px; font-weight: 600; padding: 3px 8px; cursor: pointer; }
    .tb-seg button.active { background: var(--accent-primary); color: var(--accent-on-primary); }
    .tb-chk { display: flex; align-items: center; gap: 4px; font-size: 10.5px; color: var(--text-primary); cursor: pointer; }

    .tb-sr-list { display: flex; flex-direction: column; gap: 4px; }
    .tb-sr-row { display: grid; grid-template-columns: 56px 1fr auto; gap: 6px; align-items: center; padding: 4px 6px; border-radius: 5px; font-size: 10px; font-variant-numeric: tabular-nums; border: 1px solid var(--border-subtle); }
    .tb-sr-row.res { background: rgba(229, 48, 63, 0.08); }
    .tb-sr-row.sup { background: rgba(0, 168, 120, 0.08); }
    .tb-sr-row.main.res { border-color: rgba(229, 48, 63, 0.45); font-weight: 600; }
    .tb-sr-row.main.sup { border-color: rgba(0, 168, 120, 0.45); font-weight: 600; }
    .tb-sr-tag { font-weight: 700; font-size: 9.5px; }
    .tb-sr-row.res .tb-sr-tag { color: #C82333; }
    .tb-sr-row.sup .tb-sr-tag { color: #008962; }
    .tb-sr-meta { font-size: 9.5px; color: var(--text-secondary); }

    .tb-pat-list { display: flex; flex-direction: column; gap: 7px; }
    .tb-pat-card { background: var(--bg-tertiary); border: 1px solid var(--border-primary); border-radius: 7px; padding: 7px; display: flex; flex-direction: column; gap: 5px; }
    .tb-pat-card.bull { border-left: 3px solid #00A878; }
    .tb-pat-card.bear { border-left: 3px solid #E5303F; }
    .tb-pat-top { display: flex; justify-content: space-between; align-items: center; gap: 4px; }
    .tb-pat-name { font-weight: 700; font-size: 11px; }
    .tb-status-pill { font-size: 9.5px; font-weight: 600; padding: 1px 5px; border-radius: 4px; background: var(--bg-secondary); color: var(--text-secondary); }
    .tb-status-pill.confirmed { background: rgba(0, 168, 120, 0.16); color: #008962; }
    .tb-pat-desc { font-size: 10px; color: var(--text-secondary); line-height: 1.3; }
    .tb-pat-levels { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3px; font-size: 10px; font-variant-numeric: tabular-nums; }
    .tb-pat-actions { display: flex; gap: 5px; }

    .tb-chip-btn { font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 4px; border: 1px solid var(--border-primary); background: var(--bg-tertiary); color: var(--text-primary); cursor: pointer; }
    .tb-chip-btn.active { background: var(--accent-primary); color: var(--accent-on-primary); border-color: transparent; }
    .tb-chip-btn.warn { color: #C82333; }

    .tb-btn { flex: 1; font-size: 10px; font-weight: 600; padding: 5px 7px; border-radius: 5px; border: 1px solid var(--border-primary); background: var(--bg-secondary); color: var(--text-primary); cursor: pointer; }
    .tb-btn.primary { background: var(--accent-primary); color: var(--accent-on-primary); border-color: transparent; }
    .tb-btn.active-remove { background: rgba(0, 168, 120, 0.15); color: #008962; border-color: rgba(0, 168, 120, 0.45); }
    .tb-btn.bull-btn { background: rgba(0, 168, 120, 0.14); color: #008962; border-color: rgba(0, 168, 120, 0.4); }
    .tb-btn.bear-btn { background: rgba(229, 48, 63, 0.14); color: #C82333; border-color: rgba(229, 48, 63, 0.4); }
    .tb-side-btns { display: flex; gap: 6px; }

    .tb-plan-status { display: flex; justify-content: space-between; align-items: center; padding: 5px 7px; border-radius: 5px; background: var(--bg-tertiary); font-size: 10px; }
    .tb-plan-status.trailing { background: rgba(217, 155, 38, 0.16); }
    .tb-plan-status.hit-tp { background: rgba(0, 168, 120, 0.16); }
    .tb-plan-status.hit-sl { background: rgba(229, 48, 63, 0.16); }
    .tb-status-tag { font-weight: 700; font-size: 9.5px; }

    .tb-level-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
    .tb-level-grid.cols3 { grid-template-columns: repeat(3, 1fr); }
    .tb-field { display: flex; flex-direction: column; gap: 2px; font-size: 9.5px; color: var(--text-secondary); }
    .tb-field input, .tb-select, .tb-mini-num input { background: var(--bg-primary); color: var(--text-primary); border: 1px solid var(--border-primary); border-radius: 4px; padding: 4px 6px; font-size: 11px; font-variant-numeric: tabular-nums; width: 100%; box-sizing: border-box; }

    .tb-trail-box { background: var(--bg-tertiary); border: 1px dashed var(--border-primary); border-radius: 6px; padding: 7px; display: flex; flex-direction: column; gap: 6px; }
    .tb-trail-top { display: flex; justify-content: space-between; align-items: center; }
    .tb-trail-val { font-weight: 700; font-size: 11px; color: #C82333; font-variant-numeric: tabular-nums; }
    .tb-trail-val.locked-pos { color: #008962; }
    .tb-trail-row { display: grid; grid-template-columns: 1fr 90px; gap: 6px; align-items: center; }
    .tb-mini-num { display: flex; align-items: center; gap: 4px; font-size: 9.5px; color: var(--text-secondary); }

    .tb-kv-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px; font-size: 10px; }
    .tb-kv-grid div { display: flex; justify-content: space-between; background: var(--bg-tertiary); padding: 4px 6px; border-radius: 4px; }
    .tb-kv-grid span { color: var(--text-secondary); }

    .tb-node-grid { display: flex; flex-wrap: wrap; gap: 4px; }
    .tb-node-pill { font-size: 9.5px; padding: 2px 6px; border-radius: 99px; background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border-subtle); }
    .tb-node-pill.active { background: rgba(217, 155, 38, 0.18); color: var(--text-primary); border-color: rgba(217, 155, 38, 0.55); font-weight: 600; }

    .tb-opt-name { font-weight: 700; font-size: 11px; }
    .tb-warn-card { background: rgba(217, 155, 38, 0.08); border-color: rgba(217, 155, 38, 0.35); }
    .tb-warn-item { font-size: 9.5px; line-height: 1.3; color: var(--text-secondary); }
    .tb-empty-sm { font-size: 10px; color: var(--text-secondary); line-height: 1.4; padding: 6px; text-align: center; }
  `],
})
export class TradingBrainDockComponent {
  readonly tb = inject(TradingBrainStateService);
  private readonly paperState = inject(PaperTradingStateService, { optional: true });
  readonly section = signal<TbSection>('patterns');
  readonly allStrategies = OPTIONS_STRATEGIES;
  readonly optBias = signal<OptionsBias>('BULLISH');
  readonly optIv = signal<IvRegime>('NORMAL');
  readonly optStrategy = signal<OptionsStrategyId>('bull_call_spread');
  readonly optK1 = signal<number>(24000);
  readonly optK2 = signal<number>(24200);
  readonly optPrem = signal<number>(75);

  onOptBiasChange(bias: OptionsBias): void {
    this.optBias.set(bias);
    const rec = recommendStrategies(bias, this.optIv());
    if (rec.length > 0) this.optStrategy.set(rec[0].id);
  }

  onOptIvChange(iv: IvRegime): void {
    this.optIv.set(iv);
    const rec = recommendStrategies(this.optBias(), iv);
    if (rec.length > 0) this.optStrategy.set(rec[0].id);
  }

  recommendedOptNames(): string {
    return recommendStrategies(this.optBias(), this.optIv()).map(s => s.name).join(', ');
  }

  payoffResult() {
    const spot = this.tb.analysis()?.currentPrice || this.optK1();
    return computeOptionsPayoff({
      strategyId: this.optStrategy(),
      spot,
      strike1: this.optK1(),
      strike2: this.optK2(),
      netPremium: this.optPrem(),
      lotSize: this.tb.lotSize(),
    });
  }

  isPatternAdded(p: DetectedChartPattern): boolean {
    return this.tb.addedPatternIds().has(p.id);
  }

  usePatternPlan(p: DetectedChartPattern): void {
    this.tb.applyPatternTradePlan(p);
    this.section.set('plan');
  }

  isNodeActive(id: string): boolean {
    return this.tb.analysis()?.activeNodeIds.includes(id) ?? false;
  }

  toggleTrailEnabled(): void {
    this.tb.updateTrailingConfig({ enabled: !this.tb.trailingConfig().enabled });
  }

  setTrailMode(mode: TrailingSlMode): void {
    this.tb.updateTrailingConfig({ mode });
  }

  toggleBeAtTp1(): void {
    this.tb.updateTrailingConfig({ moveToBreakevenAtTp1: !this.tb.trailingConfig().moveToBreakevenAtTp1 });
  }

  sendToPaperTicket(plan: any): void {
    if (!this.paperState) return;
    const dir = plan.side === 'LONG' ? 'LONG' : 'SHORT';
    this.paperState.ticketQuantity.set(Math.max(1, this.tb.analysis()?.positionSizing.shares || 1));
    this.paperState.ticketUseSl.set(true);
    this.paperState.ticketSl.set(plan.trailingStopLoss);
    this.paperState.ticketUseTp.set(true);
    this.paperState.ticketTp.set(plan.tp2);
    this.paperState.openOrderTicket(dir, 'MARKET', plan.entry);
  }
}
