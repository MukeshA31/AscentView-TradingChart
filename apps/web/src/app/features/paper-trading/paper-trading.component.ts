import { Component, OnInit, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { PaperTradingStateService } from './services/paper-trading-state.service';
import { WorkstationStateService } from '../../core/state/workstation.state';
import { PaperOrderTicketComponent } from './components/paper-order-ticket.component';
import { PaperPositionEditComponent } from './components/paper-position-edit.component';

type TerminalSubTab =
  | 'positions'
  | 'orders'
  | 'order_history'
  | 'trade_history'
  | 'balance_history'
  | 'activity'
  | 'analytics'
  | 'risk';

@Component({
  selector: 'app-paper-trading-page',
  standalone: true,
  imports: [CommonModule, FormsModule, PaperOrderTicketComponent, PaperPositionEditComponent],
  template: `
    <div class="pt-page-wrap" [class.standalone]="isStandalone()">
    <div class="pt-shell" role="region" aria-label="Paper Trading Terminal">
      <!-- Top Header & Account Controls -->
      <header class="pt-header">
        <div class="pt-title-group">
          <h2 class="pt-title">Paper Trading</h2>
          <span class="pt-badge-sandbox">PAPER SANDBOX · {{ paper.account()?.nettingModel || 'HEDGING' }}</span>
          @if (paper.killSwitch().active) {
            <span class="pt-badge-kill">KILL SWITCH ACTIVE</span>
          }
          @if (paper.accounts().length > 0) {
            <select
              class="pt-acct-select"
              [ngModel]="paper.selectedAccountId()"
              (ngModelChange)="paper.loadDashboard($event)"
              aria-label="Select Paper Account">
              @for (a of paper.accounts(); track a.id) {
                <option [value]="a.id">{{ a.label }} ({{ a.currency }})</option>
              }
            </select>
          }
        </div>
        <div class="pt-actions">
          <button
            type="button"
            class="pt-btn pt-btn-ghost"
            (click)="paper.isOrderTicketOpen.set(!paper.isOrderTicketOpen())">
            {{ paper.isOrderTicketOpen() ? 'Hide Order Ticket' : '+ Order Ticket' }}
          </button>
          <button
            type="button"
            class="pt-btn pt-btn-close-all"
            [disabled]="paper.busy() || paper.openPositions().length === 0"
            (click)="paper.closeAllPositions().subscribe()"
            title="Close all currently open paper positions at market">
            Close All Positions ({{ paper.openPositions().length }})
          </button>
          <button
            type="button"
            class="pt-btn"
            [class.pt-btn-resume]="paper.killSwitch().active"
            [class.pt-btn-kill]="!paper.killSwitch().active"
            [disabled]="paper.busy()"
            (click)="paper.toggleKillSwitch(!paper.killSwitch().active)">
            {{ paper.killSwitch().active ? 'Resume Trading' : 'Kill Switch' }}
          </button>
          @if (!confirmReset()) {
            <button type="button" class="pt-btn pt-btn-ghost" [disabled]="paper.busy()" (click)="confirmReset.set(true)">
              Reset Account
            </button>
          } @else {
            <button type="button" class="pt-btn pt-btn-kill" [disabled]="paper.busy()" (click)="paper.resetAccount(100000); confirmReset.set(false)">
              Confirm Reset (\$100k)
            </button>
            <button type="button" class="pt-btn pt-btn-ghost" (click)="confirmReset.set(false)">Cancel</button>
          }
        </div>
      </header>

      @if (paper.loading()) {
        <div class="pt-state">Loading paper trading workspace...</div>
      } @else if (paper.loadError()) {
        <div class="pt-state pt-error">
          <span>{{ paper.loadError() }}</span>
          <button type="button" class="pt-btn pt-btn-ghost" (click)="paper.loadDashboard()">Retry</button>
        </div>
      } @else if (paper.account(); as acct) {
        @if (paper.warnings().length > 0) {
          <div class="pt-warnings" role="alert">
            @for (w of paper.warnings(); track w) {
              <div>{{ w }}</div>
            }
          </div>
        }

        <!-- Real-Time Account Summary Strip -->
        <section class="pt-metrics" aria-label="Account Summary">
          <div class="pt-metric">
            <span class="pt-metric-label">Balance</span>
            <span class="pt-metric-val">\${{ acct.balance | number:'1.2-2' }}</span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Equity</span>
            <span class="pt-metric-val">\${{ acct.equity | number:'1.2-2' }}</span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Unrealized P&amp;L</span>
            <span class="pt-metric-val" [class.pt-pos]="acct.unrealizedPnl >= 0" [class.pt-neg]="acct.unrealizedPnl < 0">
              {{ acct.unrealizedPnl >= 0 ? '+' : '' }}\${{ acct.unrealizedPnl | number:'1.2-2' }}
            </span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Realized P&amp;L</span>
            <span class="pt-metric-val" [class.pt-pos]="acct.realizedPnl >= 0" [class.pt-neg]="acct.realizedPnl < 0">
              {{ acct.realizedPnl >= 0 ? '+' : '' }}\${{ acct.realizedPnl | number:'1.2-2' }}
            </span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Daily P&amp;L</span>
            <span class="pt-metric-val" [class.pt-pos]="acct.dailyPnl >= 0" [class.pt-neg]="acct.dailyPnl < 0">
              {{ acct.dailyPnl >= 0 ? '+' : '' }}\${{ acct.dailyPnl | number:'1.2-2' }}
            </span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Used / Avail Margin</span>
            <span class="pt-metric-val">\${{ acct.usedMargin | number:'1.2-2' }} / \${{ acct.availableMargin | number:'1.2-2' }}</span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Margin Level</span>
            <span class="pt-metric-val">{{ acct.marginLevel != null ? (acct.marginLevel | number:'1.1-1') + '%' : '∞' }}</span>
          </div>
          <div class="pt-metric">
            <span class="pt-metric-label">Max Drawdown</span>
            <span class="pt-metric-val pt-neg">{{ acct.drawdownPct | number:'1.2-2' }}%</span>
          </div>
        </section>

        <!-- 8 Paper Trading Tabs -->
        <nav class="pt-subtabs" aria-label="Paper Trading Sections">
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'positions'" (click)="subTab.set('positions')">
            Positions ({{ paper.openPositions().length }})
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'orders'" (click)="subTab.set('orders')">
            Orders ({{ paper.pendingOrders().length }})
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'order_history'" (click)="subTab.set('order_history')">
            Order History ({{ paper.orderHistory().length }})
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'trade_history'" (click)="subTab.set('trade_history')">
            Trade History ({{ paper.tradeHistory().length }})
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'balance_history'" (click)="subTab.set('balance_history')">
            Balance History
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'activity'" (click)="subTab.set('activity')">
            Activity Log
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'analytics'" (click)="subTab.set('analytics')">
            Analytics
          </button>
          <button type="button" class="pt-subtab" [class.active]="subTab() === 'risk'" (click)="subTab.set('risk')">
            Risk Limits
          </button>
        </nav>

        <!-- Tab 1: Open Positions -->
        @if (subTab() === 'positions') {
          @if (paper.openPositions().length === 0) {
            <div class="pt-empty">No open paper positions. Click Buy/Sell on the chart or open the Order Ticket.</div>
          } @else {
            <div class="pt-table-wrap">
              <table class="pt-table">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Side</th>
                    <th>Qty</th>
                    <th>Avg Fill</th>
                    <th>Exit Px</th>
                    <th>Ccy</th>
                    <th>TP</th>
                    <th>SL</th>
                    <th>Unrealized P&amp;L</th>
                    <th>%</th>
                    <th>Value</th>
                    <th>Margin</th>
                    <th>Lev</th>
                    <th>Source</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (pos of paper.openPositions(); track pos.id) {
                    <tr>
                      <td>
                        <button type="button" class="pt-link" (click)="navigateToSymbol(pos.instrument)">{{ pos.instrument }}</button>
                      </td>
                      <td>
                        <span class="pt-dir-badge" [class.long]="pos.direction === 'LONG'" [class.short]="pos.direction === 'SHORT'">
                          {{ pos.direction }}
                        </span>
                      </td>
                      <td>{{ pos.quantity }}</td>
                      <td>{{ pos.entryPrice | number:'1.2-5' }}</td>
                      <td>{{ (pos.currentExecutablePrice || pos.currentPrice) | number:'1.2-5' }}</td>
                      <td><span class="pt-src">{{ getPosCurrencyCode(pos) }}</span></td>
                      <td>{{ pos.takeProfit > 0 ? (pos.takeProfit | number:'1.2-5') : '—' }}</td>
                      <td>{{ pos.stopLoss > 0 ? (pos.stopLoss | number:'1.2-5') : '—' }}</td>
                      <td [class.pt-pos]="pos.unrealizedPnl >= 0" [class.pt-neg]="pos.unrealizedPnl < 0">
                        <div>{{ pos.unrealizedPnl >= 0 ? '+' : '' }}\${{ pos.unrealizedPnl | number:'1.2-2' }}</div>
                        @if (getPosCurrencyCode(pos) !== 'USD') {
                          <small style="opacity:0.75">{{ (pos.unrealizedPnlNative ?? 0) >= 0 ? '+' : '' }}{{ getPosCurrencySym(pos) }}{{ (pos.unrealizedPnlNative ?? 0) | number:'1.2-2' }}</small>
                        }
                      </td>
                      <td [class.pt-pos]="pos.unrealizedPnlPct >= 0" [class.pt-neg]="pos.unrealizedPnlPct < 0">
                        {{ pos.unrealizedPnlPct >= 0 ? '+' : '' }}{{ pos.unrealizedPnlPct | number:'1.2-2' }}%
                      </td>
                      <td>\${{ pos.marketValue | number:'1.2-2' }}</td>
                      <td>\${{ pos.marginUsed | number:'1.2-2' }}</td>
                      <td>{{ pos.leverage }}x</td>
                      <td><span class="pt-src">{{ pos.source }}</span></td>
                      <td class="pt-row-actions">
                        <button
                          type="button"
                          class="pt-btn-icon"
                          title="Edit Position SL/TP"
                          aria-label="Edit Position"
                          (click)="paper.openEditPosition(pos)">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M12 20h9"/>
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>
                          </svg>
                        </button>
                        <button type="button" class="pt-btn-xs" (click)="partialClose(pos)">50%</button>
                        <button type="button" class="pt-btn-xs" (click)="paper.reversePosition(pos.id).subscribe()">Rev</button>
                        <button type="button" class="pt-btn-xs pt-btn-close" (click)="paper.closePosition(pos.id).subscribe()">Close</button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }

        <!-- Tab 2: Pending Orders -->
        @else if (subTab() === 'orders') {
          @if (paper.pendingOrders().length === 0) {
            <div class="pt-empty">No working pending orders. Right-click on the chart to place a Limit or Stop order.</div>
          } @else {
            <div class="pt-table-wrap">
              <table class="pt-table">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Type</th>
                    <th>Side</th>
                    <th>Qty</th>
                    <th>Price</th>
                    <th>SL</th>
                    <th>TP</th>
                    <th>TIF</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (ord of paper.pendingOrders(); track ord.id) {
                    <tr>
                      <td><button type="button" class="pt-link" (click)="navigateToSymbol(ord.instrument)">{{ ord.instrument }}</button></td>
                      <td>{{ ord.orderType }}</td>
                      <td [class.pt-pos]="ord.direction === 'LONG'" [class.pt-neg]="ord.direction === 'SHORT'">{{ ord.direction }}</td>
                      <td>{{ ord.quantity }}</td>
                      <td>{{ (ord.limitPrice ?? ord.stopPrice ?? ord.requestedPrice) | number:'1.2-5' }}</td>
                      <td>{{ ord.stopLoss > 0 ? ord.stopLoss : '—' }}</td>
                      <td>{{ ord.takeProfit > 0 ? ord.takeProfit : '—' }}</td>
                      <td>{{ ord.timeInForce }}</td>
                      <td>{{ ord.status }}</td>
                      <td class="pt-row-actions">
                        <button type="button" class="pt-btn-xs pt-btn-close" (click)="paper.cancelOrder(ord.id).subscribe()">Cancel</button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }

        <!-- Tab 3: Order History -->
        @else if (subTab() === 'order_history') {
          @if (paper.orderHistory().length === 0) {
            <div class="pt-empty">No order history yet.</div>
          } @else {
            <div class="pt-table-wrap">
              <table class="pt-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Symbol</th>
                    <th>Type</th>
                    <th>Side</th>
                    <th>Qty</th>
                    <th>Req Px</th>
                    <th>Fill Px</th>
                    <th>Status</th>
                    <th>Reason / Source</th>
                  </tr>
                </thead>
                <tbody>
                  @for (ord of paper.orderHistory(); track ord.id) {
                    <tr>
                      <td>{{ ord.createdAt | date:'shortTime' }}</td>
                      <td class="pt-strong">{{ ord.instrument }}</td>
                      <td>{{ ord.orderType }}</td>
                      <td [class.pt-pos]="ord.direction === 'LONG'" [class.pt-neg]="ord.direction === 'SHORT'">{{ ord.direction }}</td>
                      <td>{{ ord.quantity }}</td>
                      <td>{{ ord.requestedPrice | number:'1.2-5' }}</td>
                      <td>{{ ord.fillPrice ? (ord.fillPrice | number:'1.2-5') : '—' }}</td>
                      <td>{{ ord.status }}</td>
                      <td [class.pt-neg]="ord.status === 'REJECTED'">{{ ord.rejectionReason || ord.source }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }

        <!-- Tab 4: Trade History -->
        @else if (subTab() === 'trade_history') {
          @if (paper.tradeHistory().length === 0) {
            <div class="pt-empty">No closed paper trades yet.</div>
          } @else {
            <div class="pt-table-wrap">
              <table class="pt-table">
                <thead>
                  <tr>
                    <th>Closed</th>
                    <th>Symbol</th>
                    <th>Side</th>
                    <th>Qty</th>
                    <th>Entry</th>
                    <th>Exit</th>
                    <th>Gross P&amp;L</th>
                    <th>Fees</th>
                    <th>Net P&amp;L</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of paper.tradeHistory(); track t.id) {
                    <tr>
                      <td>{{ t.closedAt | date:'short' }}</td>
                      <td class="pt-strong">{{ t.instrument }}</td>
                      <td [class.pt-pos]="t.direction === 'LONG'" [class.pt-neg]="t.direction === 'SHORT'">{{ t.direction }}</td>
                      <td>{{ t.quantity }}</td>
                      <td>{{ t.entryPrice | number:'1.2-5' }}</td>
                      <td>{{ t.exitPrice | number:'1.2-5' }}</td>
                      <td [class.pt-pos]="t.grossPnl >= 0" [class.pt-neg]="t.grossPnl < 0">
                        {{ t.grossPnl >= 0 ? '+' : '' }}\${{ t.grossPnl | number:'1.2-2' }}
                      </td>
                      <td>\${{ t.fees | number:'1.2-2' }}</td>
                      <td [class.pt-pos]="t.netPnl >= 0" [class.pt-neg]="t.netPnl < 0">
                        {{ t.netPnl >= 0 ? '+' : '' }}\${{ t.netPnl | number:'1.2-2' }}
                      </td>
                      <td>{{ t.closeReason }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }

        <!-- Tab 5: Balance History -->
        @else if (subTab() === 'balance_history') {
          <div class="pt-table-wrap">
            <table class="pt-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Balance After</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                @for (l of paper.balanceHistory(); track l.id) {
                  <tr>
                    <td>{{ l.timestamp | date:'short' }}</td>
                    <td>{{ l.txType }}</td>
                    <td [class.pt-pos]="l.amount >= 0" [class.pt-neg]="l.amount < 0">
                      {{ l.amount >= 0 ? '+' : '' }}\${{ l.amount | number:'1.2-2' }}
                    </td>
                    <td>\${{ l.balanceAfter | number:'1.2-2' }}</td>
                    <td>{{ l.description }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        <!-- Tab 6: Activity Log -->
        @else if (subTab() === 'activity') {
          <div class="pt-list">
            @for (a of paper.activityLog(); track a.id) {
              <div class="pt-act-row">
                <span class="pt-act-time">{{ a.timestamp | date:'mediumTime' }}</span>
                <span class="pt-act-cat">{{ a.category }}</span>
                <span>{{ a.message }}</span>
              </div>
            } @empty {
              <div class="pt-empty">No paper trading activity logged yet.</div>
            }
          </div>
        }

        <!-- Tab 7: Analytics -->
        @else if (subTab() === 'analytics') {
          @if (paper.analytics(); as an) {
            <div class="pt-metrics">
              <div class="pt-metric"><span class="pt-metric-label">Total Trades</span><span class="pt-metric-val">{{ an.totalTrades }}</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Win Rate</span><span class="pt-metric-val">{{ an.winRatePct }}%</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Net Profit</span><span class="pt-metric-val" [class.pt-pos]="an.netProfit >= 0" [class.pt-neg]="an.netProfit < 0">\${{ an.netProfit | number:'1.2-2' }}</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Profit Factor</span><span class="pt-metric-val">{{ an.profitFactor }}</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Expectancy</span><span class="pt-metric-val">\${{ an.expectancy | number:'1.2-2' }}</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Avg Win / Loss</span><span class="pt-metric-val">\${{ an.averageWin }} / -\${{ an.averageLoss }}</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Long P&amp;L</span><span class="pt-metric-val" [class.pt-pos]="an.longPnl >= 0" [class.pt-neg]="an.longPnl < 0">\${{ an.longPnl | number:'1.2-2' }}</span></div>
              <div class="pt-metric"><span class="pt-metric-label">Short P&amp;L</span><span class="pt-metric-val" [class.pt-pos]="an.shortPnl >= 0" [class.pt-neg]="an.shortPnl < 0">\${{ an.shortPnl | number:'1.2-2' }}</span></div>
            </div>
          }
        }

        <!-- Tab 8: Risk Limits & Settings -->
        @else if (subTab() === 'risk') {
          @if (paper.riskConfig(); as cfg) {
            <div class="pt-risk-grid">
              <label class="pt-risk-field">
                <span>Max Risk / Trade (%)</span>
                <input type="number" step="0.1" [ngModel]="cfg.maxRiskPerTradePct" (change)="updateCfg('maxRiskPerTradePct', $event)" />
              </label>
              <label class="pt-risk-field">
                <span>Max Daily Loss (%)</span>
                <input type="number" step="0.5" [ngModel]="cfg.maxDailyLossPct" (change)="updateCfg('maxDailyLossPct', $event)" />
              </label>
              <label class="pt-risk-field">
                <span>Max Concurrent Positions</span>
                <input type="number" step="1" [ngModel]="cfg.maxConcurrentPositions" (change)="updateCfg('maxConcurrentPositions', $event)" />
              </label>
              <label class="pt-risk-field">
                <span>Max Leverage (x)</span>
                <input type="number" step="1" [ngModel]="cfg.maxLeverage" (change)="updateCfg('maxLeverage', $event)" />
              </label>
              <label class="pt-risk-check">
                <input type="checkbox" [checked]="cfg.requireStopLoss" (change)="toggleRequireSl($event)" />
                <span>Require Stop Loss on Opening Orders</span>
              </label>
              <label class="pt-risk-check">
                <input type="checkbox" [checked]="paper.oneClickTrading()" (change)="toggleOneClick($event)" />
                <span>Enable One-Click Trading (Chart Buttons)</span>
              </label>
            </div>
          }
        }
      }
    </div>
    @if (isStandalone()) {
      @if (paper.editingPosition()) {
        <app-paper-position-edit class="pt-standalone-ticket"></app-paper-position-edit>
      } @else {
        <app-paper-order-ticket class="pt-standalone-ticket"></app-paper-order-ticket>
      }
    }
    </div>
  `,
  styles: [`
    :host { display: block; color: var(--text-primary, #e2e8f0); font-size: 12px; }
    .pt-page-wrap { display: flex; width: 100%; }
    .pt-page-wrap.standalone { height: 100%; min-height: calc(100vh - 20px); background: var(--bg-primary); }
    .pt-shell { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; }
    .pt-standalone-ticket { border-left: 1px solid var(--border-primary); }
    .pt-header {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 10px; border-bottom: 1px solid var(--border-primary); padding-bottom: 10px;
    }
    .pt-title-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .pt-title { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: -0.01em; }
    .pt-badge-sandbox {
      font-size: 9.5px; letter-spacing: 0.05em; padding: 3px 8px; border-radius: 999px;
      background: rgba(209, 164, 80, 0.14); border: 1px solid rgba(209, 164, 80, 0.35);
      color: var(--accent-brand, #d1a450); font-weight: 700;
    }
    .pt-badge-kill {
      font-size: 9.5px; letter-spacing: 0.05em; padding: 3px 8px; border-radius: 999px;
      background: rgba(239, 68, 68, 0.18); border: 1px solid rgba(239, 68, 68, 0.45);
      color: #f87171; font-weight: 700;
    }
    .pt-acct-select {
      background: var(--bg-primary); border: 1px solid var(--border-primary);
      color: var(--text-primary); border-radius: 6px; padding: 4px 8px;
      font-size: 11px; font-weight: 600; cursor: pointer;
    }
    .pt-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .pt-btn {
      padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 600;
      border: 1px solid transparent; cursor: pointer;
      transition: background 180ms ease-out, color 180ms ease-out, border-color 180ms ease-out, transform 120ms ease-out, opacity 180ms ease-out;
    }
    .pt-btn:active:not(:disabled) { transform: scale(0.97); }
    .pt-btn:focus-visible, .pt-subtab:focus-visible, .pt-btn-xs:focus-visible {
      outline: 2px solid var(--accent-brand, #d1a450); outline-offset: 2px;
    }
    .pt-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    .pt-btn-primary-sm { background: var(--accent-brand, #d1a450); color: #111; }
    .pt-btn-kill { background: #dc2626; color: #fff; box-shadow: 0 2px 10px rgba(220, 38, 38, 0.25); }
    .pt-btn-kill:hover:not(:disabled) { background: #b91c1c; }
    .pt-btn-close-all {
      background: rgba(239, 68, 68, 0.12); border-color: rgba(239, 68, 68, 0.5); color: #f87171;
    }
    .pt-btn-close-all:hover:not(:disabled) { background: #dc2626; border-color: #dc2626; color: #fff; }
    .pt-btn-resume { background: #059669; color: #fff; }
    .pt-btn-ghost { background: transparent; border-color: var(--border-primary); color: var(--text-secondary); }
    .pt-btn-ghost:hover:not(:disabled) { color: var(--text-primary); border-color: var(--accent-brand, #d1a450); background: rgba(209, 164, 80, 0.08); }
    .pt-btn-xs {
      padding: 3px 8px; border-radius: 5px; font-size: 10px; font-weight: 600;
      background: rgba(255,255,255,0.06); color: inherit; border: 1px solid var(--border-primary);
      cursor: pointer; transition: border-color 180ms ease-out, background 180ms ease-out;
    }
    .pt-btn-xs:hover { border-color: var(--accent-brand, #d1a450); background: rgba(209, 164, 80, 0.12); }
    .pt-btn-icon {
      width: 26px; height: 24px; display: inline-flex; align-items: center; justify-content: center;
      border-radius: 5px; background: rgba(255,255,255,0.06); color: var(--text-secondary);
      border: 1px solid var(--border-primary); cursor: pointer;
      transition: color 180ms ease-out, border-color 180ms ease-out, background 180ms ease-out;
    }
    .pt-btn-icon:hover { color: var(--accent-brand, #d1a450); border-color: var(--accent-brand, #d1a450); background: rgba(209, 164, 80, 0.10); }
    .pt-btn-close { border-color: rgba(239,68,68,0.45); color: #f87171; }
    .pt-btn-close:hover { background: #dc2626; border-color: #dc2626; color: #fff; }
    .pt-link { background: none; border: none; padding: 0; color: var(--accent-brand, #d1a450); font-weight: 700; cursor: pointer; font-size: 11px; }
    .pt-link:hover { text-decoration: underline; }
    .pt-metrics { display: flex; flex-wrap: wrap; gap: 8px; }
    .pt-metric {
      flex: 1 1 132px; min-width: 0; overflow: hidden;
      background: linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0.01));
      backdrop-filter: blur(8px);
      border: 1px solid var(--border-primary); border-radius: 8px;
      padding: 8px 11px; display: flex; flex-direction: column; gap: 3px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
      transition: border-color 220ms ease-out, transform 220ms ease-out;
    }
    .pt-metric:hover { border-color: rgba(209, 164, 80, 0.42); transform: translateY(-1px); }
    .pt-metric-label { font-size: 9.5px; letter-spacing: 0.05em; color: var(--text-muted); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
    .pt-metric-val { font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pt-pos { color: #10b981; }
    .pt-neg { color: #ef4444; }
    .pt-dir-badge {
      display: inline-block; padding: 2px 7px; border-radius: 4px;
      font-size: 9.5px; font-weight: 700; letter-spacing: 0.04em;
    }
    .pt-dir-badge.long { background: rgba(16, 185, 129, 0.14); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.32); }
    .pt-dir-badge.short { background: rgba(239, 68, 68, 0.14); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.32); }
    .pt-subtabs {
      display: flex; gap: 4px; padding: 4px; border-radius: 8px;
      background: rgba(255,255,255,0.025); border: 1px solid var(--border-primary);
      flex-wrap: wrap;
    }
    .pt-subtab {
      background: transparent; border: 1px solid transparent; padding: 5px 11px;
      font-size: 11px; font-weight: 600; color: var(--text-muted); cursor: pointer;
      border-radius: 6px; transition: color 180ms ease-out, background 180ms ease-out, border-color 180ms ease-out;
    }
    .pt-subtab:hover { color: var(--text-primary); background: rgba(255,255,255,0.05); }
    .pt-subtab.active {
      background: rgba(209, 164, 80, 0.18); border-color: rgba(209, 164, 80, 0.42);
      color: var(--accent-brand, #d1a450); font-weight: 700;
    }
    .pt-table-wrap {
      overflow-x: auto; border: 1px solid var(--border-primary); border-radius: 8px;
      background: rgba(0, 0, 0, 0.08);
    }
    .pt-table { width: 100%; border-collapse: collapse; font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pt-table th, .pt-table td { text-align: right; padding: 8px 10px; border-bottom: 1px solid var(--border-primary); vertical-align: middle; }
    .pt-table th:nth-child(1), .pt-table td:nth-child(1),
    .pt-table th:nth-child(2), .pt-table td:nth-child(2),
    .pt-table th:nth-child(6), .pt-table td:nth-child(6),
    .pt-table th:nth-child(14), .pt-table td:nth-child(14),
    .pt-table th:last-child, .pt-table td:last-child { text-align: left; }
    .pt-table thead th {
      position: sticky; top: 0; z-index: 1;
      background: var(--bg-elevated, #1a1814); color: var(--text-muted);
      font-weight: 700; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.05em;
    }
    .pt-table tbody tr { transition: background 150ms ease-out; }
    .pt-table tbody tr:last-child td { border-bottom: none; }
    .pt-table tbody tr:hover { background: rgba(209, 164, 80, 0.06); }
    .pt-row-actions { display: flex; align-items: center; gap: 4px; }
    .pt-src { font-size: 9px; font-weight: 600; padding: 2px 6px; border-radius: 4px; background: var(--glass-surface-base); border: 1px solid var(--border-primary); letter-spacing: 0.03em; }
    .pt-edit-bar { display: flex; align-items: center; gap: 10px; padding: 8px; margin-top: 6px; border-radius: 6px; background: var(--glass-surface-base); border: 1px solid var(--border-primary); }
    .pt-edit-bar input { width: 95px; padding: 3px 6px; border-radius: 4px; border: 1px solid var(--border-primary); background: var(--bg-primary); color: var(--text-primary); }
    .pt-empty, .pt-state { padding: 18px; text-align: center; color: var(--text-muted); font-size: 11.5px; border: 1px dashed var(--border-primary); border-radius: 8px; }
    .pt-warnings { padding: 7px 11px; border-radius: 6px; background: rgba(245,158,11,0.12); border: 1px solid rgba(245,158,11,0.35); color: #fbbf24; font-size: 11px; font-weight: 500; }
    .pt-act-row { display: flex; gap: 10px; padding: 6px 10px; border-bottom: 1px solid var(--border-primary); font-size: 11px; }
    .pt-act-time { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pt-act-cat { font-weight: 600; color: var(--accent-brand, #d1a450); }
    .pt-risk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
    .pt-risk-field { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--text-muted); }
    .pt-risk-field input { padding: 6px 9px; border-radius: 6px; border: 1px solid var(--border-primary); background: var(--bg-primary); color: var(--text-primary); }
    .pt-risk-check { display: flex; align-items: center; gap: 8px; font-size: 11px; cursor: pointer; }
    @media (prefers-reduced-motion: reduce) {
      .pt-btn, .pt-metric, .pt-subtab, .pt-btn-xs, .pt-btn-icon, .pt-table tbody tr { transition: none !important; }
      .pt-metric:hover { transform: none !important; }
    }
  `]
})
export class PaperTradingPageComponent implements OnInit {
  readonly paper = inject(PaperTradingStateService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly router = inject(Router);
  activeSymbol = input<string | null>(null);

  isStandalone(): boolean {
    const url = this.router.url || '';
    return url.startsWith('/overview/paper') || url.startsWith('/paper');
  }

  subTab = signal<TerminalSubTab>('positions');
  confirmReset = signal<boolean>(false);
  confirmCloseAll = signal<boolean>(false);
  orderFeedback = signal<string | null>(null);
  editingPos = signal<any>(null);
  editSlVal = 0;
  editTpVal = 0;

  ngOnInit(): void {
    if (!this.paper.dashboard() && !this.paper.loading()) {
      this.paper.loadDashboard();
    }
  }

  submitOrder(): void {
    this.orderFeedback.set(null);
    const q = this.paper.currentSymbolQuote();
    this.paper
      .submitOrder({
        instrument: q.symbol || 'XAUUSD',
        direction: this.paper.ticketDirection(),
        orderType: this.paper.ticketOrderType(),
        entryPrice: q.ask || 2000,
        sizingMode: 'FIXED_QTY',
        fixedQuantity: this.paper.ticketQuantity() || 1
      })
      .subscribe({
        next: res => {
          this.orderFeedback.set(`APPROVED: ${res.order?.status ?? 'FILLED'}`);
        },
        error: err => {
          const reasons = err?.error?.validation?.reasons?.join('; ') ?? 'Order rejected';
          this.orderFeedback.set(`REJECTED: ${reasons}`);
        }
      });
  }

  navigateToSymbol(sym: string): void {
    const normalized = sym === 'XAUUSD' ? 'FX:XAUUSD' : sym;
    this.workstation.setSymbol(normalized);
  }

  startEditPosition(pos: any): void {
    this.editingPos.set(pos);
    this.editSlVal = pos.stopLoss ?? 0;
    this.editTpVal = pos.takeProfit ?? 0;
  }

  savePositionEdits(): void {
    const pos = this.editingPos();
    if (!pos) return;
    this.paper
      .modifyPosition(pos.id, {
        stopLoss: Number(this.editSlVal || 0),
        takeProfit: Number(this.editTpVal || 0)
      })
      .subscribe({
        next: () => this.editingPos.set(null)
      });
  }

  partialClose(pos: any): void {
    const half = Number((pos.quantity * 0.5).toFixed(4));
    if (half > 0) {
      this.paper.closePosition(pos.id, undefined, half).subscribe();
    }
  }

  updateCfg(key: string, event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(val) && val > 0) {
      this.paper.updateRiskConfig({ [key]: val });
    }
  }

  toggleRequireSl(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.paper.updateRiskConfig({ requireStopLoss: checked });
  }

  toggleOneClick(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.paper.oneClickTrading.set(checked);
  }

  getPosCurrencyCode(pos: any): string {
    const upper = String(pos?.instrument ?? '').toUpperCase();
    if (pos?.quoteCurrency) return String(pos.quoteCurrency).toUpperCase();
    if (upper.startsWith('NSE:') || upper.startsWith('BSE:')) return 'INR';
    if (upper.includes('JPY')) return 'JPY';
    return 'USD';
  }

  getPosCurrencySym(pos: any): string {
    const code = this.getPosCurrencyCode(pos);
    if (code === 'INR') return '₹';
    if (code === 'JPY') return '¥';
    if (code === 'EUR') return '€';
    if (code === 'GBP') return '£';
    return '$';
  }
}
