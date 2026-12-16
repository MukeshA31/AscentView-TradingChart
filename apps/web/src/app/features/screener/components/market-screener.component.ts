import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ScreenerStateService } from '../services/screener-state.service';
import { IScreenerMetricData, FilterOperator } from '../models/screener.models';

@Component({
  selector: 'app-market-screener',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="screener-wrapper">
      <!-- Toolbar: Presets & Conjunction & Actions -->
      <div class="screener-toolbar">
        <div class="toolbar-left">
          <span class="toolbar-label">PRESETS:</span>
          @for (preset of screener.presets; track preset.id) {
            <button class="preset-btn" (click)="screener.applyPreset(preset)">
              {{ preset.name }}
            </button>
          }
          <div class="divider"></div>
          <button class="action-btn" (click)="addFilter()">+ Add Filter</button>
          <button class="action-btn danger" (click)="screener.clearRules()" [disabled]="screener.rules().length === 0">
            Reset
          </button>
        </div>

        <div class="toolbar-right">
          <!-- Conjunction (AND / OR) -->
          <div class="conjunction-toggle">
            <span class="label">Match:</span>
            <button 
              class="conj-btn" 
              [class.active]="screener.conjunction() === 'AND'"
              (click)="screener.conjunction.set('AND')">
              ALL (AND)
            </button>
            <button 
              class="conj-btn" 
              [class.active]="screener.conjunction() === 'OR'"
              (click)="screener.conjunction.set('OR')">
              ANY (OR)
            </button>
          </div>

          <button class="save-btn" (click)="promptSaveScreener()">💾 Save Preset</button>
        </div>
      </div>

      <!-- Active Rules Strip -->
      @if (screener.rules().length > 0) {
        <div class="rules-strip">
          @for (rule of screener.rules(); track rule.id; let idx = $index) {
            <div class="rule-chip">
              @if (idx > 0) {
                <span class="rule-conj">{{ screener.conjunction() }}</span>
              }
              <select 
                class="rule-select"
                [ngModel]="rule.field" 
                (ngModelChange)="updateRuleField(rule.id, $event)">
                @for (def of screener.definitions; track def.field) {
                  <option [value]="def.field">{{ def.label }}</option>
                }
              </select>

              <select 
                class="rule-select op"
                [ngModel]="rule.operator" 
                (ngModelChange)="screener.updateFilterRule(rule.id, { operator: $event })">
                <option value="gt">&gt;</option>
                <option value="gte">&ge;</option>
                <option value="lt">&lt;</option>
                <option value="lte">&le;</option>
                <option value="eq">==</option>
                <option value="between">between</option>
                <option value="above_sma20">above SMA 20</option>
                <option value="below_sma20">below SMA 20</option>
                <option value="rsi_oversold">RSI &lt; 30 (Oversold)</option>
                <option value="rsi_overbought">RSI &gt; 70 (Overbought)</option>
              </select>

              @if (rule.operator !== 'above_sma20' && rule.operator !== 'below_sma20' && rule.operator !== 'rsi_oversold' && rule.operator !== 'rsi_overbought') {
                <input 
                  type="text" 
                  class="rule-input" 
                  [ngModel]="rule.value" 
                  (ngModelChange)="screener.updateFilterRule(rule.id, { value: $event })">
              }

              @if (rule.operator === 'between') {
                <span class="and-lbl">and</span>
                <input 
                  type="text" 
                  class="rule-input" 
                  [ngModel]="rule.value2" 
                  (ngModelChange)="screener.updateFilterRule(rule.id, { value2: $event })">
              }

              <button class="rule-del" (click)="screener.removeFilterRule(rule.id)">✕</button>
            </div>
          }
        </div>
      }

      <!-- Results Table -->
      <div class="table-container">
        <table class="screener-table">
          <thead>
            <tr>
              <th (click)="screener.setSorting('symbol')">Symbol {{ getSortIcon('symbol') }}</th>
              <th (click)="screener.setSorting('price')">Last {{ getSortIcon('price') }}</th>
              <th (click)="screener.setSorting('changePercent')">Chg% {{ getSortIcon('changePercent') }}</th>
              <th (click)="screener.setSorting('volume')">Volume {{ getSortIcon('volume') }}</th>
              <th (click)="screener.setSorting('relativeVolume')">RVOL {{ getSortIcon('relativeVolume') }}</th>
              <th (click)="screener.setSorting('rsi')">RSI (14) {{ getSortIcon('rsi') }}</th>
              <th (click)="screener.setSorting('priceVsSma20Percent')">vs SMA 20 {{ getSortIcon('priceVsSma20Percent') }}</th>
              <th (click)="screener.setSorting('peRatio')">P/E {{ getSortIcon('peRatio') }}</th>
              <th>Sector / Market</th>
              <th class="actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            @if (screener.results().items.length === 0) {
              <tr>
                <td colspan="10" class="empty-state">
                  No matching instruments found for the active filter rules.
                </td>
              </tr>
            } @else {
              @for (row of screener.results().items; track row.symbol) {
                <tr class="table-row">
                  <td class="symbol-cell" (click)="screener.openChartForSymbol(row.symbol)">
                    <div class="sym-name-wrap">
                      <span class="sym-bold">{{ row.symbol }}</span>
                      <span class="comp-sub">{{ row.name }}</span>
                    </div>
                  </td>
                  <td class="mono-cell font-bold">{{ row.price | number:'1.2-2' }}</td>
                  <td>
                    <span class="pct-pill" [class.bull]="row.change >= 0" [class.bear]="row.change < 0">
                      {{ row.change >= 0 ? '+' : '' }}{{ row.changePercent | number:'1.2-2' }}%
                    </span>
                  </td>
                  <td class="mono-cell">{{ row.volume | number }}</td>
                  <td>
                    <span class="rvol-badge" [class.hot]="row.relativeVolume >= 1.5">
                      {{ row.relativeVolume | number:'1.2-2' }}x
                    </span>
                  </td>
                  <td>
                    <span class="rsi-badge" [class.oversold]="row.rsi < 30" [class.overbought]="row.rsi > 70">
                      {{ row.rsi | number:'1.1-1' }}
                    </span>
                  </td>
                  <td class="mono-cell" [class.bull]="row.priceVsSma20Percent >= 0" [class.bear]="row.priceVsSma20Percent < 0">
                    {{ row.priceVsSma20Percent >= 0 ? '+' : '' }}{{ row.priceVsSma20Percent | number:'1.2-2' }}%
                  </td>
                  <td class="mono-cell">{{ row.peRatio > 0 ? (row.peRatio | number:'1.1-1') : '—' }}</td>
                  <td class="sector-cell">{{ row.sector }}</td>
                  <td class="actions-col">
                    <button class="tbl-btn" (click)="screener.openChartForSymbol(row.symbol)" title="Open in Chart">
                      📈 Chart
                    </button>
                    <button class="tbl-btn" (click)="screener.addToWatchlist(row.symbol)" title="Add to Watchlist">
                      + Watchlist
                    </button>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      <!-- Table Footer / Pagination -->
      <div class="screener-footer">
        <span class="count-badge">
          Showing {{ screener.results().items.length }} of {{ screener.results().total }} results
        </span>
        <div class="pagination">
          <button 
            class="page-btn" 
            [disabled]="screener.page() <= 1"
            (click)="screener.page.set(screener.page() - 1)">
            ◀ Prev
          </button>
          <span class="page-num">Page {{ screener.page() }} / {{ screener.results().totalPages }}</span>
          <button 
            class="page-btn" 
            [disabled]="screener.page() >= screener.results().totalPages"
            (click)="screener.page.set(screener.page() + 1)">
            Next ▶
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--bg-primary);
    }
    .screener-wrapper {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    .screener-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 12px;
      background: var(--bg-secondary);
      border-bottom: 1px solid var(--border-primary);
      gap: 12px;
      flex-wrap: wrap;
    }
    .toolbar-left, .toolbar-right {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .toolbar-label {
      font-size: 10px;
      font-weight: 700;
      color: var(--text-muted);
      letter-spacing: 0.5px;
    }
    .preset-btn {
      padding: 3px 8px;
      font-size: 11px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      color: var(--text-secondary);
      cursor: pointer;
      &:hover { color: var(--text-primary); border-color: var(--ascent-brand); }
    }
    .divider {
      width: 1px;
      height: 16px;
      background: var(--border-primary);
      margin: 0 4px;
    }
    .action-btn, .save-btn {
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 600;
      background: var(--bg-tertiary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      color: var(--text-primary);
      cursor: pointer;
      &:hover { background: var(--bg-active); border-color: var(--ascent-brand); }
      &.danger { color: var(--color-bear); &:hover { border-color: var(--color-bear); } }
    }
    .conjunction-toggle {
      display: flex;
      align-items: center;
      gap: 4px;
      .label { font-size: 11px; color: var(--text-muted); }
      .conj-btn {
        padding: 3px 6px;
        font-size: 10px;
        background: var(--bg-primary);
        border: 1px solid var(--border-primary);
        color: var(--text-secondary);
        border-radius: 2px;
        cursor: pointer;
        &.active {
          background: rgba(41, 98, 255, 0.15);
          color: var(--ascent-brand);
          font-weight: 700;
          border-color: var(--ascent-brand);
        }
      }
    }
    .rules-strip {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      background: var(--bg-primary);
      border-bottom: 1px solid var(--border-subtle);
      overflow-x: auto;
      flex-wrap: wrap;
    }
    .rule-chip {
      display: flex;
      align-items: center;
      gap: 4px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 3px 6px;
      font-size: 11px;
      .rule-conj { font-weight: 700; font-size: 10px; color: var(--ascent-brand); }
      .rule-select, .rule-input {
        background: var(--bg-primary);
        border: 1px solid var(--border-primary);
        color: var(--text-primary);
        font-size: 11px;
        border-radius: 2px;
        padding: 2px 4px;
        outline: none;
      }
      .rule-input { width: 60px; font-family: var(--font-mono); }
      .rule-del {
        background: none;
        border: none;
        color: var(--text-muted);
        cursor: pointer;
        font-size: 10px;
        &:hover { color: var(--color-bear); }
      }
    }
    .table-container {
      flex: 1;
      overflow-y: auto;
    }
    .screener-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
      text-align: left;
      thead {
        background: var(--bg-secondary);
        position: sticky;
        top: 0;
        z-index: 2;
        tr th {
          padding: 8px 10px;
          border-bottom: 1px solid var(--border-primary);
          color: var(--text-muted);
          font-weight: 600;
          font-size: 10px;
          cursor: pointer;
          white-space: nowrap;
          &:hover { color: var(--text-primary); }
        }
      }
      tbody tr {
        border-bottom: 1px solid var(--border-subtle);
        transition: background 0.1s ease;
        &:hover { background: var(--bg-tertiary); }
        td {
          padding: 7px 10px;
          white-space: nowrap;
        }
      }
    }
    .symbol-cell {
      cursor: pointer;
      .sym-name-wrap {
        display: flex;
        flex-direction: column;
        .sym-bold { font-weight: 700; color: var(--text-primary); }
        .comp-sub { font-size: 9px; color: var(--text-muted); }
      }
    }
    .mono-cell {
      font-family: var(--font-mono);
      font-size: 11px;
      &.font-bold { font-weight: 600; color: var(--text-primary); }
      &.bull { color: var(--color-bull); }
      &.bear { color: var(--color-bear); }
    }
    .pct-pill {
      font-family: var(--font-mono);
      font-weight: 600;
      font-size: 10px;
      padding: 2px 5px;
      border-radius: 2px;
      &.bull { color: var(--color-bull); background: var(--color-bull-glow); }
      &.bear { color: var(--color-bear); background: var(--color-bear-glow); }
    }
    .rvol-badge {
      font-family: var(--font-mono);
      font-size: 10px;
      padding: 2px 4px;
      border-radius: 2px;
      background: var(--bg-primary);
      &.hot { background: rgba(245, 166, 35, 0.2); color: #f5a623; font-weight: 700; }
    }
    .rsi-badge {
      font-family: var(--font-mono);
      font-size: 10px;
      &.oversold { color: var(--color-bull); font-weight: 700; }
      &.overbought { color: var(--color-bear); font-weight: 700; }
    }
    .sector-cell {
      font-size: 10px;
      color: var(--text-secondary);
    }
    .actions-col {
      text-align: right;
    }
    .tbl-btn {
      padding: 2px 6px;
      font-size: 10px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: 2px;
      color: var(--text-secondary);
      cursor: pointer;
      margin-left: 4px;
      &:hover { color: var(--ascent-brand); border-color: var(--ascent-brand); }
    }
    .empty-state {
      text-align: center;
      padding: 30px;
      color: var(--text-muted);
    }
    .screener-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 12px;
      background: var(--bg-secondary);
      border-top: 1px solid var(--border-primary);
      font-size: 11px;
      color: var(--text-muted);
    }
    .pagination {
      display: flex;
      align-items: center;
      gap: 8px;
      .page-btn {
        background: var(--bg-primary);
        border: 1px solid var(--border-primary);
        border-radius: 2px;
        color: var(--text-secondary);
        padding: 2px 6px;
        font-size: 10px;
        cursor: pointer;
        &:hover:not(:disabled) { color: var(--text-primary); }
        &:disabled { opacity: 0.4; cursor: default; }
      }
      .page-num { font-size: 10px; font-family: var(--font-mono); }
    }
  `]
})
export class MarketScreenerComponent {
  readonly screener = inject(ScreenerStateService);

  addFilter(): void {
    this.screener.addFilterRule('changePercent', 'gt', 0);
  }

  updateRuleField(ruleId: string, newField: string): void {
    const def = this.screener.definitions.find(d => d.field === newField);
    const defaultOp: FilterOperator = def ? def.operators[0] : 'gt';
    this.screener.updateFilterRule(ruleId, { field: newField, operator: defaultOp, value: 0 });
  }

  promptSaveScreener(): void {
    const name = prompt('Enter Preset Name:', `Screener ${this.screener.savedScreeners().length + 1}`);
    if (name && name.trim()) {
      this.screener.saveCurrentScreener(name.trim());
    }
  }

  getSortIcon(field: string): string {
    if (this.screener.sortBy() !== field) return '';
    return this.screener.sortDir() === 'asc' ? '▲' : '▼';
  }
}
