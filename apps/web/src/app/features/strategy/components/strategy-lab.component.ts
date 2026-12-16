import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StrategyStateService } from '../services/strategy-state.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { ChartMarketDataService } from '../../chart/services/chart-market-data.service';

@Component({
  selector: 'app-strategy-lab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="strategy-lab-container">
      <!-- Strategy Control Header -->
      <div class="lab-toolbar">
        <div class="left-controls">
          <label class="ctrl-label">Strategy:</label>
          <select 
            class="strategy-select" 
            [ngModel]="strategyState.selectedStrategyId()"
            (ngModelChange)="strategyState.selectStrategy($event)">
            @for (strat of strategyState.availableStrategies(); track strat.id) {
              <option [value]="strat.id">{{ strat.name }}</option>
            }
          </select>

          <span class="divider"></span>

          <label class="ctrl-label">Capital (₹):</label>
          <input 
            type="number" 
            class="num-input" 
            [ngModel]="strategyState.activeConfig().initialCapital"
            (ngModelChange)="onCapitalChange($event)"
            step="10000" />

          <label class="ctrl-label">Stop (%):</label>
          <input 
            type="number" 
            class="num-input small" 
            [ngModel]="strategyState.activeConfig().stopLossPct"
            (ngModelChange)="onStopChange($event)"
            step="0.5" />

          <label class="ctrl-label">Target (%):</label>
          <input 
            type="number" 
            class="num-input small" 
            [ngModel]="strategyState.activeConfig().takeProfitPct"
            (ngModelChange)="onTargetChange($event)"
            step="0.5" />
        </div>

        <div class="right-controls">
          <label class="toggle-wrap">
            <input 
              type="checkbox" 
              [checked]="strategyState.showTradeMarkersOnChart()"
              (change)="strategyState.toggleTradeMarkers()" />
            <span>Chart Markers</span>
          </label>

          <button 
            class="run-btn" 
            [disabled]="strategyState.isRunning()"
            (click)="executeBacktest()">
            <span>{{ strategyState.isRunning() ? '⏳ Running...' : '▶ Run Strategy' }}</span>
          </button>
        </div>
      </div>

      <!-- Performance KPI Tiles -->
      @if (strategyState.lastResult(); as res) {
        <div class="metrics-grid">
          <div class="kpi-card" [class.positive]="res.metrics.totalNetProfit >= 0" [class.negative]="res.metrics.totalNetProfit < 0">
            <span class="kpi-title">Net Profit</span>
            <span class="kpi-value">{{ res.metrics.totalNetProfit >= 0 ? '+' : '' }}₹{{ res.metrics.totalNetProfit | number:'1.2-2' }}</span>
            <span class="kpi-sub">{{ res.metrics.totalReturnPct >= 0 ? '+' : '' }}{{ res.metrics.totalReturnPct | number:'1.2-2' }}%</span>
          </div>

          <div class="kpi-card">
            <span class="kpi-title">Win Rate</span>
            <span class="kpi-value">{{ res.metrics.winRatePct | number:'1.1-1' }}%</span>
            <span class="kpi-sub">{{ res.metrics.winningTrades }}W / {{ res.metrics.losingTrades }}L ({{ res.metrics.totalTrades }} total)</span>
          </div>

          <div class="kpi-card">
            <span class="kpi-title">Profit Factor</span>
            <span class="kpi-value">{{ res.metrics.profitFactor | number:'1.2-2' }}</span>
            <span class="kpi-sub">Gross: ₹{{ res.metrics.grossProfit | number:'1.0-0' }} / ₹{{ res.metrics.grossLoss | number:'1.0-0' }}</span>
          </div>

          <div class="kpi-card negative">
            <span class="kpi-title">Max Drawdown</span>
            <span class="kpi-value">-{{ res.metrics.maxDrawdownPct | number:'1.2-2' }}%</span>
            <span class="kpi-sub">-₹{{ res.metrics.maxDrawdownAmount | number:'1.0-0' }}</span>
          </div>

          <div class="kpi-card">
            <span class="kpi-title">Sharpe Ratio</span>
            <span class="kpi-value">{{ res.metrics.sharpeRatio | number:'1.2-2' }}</span>
            <span class="kpi-sub">B&H: {{ res.metrics.buyAndHoldReturnPct >= 0 ? '+' : '' }}{{ res.metrics.buyAndHoldReturnPct | number:'1.1-1' }}%</span>
          </div>

          <div class="kpi-card">
            <span class="kpi-title">Avg Trade Return</span>
            <span class="kpi-value" [class.positive]="res.metrics.averageTradeReturnPct >= 0" [class.negative]="res.metrics.averageTradeReturnPct < 0">
              {{ res.metrics.averageTradeReturnPct >= 0 ? '+' : '' }}{{ res.metrics.averageTradeReturnPct | number:'1.2-2' }}%
            </span>
            <span class="kpi-sub">Exec: {{ res.executionTimeMs }}ms</span>
          </div>
        </div>

        <!-- Strategy Tabs: Trades List & Equity Breakdown -->
        <div class="trades-table-wrap">
          <table class="trades-table">
            <thead>
              <tr>
                <th>Trade #</th>
                <th>Side</th>
                <th>Entry Date</th>
                <th>Entry Price</th>
                <th>Exit Date</th>
                <th>Exit Price</th>
                <th>Qty</th>
                <th>Return %</th>
                <th>Net P&L (₹)</th>
                <th>Exit Reason</th>
              </tr>
            </thead>
            <tbody>
              @for (trade of res.trades; track trade.id; let idx = $index) {
                <tr [class.win]="trade.netProfit > 0" [class.loss]="trade.netProfit <= 0">
                  <td>#{{ idx + 1 }}</td>
                  <td>
                    <span class="side-badge" [class.long]="trade.side === 'long'" [class.short]="trade.side === 'short'">
                      {{ trade.side | uppercase }}
                    </span>
                  </td>
                  <td>{{ trade.entryTimestamp | date:'dd MMM HH:mm' }}</td>
                  <td>{{ trade.entryPrice | number:'1.2-2' }}</td>
                  <td>{{ trade.exitTimestamp | date:'dd MMM HH:mm' }}</td>
                  <td>{{ trade.exitPrice | number:'1.2-2' }}</td>
                  <td>{{ trade.quantity }}</td>
                  <td class="pnl-cell" [class.pos]="trade.returnPct > 0" [class.neg]="trade.returnPct <= 0">
                    {{ trade.returnPct > 0 ? '+' : '' }}{{ trade.returnPct | number:'1.2-2' }}%
                  </td>
                  <td class="pnl-cell bold" [class.pos]="trade.netProfit > 0" [class.neg]="trade.netProfit <= 0">
                    {{ trade.netProfit > 0 ? '+' : '' }}₹{{ trade.netProfit | number:'1.2-2' }}
                  </td>
                  <td>
                    <span class="reason-tag">{{ trade.exitReason }}</span>
                  </td>
                </tr>
              }
              @if (res.trades.length === 0) {
                <tr>
                  <td colspan="10" class="no-trades">No completed trades triggered for the current parameter set.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <div class="empty-state">
          <span class="empty-icon">📊</span>
          <p class="empty-title">Ready to Backtest</p>
          <p class="empty-desc">Click "▶ Run Strategy" to evaluate {{ strategyState.selectedStrategy().name }} against historical candles with zero look-ahead bias.</p>
        </div>
      }
    </div>
  `,
  styles: [`
    :host {
      display: flex;
      flex-direction: column;
      flex: 1;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    .strategy-lab-container {
      display: flex;
      flex-direction: column;
      flex: 1;
      width: 100%;
      height: 100%;
      background: var(--bg-secondary);
      font-size: 12px;
      overflow: hidden;
    }
    .lab-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px;
      background: var(--bg-tertiary);
      border-bottom: 1px solid var(--border-primary);
      flex-wrap: wrap;
      gap: 8px;
      flex-shrink: 0;
    }
    .left-controls, .right-controls {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .ctrl-label {
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 600;
    }
    .strategy-select {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      color: var(--text-primary);
      border-radius: var(--radius-sm);
      padding: 4px 8px;
      font-size: 11px;
      font-weight: 600;
      outline: none;
      cursor: pointer;
    }
    .num-input {
      width: 75px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      color: var(--text-primary);
      border-radius: var(--radius-sm);
      padding: 3px 6px;
      font-size: 11px;
      outline: none;
      &.small { width: 50px; }
    }
    .divider {
      width: 1px;
      height: 18px;
      background: var(--border-primary);
      margin: 0 4px;
    }
    .toggle-wrap {
      display: flex;
      align-items: center;
      gap: 5px;
      color: var(--text-secondary);
      font-size: 11px;
      cursor: pointer;
    }
    .run-btn {
      background: var(--ascent-brand);
      color: #fff;
      border: none;
      border-radius: var(--radius-sm);
      padding: 5px 14px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      &:hover { background: #1e53e5; }
      &:disabled { opacity: 0.6; cursor: not-allowed; }
    }

    /* KPI Tiles */
    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 6px;
      padding: 6px 12px;
      background: rgba(19, 23, 34, 0.4);
      border-bottom: 1px solid var(--border-primary);
      flex-shrink: 0;
    }
    .kpi-card {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      .kpi-title { font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 600; }
      .kpi-value { font-size: 14px; font-weight: 700; color: var(--text-primary); font-family: var(--font-mono); }
      .kpi-sub { font-size: 10px; color: var(--text-secondary); font-family: var(--font-mono); }
      &.positive .kpi-value { color: var(--color-bull); }
      &.negative .kpi-value { color: var(--color-bear); }
    }

    /* Trades Table */
    .trades-table-wrap {
      flex: 1;
      overflow-y: auto;
      overflow-x: auto;
      min-height: 120px;
      background: var(--bg-primary);
    }
    .trades-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
      th {
        position: sticky;
        top: 0;
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-weight: 600;
        padding: 6px 10px;
        text-align: left;
        border-bottom: 1px solid var(--border-primary);
      }
      td {
        padding: 6px 10px;
        border-bottom: 1px solid rgba(42, 46, 57, 0.4);
        color: var(--text-primary);
        font-family: var(--font-mono);
      }
      tr:hover { background: rgba(41, 98, 255, 0.05); }
      .side-badge {
        padding: 1px 4px;
        border-radius: 2px;
        font-size: 9px;
        font-weight: 700;
        &.long { background: rgba(8, 153, 129, 0.2); color: var(--color-bull); }
        &.short { background: rgba(242, 54, 69, 0.2); color: var(--color-bear); }
      }
      .pnl-cell {
        &.pos { color: var(--color-bull); }
        &.neg { color: var(--color-bear); }
        &.bold { font-weight: 700; }
      }
      .reason-tag {
        font-size: 9px;
        color: var(--text-muted);
        text-transform: capitalize;
      }
      .no-trades {
        text-align: center;
        padding: 24px;
        color: var(--text-muted);
      }
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 40px 20px;
      color: var(--text-secondary);
      text-align: center;
      .empty-icon { font-size: 28px; margin-bottom: 8px; }
      .empty-title { font-size: 13px; font-weight: 700; color: var(--text-primary); margin: 0 0 4px 0; }
      .empty-desc { font-size: 11px; color: var(--text-muted); margin: 0; max-width: 420px; }
    }
  `]
})
export class StrategyLabComponent {
  readonly strategyState = inject(StrategyStateService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly marketData = inject(ChartMarketDataService);

  onCapitalChange(val: number): void {
    this.strategyState.updateConfig({ initialCapital: Number(val) || 100000 });
  }

  onStopChange(val: number): void {
    this.strategyState.updateConfig({ stopLossPct: Number(val) || 0 });
  }

  onTargetChange(val: number): void {
    this.strategyState.updateConfig({ takeProfitPct: Number(val) || 0 });
  }

  executeBacktest(): void {
    const symbol = this.workstation.activeSymbol();
    const timeframe = this.workstation.activeTimeframe();

    this.strategyState.isRunning.set(true);
    this.marketData.getHistoricalCandles(symbol, timeframe, 320).subscribe({
      next: (res) => {
        this.strategyState.runBacktest(res.candles, symbol, timeframe);
      },
      error: () => {
        this.strategyState.isRunning.set(false);
      }
    });
  }
}
