import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { WorkstationStateService } from '../core/state/workstation.state';
import { DrawingStateService } from '../features/chart/drawing/services/drawing-state.service';
import { WatchlistStateService } from '../features/watchlist/services/watchlist-state.service';
import { InstrumentSearchService } from '../features/watchlist/services/instrument-search.service';
import { SymbolSearchModalComponent } from '../features/watchlist/components/symbol-search-modal.component';
import { AlertStateService } from '../features/alerts/services/alert-state.service';
import { AlertModalComponent } from '../features/alerts/components/alert-modal.component';
import { MarketOverviewDockComponent } from '../features/market-tools/components/market-overview-dock.component';
import { EconomicCalendarDockComponent } from '../features/market-tools/components/economic-calendar-dock.component';
import { AIAssistantDockComponent } from '../features/ai-assistant/components/ai-assistant-dock.component';
import { IAlertConfig } from '../features/alerts/models/alert.models';
import { WatchlistSortField } from '../features/watchlist/models/watchlist.models';

@Component({
  selector: 'app-right-dock',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SymbolSearchModalComponent,
    AlertModalComponent,
    MarketOverviewDockComponent,
    EconomicCalendarDockComponent,
    AIAssistantDockComponent
  ],
  template: `
    <aside class="right-dock">
      <!-- Icon Navigation Bar (Tactile Glass Rail) -->
      <div class="dock-nav">
        <!-- Watchlist -->
        <button 
          class="nav-btn" 
          [class.active]="state.activeDockTab() === 'watchlist'"
          (click)="state.toggleDockTab('watchlist')"
          title="Watchlist & Market Quotes">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="8" y1="6" x2="21" y2="6"/>
            <line x1="8" y1="12" x2="21" y2="12"/>
            <line x1="8" y1="18" x2="21" y2="18"/>
            <line x1="3" y1="6" x2="3.01" y2="6"/>
            <line x1="3" y1="12" x2="3.01" y2="12"/>
            <line x1="3" y1="18" x2="3.01" y2="18"/>
          </svg>
        </button>

        <!-- Alerts -->
        <button 
          class="nav-btn badge-btn" 
          [class.active]="state.activeDockTab() === 'alerts'"
          (click)="state.toggleDockTab('alerts')"
          title="Price & Technical Alerts">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          @if (alertState.activeCount() > 0) {
            <span class="count-badge">{{ alertState.activeCount() }}</span>
          }
        </button>

        <!-- Order Flow / Order Blocks -->
        <button
          class="nav-btn"
          [class.active]="showOrderFlow()"
          (click)="toggleOrderFlowPanel()"
          title="Order Flow & Order Block Ranking">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="7" height="6" rx="1"/>
            <rect x="14" y="14" width="7" height="6" rx="1"/>
            <path d="M10 7h4v10"/>
          </svg>
        </button>

        <!-- Market Overview -->
        <button 
          class="nav-btn" 
          [class.active]="state.activeDockTab() === 'overview'"
          (click)="state.toggleDockTab('overview')"
          title="Market Overview & Breadth">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="20" x2="18" y2="10"/>
            <line x1="12" y1="20" x2="12" y2="4"/>
            <line x1="6" y1="20" x2="6" y2="14"/>
          </svg>
        </button>

        <!-- Calendar -->
        <button 
          class="nav-btn" 
          [class.active]="state.activeDockTab() === 'calendar'"
          (click)="state.toggleDockTab('calendar')"
          title="Economic Calendar">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
            <line x1="16" y1="2" x2="16" y2="6"/>
            <line x1="8" y1="2" x2="8" y2="6"/>
            <line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
        </button>

        <!-- AI Assistant -->
        <button 
          class="nav-btn" 
          [class.active]="state.activeDockTab() === 'ai-assistant'"
          (click)="state.toggleDockTab('ai-assistant')"
          title="AscentView AI Assistant">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>
          </svg>
        </button>

        <!-- News -->
        <button 
          class="nav-btn" 
          [class.active]="state.activeDockTab() === 'news'"
          (click)="state.toggleDockTab('news')"
          title="Market News & Feed">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/>
            <path d="M18 14h-8"/>
            <path d="M15 18h-5"/>
            <path d="M10 6h8v4h-8V6Z"/>
          </svg>
        </button>

        <!-- Object Tree -->
        <button 
          class="nav-btn" 
          [class.active]="state.activeDockTab() === 'object-tree'"
          (click)="state.toggleDockTab('object-tree')"
          title="Object Tree & Drawings">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="12 2 2 7 12 12 22 7 12 2"/>
            <polyline points="2 17 12 22 22 17"/>
            <polyline points="2 12 12 17 22 12"/>
          </svg>
        </button>
      </div>

      <!-- Panel Content -->
      @if (state.activeDockTab(); as activeTab) {
        <div class="dock-content">
          <div class="panel-header">
            <span class="title">{{ activeTab | uppercase }}</span>
            <button class="close-btn" (click)="state.toggleDockTab(null)">✕</button>
          </div>

          <div class="panel-body">
            @if (activeTab === 'watchlist') {
              <div class="watchlist-container">
                <!-- Watchlist Dropdown Header & Actions -->
                <div class="wl-controls">
                  <select 
                    class="wl-select" 
                    [ngModel]="watchlist.activeWatchlistId()" 
                    (ngModelChange)="watchlist.activeWatchlistId.set($event)">
                    @for (w of watchlist.watchlists(); track w.id) {
                      <option [value]="w.id">{{ w.name }}</option>
                    }
                  </select>
                  <div class="wl-btn-group">
                    <button class="icon-btn" (click)="promptNewWatchlist()" title="New Watchlist">
                      <svg class="mini-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    </button>
                    <button class="icon-btn" (click)="showSymbolSearch.set(true)" title="Add Symbol to Watchlist">
                      <svg class="mini-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    </button>
                    <button class="icon-btn" (click)="promptRenameWatchlist()" title="Rename">
                      <svg class="mini-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                    </button>
                    @if (watchlist.watchlists().length > 1) {
                      <button class="icon-btn danger" (click)="watchlist.deleteWatchlist(watchlist.activeWatchlistId())" title="Delete">
                        <svg class="mini-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                      </button>
                    }
                  </div>
                </div>

                <!-- Filter & Search Box -->
                <div class="wl-search-wrap">
                  <input 
                    type="text" 
                    class="wl-search-input" 
                    [ngModel]="watchlist.filterQuery()" 
                    (ngModelChange)="watchlist.filterQuery.set($event)"
                    placeholder="Filter current list...">
                  @if (watchlist.filterQuery()) {
                    <button class="clear-filter" (click)="watchlist.filterQuery.set('')">✕</button>
                  }
                </div>

                <!-- Table Header Columns -->
                <div class="wl-columns-header">
                  <span class="col sym-col" (click)="watchlist.setSorting('symbol')">
                    Symbol {{ getSortIcon('symbol') }}
                  </span>
                  <span class="col price-col" (click)="watchlist.setSorting('price')">
                    Last {{ getSortIcon('price') }}
                  </span>
                  <span class="col chg-col" (click)="watchlist.setSorting('changePercent')">
                    Chg% {{ getSortIcon('changePercent') }}
                  </span>
                </div>

                <!-- Watchlist Items Rows -->
                <div class="watchlist-items">
                  @for (item of watchlist.displayItems(); track item.symbol; let idx = $index) {
                    <div 
                      class="watchlist-row" 
                      [class.selected]="state.activeSymbol() === item.symbol"
                      (click)="watchlist.selectSymbol(item.symbol)">
                      <div class="sym-col">
                        <div class="sym-top">
                          <span class="sym">{{ item.symbol }}</span>
                          @if (searchService.isFavorite(item.symbol)) {
                            <span class="star-icon">★</span>
                          }
                        </div>
                        <span class="desc">{{ item.name }}</span>
                      </div>
                      <div class="price-col">
                        <span class="price">{{ item.price | number:'1.2-2' }}</span>
                        <span class="vol-label">{{ item.volume | number }}</span>
                      </div>
                      <div class="chg-col">
                        <span class="chg" [class.bull]="item.change >= 0" [class.bear]="item.change < 0">
                          {{ item.change >= 0 ? '+' : '' }}{{ item.changePercent | number:'1.2-2' }}%
                        </span>
                        <button 
                          class="remove-row-btn" 
                          (click)="watchlist.removeSymbol(item.symbol); $event.stopPropagation()" 
                          title="Remove">
                          ✕
                        </button>
                      </div>
                    </div>
                  }
                </div>

                <!-- Market Information Card (Compact Stitch Card) -->
                @if (activeMarketQuote(); as q) {
                  <article class="market-info-card">
                    <header class="mi-header">
                      <span class="mi-title">Market Info</span>
                      <span class="mi-chg" [class.bull]="q.change >= 0" [class.bear]="q.change < 0">
                        {{ q.change >= 0 ? '+' : '' }}{{ q.change | number:'1.2-2' }} ({{ q.change >= 0 ? '+' : '' }}{{ q.changePercent | number:'1.2-2' }}%)
                      </span>
                    </header>
                    <div class="mi-grid">
                      <div class="mi-col">
                        <span class="mi-lbl">Day Range</span>
                        <span class="mi-val">{{ q.low | number:'1.2-2' }} – {{ q.high | number:'1.2-2' }}</span>
                      </div>
                      <div class="mi-col right">
                        <span class="mi-lbl">Volume</span>
                        <span class="mi-val">{{ q.volume | number }}</span>
                      </div>
                    </div>
                  </article>
                }
              </div>
            } @else if (activeTab === 'alerts') {
              <!-- Alerts Management Subsystem -->
              <div class="alerts-container">
                <!-- Alerts Header Bar -->
                <div class="alerts-header">
                  <div class="filter-pills">
                    <button 
                      class="pill" 
                      [class.active]="alertState.activeFilter() === 'all'"
                      (click)="alertState.activeFilter.set('all')">
                      All ({{ alertState.alerts().length }})
                    </button>
                    <button 
                      class="pill" 
                      [class.active]="alertState.activeFilter() === 'active'"
                      (click)="alertState.activeFilter.set('active')">
                      Active ({{ alertState.activeCount() }})
                    </button>
                    <button 
                      class="pill" 
                      [class.active]="alertState.activeFilter() === 'triggered'"
                      (click)="alertState.activeFilter.set('triggered')">
                      Triggered
                    </button>
                  </div>

                  <button class="add-alert-btn" (click)="openCreateAlertModal()">+ New Alert</button>
                </div>

                <!-- Alerts List -->
                <div class="alerts-list">
                  @if (alertState.filteredAlerts().length === 0) {
                    <div class="empty-state">
                      <span>No alerts matching filter. Click "+ New Alert" to create one.</span>
                    </div>
                  } @else {
                    @for (alert of alertState.filteredAlerts(); track alert.id) {
                      <div class="alert-card" [class.paused]="alert.status === 'paused'" [class.triggered]="alert.status === 'triggered'">
                        <div class="card-header">
                          <div class="sym-status">
                            <span class="sym">{{ alert.symbol }}</span>
                            <span class="status-pill" [class]="alert.status">{{ alert.status }}</span>
                          </div>
                          <div class="card-actions">
                            <button class="card-btn" (click)="alertState.togglePause(alert.id)" [title]="alert.status === 'active' ? 'Pause' : 'Resume'">
                              {{ alert.status === 'active' ? '⏸' : '▶' }}
                            </button>
                            <button class="card-btn" (click)="openEditAlertModal(alert)" title="Edit">✏️</button>
                            <button class="card-btn danger" (click)="alertState.deleteAlert(alert.id)" title="Delete">🗑️</button>
                          </div>
                        </div>

                        <div class="card-body">
                          <span class="alert-name">{{ alert.name }}</span>
                          <span class="condition-desc">
                            {{ formatCondition(alert) }}
                          </span>
                        </div>

                        <div class="card-footer">
                          <span class="freq-tag">{{ alert.frequency === 'once' ? 'Only Once' : 'Every Time' }}</span>
                          @if (alert.lastTriggeredAt) {
                            <span class="last-trig">Triggered: {{ alert.lastTriggeredAt | date:'HH:mm:ss' }}</span>
                          }
                        </div>
                      </div>
                    }
                  }
                </div>

                <!-- Alert History Logs Section -->
                @if (alertState.alertHistory().length > 0) {
                  <div class="history-section">
                    <div class="history-hdr">
                      <span>Trigger History ({{ alertState.alertHistory().length }})</span>
                      <button class="clear-hist" (click)="alertState.clearHistory()">Clear</button>
                    </div>
                    <div class="history-items">
                      @for (log of alertState.alertHistory(); track log.id) {
                        <div class="hist-row">
                          <div class="hist-top">
                            <span class="hist-sym">{{ log.symbol }}</span>
                            <span class="hist-time">{{ log.triggeredAt | date:'HH:mm:ss' }}</span>
                          </div>
                          <span class="hist-msg">{{ log.message }}</span>
                          <span class="hist-val">Triggered at: {{ log.triggeredPrice | number:'1.2-2' }}</span>
                        </div>
                      }
                    </div>
                  </div>
                }
              </div>
            } @else if (activeTab === 'object-tree') {
              <div class="object-tree-panel">
                <div class="tree-header">
                  <span>Drawings ({{ drawingState.drawings().length }})</span>
                  @if (drawingState.drawings().length > 0) {
                    <button class="clear-btn" (click)="drawingState.clearAll()">Clear All</button>
                  }
                </div>

                @if (drawingState.drawings().length === 0) {
                  <div class="empty-hint">No drawings on the chart yet. Select a tool from the left toolbar.</div>
                } @else {
                  <div class="drawing-list">
                    @for (draw of drawingState.drawings(); track draw.id) {
                      <div 
                        class="tree-item" 
                        [class.selected]="draw.selected"
                        (click)="drawingState.selectDrawing(draw.id)">
                        <span class="color-tag" [style.background-color]="draw.style.strokeColor"></span>
                        <span class="draw-name">{{ draw.name }}</span>
                        
                        <div class="item-actions">
                          <button class="action-btn" (click)="drawingState.toggleLock(draw.id); $event.stopPropagation()">
                            {{ draw.locked ? '🔒' : '🔓' }}
                          </button>
                          <button class="action-btn" (click)="drawingState.toggleVisibility(draw.id); $event.stopPropagation()">
                            {{ draw.visible ? '👁️' : '🙈' }}
                          </button>
                          <button class="action-btn danger" (click)="drawingState.deleteDrawing(draw.id); $event.stopPropagation()">
                            ✕
                          </button>
                        </div>
                      </div>
                    }
                  </div>
                }
              </div>
            } @else if (showOrderFlow()) {
              <div class="of-panel" style="padding: 10px; display: flex; flex-direction: column; gap: 8px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong style="font-size:12px;">Order Flow &amp; OB Ranking</strong>
                  <button type="button" (click)="loadOrderFlowRankings()" style="font-size:11px; padding:2px 8px; cursor:pointer;">Refresh</button>
                </div>
                @for (r of orderFlowRankings(); track r.symbol) {
                  <button
                    type="button"
                    (click)="selectOrderFlowSymbol(r.symbol)"
                    style="text-align:left; padding:6px 8px; border-radius:4px; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.04); color:inherit; cursor:pointer;">
                    <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:600;">
                      <span>#{{ r.rank }} {{ r.symbol }}</span>
                      <span>{{ r.bias }} ({{ r.score }})</span>
                    </div>
                    <div style="font-size:10px; opacity:0.8; margin-top:2px;">
                      VWAP: {{ r.metrics.vwap }} · POC: {{ r.metrics.poc }} · Buy: {{ r.metrics.buyPct }}% · CVD: {{ r.metrics.cvd }}
                    </div>
                  </button>
                } @empty {
                  <div style="font-size:11px; opacity:0.7;">Click Refresh to load order-flow rankings.</div>
                }
              </div>
            } @else if (activeTab === 'overview') {
              <app-market-overview-dock></app-market-overview-dock>
            } @else if (activeTab === 'calendar') {
              <app-economic-calendar-dock></app-economic-calendar-dock>
            } @else if (activeTab === 'ai-assistant') {
              <app-ai-assistant-dock></app-ai-assistant-dock>
            } @else {
              <div class="placeholder">
                <span>{{ activeTab | titlecase }} Panel Active</span>
              </div>
            }
          </div>
        </div>
      }

      <!-- Modals -->
      @if (showSymbolSearch()) {
        <app-symbol-search-modal (close)="showSymbolSearch.set(false)"></app-symbol-search-modal>
      }

      @if (showAlertModal()) {
        <app-alert-modal [editAlert]="selectedAlertForEdit()" (close)="showAlertModal.set(false)"></app-alert-modal>
      }
    </aside>
  `,
  styles: [`
    :host {
      display: flex;
      flex-shrink: 0;
      height: 100%;
      z-index: 5;
    }
    .right-dock {
      display: flex;
      background: var(--glass-surface-panel);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border-left: 1px solid var(--border-primary);
      box-shadow: -2px 0 16px rgba(0, 0, 0, 0.35), var(--rim-highlight);
      height: 100%;
    }
    .dock-nav {
      width: 44px;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 10px 0;
      gap: 6px;
      border-right: 1px solid var(--border-primary);
      background: var(--glass-surface-base);
    }
    .nav-btn {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--radius-sm);
      color: var(--text-secondary);
      position: relative;
      background: transparent;
      border: 1px solid transparent;
      cursor: pointer;
      transition: all 0.12s ease;
      .svg-icon {
        width: 17px;
        height: 17px;
        stroke: currentColor;
      }
      &:hover {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      &.active {
        background: var(--accent-container);
        color: var(--accent-primary);
        border-color: var(--border-elevated);
        box-shadow: var(--shadow-sm);
        .svg-icon {
          stroke: var(--accent-primary);
        }
      }
      &.badge-btn .count-badge {
        position: absolute;
        top: 2px;
        right: 2px;
        background: var(--accent-gold);
        color: var(--accent-on-container);
        font-size: 8px;
        font-weight: 700;
        padding: 1px 4px;
        border-radius: var(--radius-pill);
      }
    }
    .dock-content {
      width: var(--dock-right-width);
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--glass-surface-panel);
    }
    .panel-header {
      height: 38px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--border-primary);
      background: var(--glass-surface-base);
      .title {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.6px;
        color: var(--text-primary);
      }
      .close-btn {
        font-size: 12px;
        color: var(--text-muted);
        cursor: pointer;
        padding: 4px;
        border-radius: var(--radius-xs);
        transition: all 0.15s ease;
        &:hover {
          color: var(--text-primary);
          background: var(--glass-surface-pill-hover);
        }
      }
    }
    .panel-body {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
    }

    /* Alerts Subsystem Styling */
    .alerts-container {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    .alerts-header {
      padding: 8px 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: var(--glass-surface-base);
      border-bottom: 1px solid var(--border-primary);
      .filter-pills {
        display: flex;
        background: var(--bg-secondary);
        padding: 2px;
        border-radius: var(--radius-pill);
        border: 1px solid var(--border-primary);
        gap: 2px;
        .pill {
          padding: 3px 8px;
          font-size: 10px;
          border-radius: var(--radius-pill);
          color: var(--text-secondary);
          background: transparent;
          border: 1px solid transparent;
          cursor: pointer;
          transition: all 0.14s ease;
          &:hover {
            color: var(--text-primary);
          }
          &.active {
            background: var(--accent-container);
            color: var(--accent-on-container);
            border-color: var(--border-elevated);
            font-weight: 600;
          }
        }
      }
      .add-alert-btn {
        padding: 4px 10px;
        background: var(--accent-primary);
        color: var(--accent-on-primary);
        font-size: 10px;
        font-weight: 600;
        border-radius: var(--radius-pill);
        border: 1px solid var(--border-elevated);
        box-shadow: var(--shadow-sm);
        cursor: pointer;
        transition: all 0.15s ease;
        &:hover {
          filter: brightness(1.08);
        }
      }
    }
    .alerts-list {
      flex: 1;
      overflow-y: auto;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .alert-card {
      background: var(--glass-surface-base);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-sm), var(--rim-highlight-soft);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      transition: all 0.16s ease;
      &:hover {
        border-color: var(--border-elevated);
        box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4), var(--rim-highlight);
        transform: translateY(-1px);
      }
      &.paused { opacity: 0.55; }
      &.triggered { border-color: #f5a623; }
      .card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        .sym-status {
          display: flex;
          align-items: center;
          gap: 6px;
          .sym { font-weight: 700; font-size: 12px; color: var(--text-primary); }
          .status-pill {
            font-size: 8px;
            padding: 2px 6px;
            border-radius: var(--radius-pill);
            font-weight: 700;
            text-transform: uppercase;
            &.active {
              background: var(--accent-lime-surface);
              color: var(--accent-lime);
              border: 1px solid rgba(163, 230, 53, 0.35);
            }
            &.paused { background: var(--bg-tertiary); color: var(--text-muted); }
            &.triggered { background: rgba(245, 166, 35, 0.2); color: #f5a623; border: 1px solid rgba(245, 166, 35, 0.4); }
          }
        }
        .card-actions {
          display: flex;
          gap: 4px;
          .card-btn {
            font-size: 11px;
            color: var(--text-muted);
            cursor: pointer;
            padding: 2px;
            border-radius: var(--radius-xs);
            &:hover { color: var(--text-primary); background: var(--glass-surface-pill-hover); }
            &.danger:hover { color: var(--color-bear); }
          }
        }
      }
      .card-body {
        display: flex;
        flex-direction: column;
        gap: 2px;
        .alert-name { font-size: 11px; font-weight: 500; color: var(--text-primary); }
        .condition-desc { font-size: 10px; color: var(--accent-sky); font-family: var(--font-mono); }
      }
      .card-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 9px;
        color: var(--text-muted);
        border-top: 1px solid var(--border-subtle);
        padding-top: 5px;
        margin-top: 3px;
      }
    }
    .history-section {
      max-height: 140px;
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--border-primary);
      background: var(--bg-secondary);
      .history-hdr {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 4px 8px;
        font-size: 10px;
        font-weight: 600;
        color: var(--text-muted);
        border-bottom: 1px solid var(--border-subtle);
        .clear-hist { color: var(--color-bear); font-size: 9px; cursor: pointer; }
      }
      .history-items {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }
      .hist-row {
        padding: 4px 8px;
        border-bottom: 1px solid var(--border-subtle);
        display: flex;
        flex-direction: column;
        gap: 1px;
        font-size: 9px;
        .hist-top {
          display: flex;
          justify-content: space-between;
          .hist-sym { font-weight: 600; color: var(--text-primary); }
          .hist-time { color: var(--text-muted); font-family: var(--font-mono); }
        }
        .hist-msg { color: var(--text-secondary); }
        .hist-val { color: var(--ascent-brand); font-family: var(--font-mono); }
      }
    }

    /* Watchlist UI Styling */
    .watchlist-container {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    .wl-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      gap: 8px;
      border-bottom: 1px solid var(--border-primary);
      background: var(--glass-surface-base);
      .wl-select {
        flex: 1;
        background: var(--glass-surface-panel);
        color: var(--text-primary);
        border: 1px solid var(--border-elevated);
        border-radius: var(--radius-pill);
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 600;
        outline: none;
        box-shadow: var(--shadow-sm), var(--rim-highlight-soft);
      }
      .wl-btn-group {
        display: flex;
        gap: 4px;
        .icon-btn {
          width: 26px;
          height: 26px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: var(--bg-primary);
          border: 1px solid var(--border-primary);
          border-radius: var(--radius-xs);
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.12s ease;
          .mini-svg { width: 13px; height: 13px; }
          &:hover {
            color: var(--accent-primary);
            border-color: var(--accent-gold);
            background: var(--bg-tertiary);
          }
          &.danger:hover { color: var(--color-bear); }
        }
      }
    }
    .wl-search-wrap {
      padding: 8px 12px;
      display: flex;
      position: relative;
      background: var(--bg-secondary);
      border-bottom: 1px solid var(--border-subtle);
      .wl-search-input {
        width: 100%;
        background: var(--bg-primary);
        border: 1px solid var(--border-primary);
        border-radius: var(--radius-sm);
        padding: 6px 28px 6px 10px;
        color: var(--text-primary);
        font-size: 12px;
        outline: none;
        &:focus {
          border-color: var(--accent-gold);
        }
      }
      .clear-filter {
        position: absolute;
        right: 20px;
        top: 13px;
        background: none;
        border: none;
        color: var(--text-muted);
        font-size: 10px;
        cursor: pointer;
      }
    }
    .wl-columns-header {
      display: flex;
      padding: 6px 12px;
      background: var(--bg-tertiary);
      border-bottom: 1px solid var(--border-primary);
      font-size: 11px;
      font-weight: 500;
      color: var(--text-secondary);
      .col {
        cursor: pointer;
        &:hover { color: var(--text-primary); }
      }
      .sym-col { flex: 1.2; }
      .price-col { flex: 1; text-align: right; }
      .chg-col { flex: 1; text-align: right; }
    }
    .watchlist-items {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      padding: 0;
      gap: 0;
    }
    .watchlist-row {
      display: flex;
      align-items: center;
      padding: 8px 12px;
      border-bottom: 1px solid var(--border-subtle);
      border-left: 2px solid transparent;
      cursor: pointer;
      transition: background-color 0.12s ease;
      &:hover {
        background: var(--bg-tertiary);
        .remove-row-btn { opacity: 1; }
      }
      &.selected {
        background: var(--accent-lime-surface);
        border-left: 2px solid var(--accent-gold);
      }
      .sym-col {
        flex: 1.2;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        .sym-top {
          display: flex;
          align-items: center;
          gap: 4px;
          .sym { font-weight: 600; font-size: 12px; color: var(--text-primary); }
          .star-icon { font-size: 9px; color: var(--accent-gold); }
        }
        .desc { font-size: 11px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      }
      .price-col {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        .price { font-family: var(--font-mono); font-size: 12px; font-weight: 500; color: var(--text-primary); font-variant-numeric: tabular-nums; }
        .vol-label { font-size: 10px; color: var(--text-muted); font-family: var(--font-mono); }
      }
      .chg-col {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 4px;
        .chg {
          font-family: var(--font-mono);
          font-size: 11px;
          font-weight: 500;
          padding: 2px 6px;
          border-radius: var(--radius-xs);
          font-variant-numeric: tabular-nums;
          &.bull { color: var(--color-on-bull); background: var(--color-bull); }
          &.bear { color: var(--color-on-bear); background: var(--color-bear); }
        }
        .remove-row-btn {
          opacity: 0;
          background: none;
          border: none;
          color: var(--text-muted);
          font-size: 9px;
          cursor: pointer;
          &:hover { color: var(--color-bear); }
        }
      }
    }
    .market-info-card {
      margin: 8px;
      padding: 10px 12px;
      border-radius: var(--radius-md);
      background: var(--glass-surface-panel);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border: 1px solid var(--border-primary);
      box-shadow: var(--shadow-glass);
      display: flex;
      flex-direction: column;
      gap: 6px;
      .mi-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        .mi-title { font-size: 12px; font-weight: 600; color: var(--text-primary); }
        .mi-chg {
          font-family: var(--font-mono);
          font-size: 11px;
          font-variant-numeric: tabular-nums;
          color: var(--text-accent);
        }
      }
      .mi-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        .mi-col {
          display: flex;
          flex-direction: column;
          &.right { text-align: right; }
          .mi-lbl { font-size: 11px; color: var(--text-secondary); }
          .mi-val { font-family: var(--font-mono); font-size: 11px; color: var(--text-primary); font-variant-numeric: tabular-nums; }
        }
      }
    }

    /* Object Tree Panel */
    .object-tree-panel {
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tree-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-secondary);
      border-bottom: 1px solid var(--border-subtle);
      padding-bottom: 6px;
      .clear-btn { color: var(--color-bear); font-size: 10px; cursor: pointer; }
    }
    .empty-hint {
      font-size: 11px;
      color: var(--text-muted);
      text-align: center;
      padding: 16px 8px;
      line-height: 1.4;
    }
    .tree-item {
      display: flex;
      align-items: center;
      padding: 6px 8px;
      border-radius: var(--radius-sm);
      font-size: 11px;
      cursor: pointer;
      gap: 8px;
      &:hover { background: var(--bg-tertiary); }
      &.selected { background: var(--bg-active); border-left: 2px solid var(--ascent-brand); }
      .color-tag { width: 8px; height: 8px; border-radius: 50%; }
      .draw-name { flex: 1; font-weight: 500; }
      .item-actions {
        display: flex;
        gap: 4px;
        .action-btn {
          font-size: 10px;
          color: var(--text-muted);
          padding: 2px 4px;
          border-radius: 2px;
          &:hover { color: var(--text-primary); background: var(--bg-primary); }
          &.danger:hover { color: var(--color-bear); }
        }
      }
    }
    .empty-state {
      padding: 24px 10px;
      text-align: center;
      color: var(--text-muted);
      font-size: 11px;
    }
  `]
})
export class RightDockComponent {
  readonly state = inject(WorkstationStateService);
  readonly drawingState = inject(DrawingStateService);
  readonly watchlist = inject(WatchlistStateService);
  readonly searchService = inject(InstrumentSearchService);
  readonly alertState = inject(AlertStateService);
  private readonly http = inject(HttpClient, { optional: true });

  readonly showSymbolSearch = signal<boolean>(false);
  readonly showAlertModal = signal<boolean>(false);
  readonly selectedAlertForEdit = signal<IAlertConfig | null>(null);
  readonly showOrderFlow = signal<boolean>(false);
  readonly orderFlowRankings = signal<any[]>([]);

  toggleOrderFlowPanel(): void {
    const next = !this.showOrderFlow();
    this.showOrderFlow.set(next);
    if (next) {
      if (!this.state.activeDockTab()) this.state.toggleDockTab('overview');
      this.loadOrderFlowRankings();
    }
  }

  loadOrderFlowRankings(): void {
    if (!this.http) return;
    this.http.get<any>('/api/orderflow/ranking').subscribe({
      next: res => {
        if (res?.ok && Array.isArray(res.rankings)) {
          this.orderFlowRankings.set(res.rankings);
        }
      },
      error: () => {}
    });
  }

  selectOrderFlowSymbol(symbol: string): void {
    this.state.setSymbol(symbol);
  }

  activeMarketQuote() {
    const sym = this.state.activeSymbol();
    return this.watchlist.liveQuotes().get(sym) || this.watchlist.displayItems()[0] || null;
  }

  promptNewWatchlist(): void {
    const name = prompt('Enter New Watchlist Name:', `Watchlist ${this.watchlist.watchlists().length + 1}`);
    if (name && name.trim()) {
      this.watchlist.createWatchlist(name.trim());
    }
  }

  promptRenameWatchlist(): void {
    const current = this.watchlist.activeWatchlist();
    if (!current) return;
    const name = prompt('Rename Watchlist:', current.name);
    if (name && name.trim()) {
      this.watchlist.renameWatchlist(current.id, name.trim());
    }
  }

  getSortIcon(field: WatchlistSortField): string {
    if (this.watchlist.sortField() !== field) return '';
    const dir = this.watchlist.sortDir();
    if (dir === 'asc') return '▲';
    if (dir === 'desc') return '▼';
    return '';
  }

  openCreateAlertModal(): void {
    this.selectedAlertForEdit.set(null);
    this.showAlertModal.set(true);
  }

  openEditAlertModal(alert: IAlertConfig): void {
    this.selectedAlertForEdit.set(alert);
    this.showAlertModal.set(true);
  }

  formatCondition(alert: IAlertConfig): string {
    const { type, threshold } = alert.condition;
    switch (type) {
      case 'price_above': return `Price > ${threshold}`;
      case 'price_below': return `Price < ${threshold}`;
      case 'price_crossing': return `Price Crossing ${threshold}`;
      case 'price_crossing_up': return `Price Crossing Up ${threshold}`;
      case 'price_crossing_down': return `Price Crossing Down ${threshold}`;
      case 'percent_change_up': return `Change > +${threshold}%`;
      case 'percent_change_down': return `Change < -${threshold}%`;
      case 'volume_spike': return `Volume > ${threshold}`;
      default: return `${type} ${threshold}`;
    }
  }
}
