import { aiEnabled } from '../../../core/ai-availability';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { FootprintControlsComponent } from './footprint-controls.component';
import { FlowResponse, FlowStyle } from '../engine/footprint';
import {
  Component,
  ElementRef,
  ViewChild,
  OnInit,
  OnDestroy,
  AfterViewInit,
  HostListener,
  inject,
  signal,
  effect,
  untracked,
  input,
  output,
  computed,
  isDevMode
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ICandle, ChartSettings, DEFAULT_CHART_SETTINGS, ChartInteractionConfig, DEFAULT_CHART_INTERACTION, ViewportTransform, ScaleMode, ChartType } from '../models/chart-models';
import { getThemeDefinition } from '../../../core/state/theme.registry';
import { ChartRenderer } from '../engine/chart-renderer';
import { TouchGestureController, TouchInteractionMode, TouchPoint } from '../engine/touch-gesture-controller';
import { computeCanvasBackingSize } from '../engine/pixel-snap';
import { ChartMarketDataService, DataFreshnessState } from '../services/chart-market-data.service';
import { QuantAnalysisService } from '../services/quant-analysis.service';
import { AiAdvisorStateService } from '../../ascent-ai/services/ai-advisor-state.service';
import { renderAiLensOverlays } from '../engine/ai-lens-overlays';
import { renderLuxAlgoSmcOverlays } from '../indicators/engine/luxalgo-smc-engine';
import { TradingBrainStateService } from '../../trading-brain/services/trading-brain-state.service';
import { renderTradingBrainOverlays } from '../../trading-brain/trading-brain-overlays';
import { XauusdDiagnosticPanelComponent } from './xauusd-diagnostic-panel.component';
import { WorkstationStateService, Timeframe } from '../../../core/state/workstation.state';
import { ChartSettingsModalComponent } from './chart-settings-modal.component';
import { ChartContextMenuComponent } from './chart-context-menu.component';
import { aggregateCandles, TIMEFRAMES_CONFIG } from '../models/timeframe-models';
import { DrawingStateService } from '../drawing/services/drawing-state.service';
import { barIndexToTime, DrawingToolRegistry, logicalToScreen, resolveBarIndex } from '../drawing/engine/drawing-registry';
import { DrawingToolbarFloatingComponent } from '../drawing/components/drawing-toolbar-floating.component';
import { IndicatorStateService } from '../indicators/services/indicator-state.service';
import { IndicatorModalComponent } from '../indicators/components/indicator-modal.component';
import { IndicatorSettingsModalComponent } from '../indicators/components/indicator-settings-modal.component';
import { IndicatorRegistry } from '../indicators/engine/indicator-registry';
import { PaperTradingStateService } from '../../paper-trading/services/paper-trading-state.service';
import {
  IPaperDragState,
  IPaperOverlayHitRegion,
  renderPaperChartOverlays,
  renderPaperPriceAxisBadges
} from '../engine/paper-chart-overlays';
import { ChartFloatingNavComponent } from './chart-floating-nav.component';
import { ChartTypeTransformers } from '../engine/chart-type-transformers';
import { ILogicalPoint, IDrawing } from '../drawing/models/drawing-models';
import { MultiChartSyncBusService } from '../multi-chart/services/multi-chart-sync-bus.service';
import { MultiChartWorkspaceService } from '../multi-chart/services/multi-chart-workspace.service';
import { ReplayStateService } from '../replay/services/replay-state.service';
import { ChartReplayToolbarComponent } from '../replay/components/chart-replay-toolbar.component';
import { StrategyStateService } from '../../strategy/services/strategy-state.service';
import { LiveCandleAggregator, ITickUpdate } from '../engine/live-candle-aggregator';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-chart-container',
  standalone: true,
  imports: [
    FootprintControlsComponent,
    CommonModule,
    FormsModule,
    ChartSettingsModalComponent,
    ChartContextMenuComponent,
    DrawingToolbarFloatingComponent,
    IndicatorModalComponent,
    IndicatorSettingsModalComponent,
    ChartFloatingNavComponent,
    ChartReplayToolbarComponent,
    XauusdDiagnosticPanelComponent
  ],
  template: `
    <div 
      class="chart-wrapper" 
      #chartWrapper 
      [class.active-pane]="isActivePane()"
      (click)="onPaneClicked()"
      (contextmenu)="onContextMenu($event)">
      <!-- Interactive OHLC & Indicator Legend Bar -->
      @if (false && paneType().startsWith('footprint-')) {
        <app-footprint-controls [symbol]="symbolOverride() || state.activeSymbol()"
          [timeframe]="timeframeOverride() || state.activeTimeframe()" [hint]="flowHint()"
          [scope]="workspace.activeLayout().id + '.' + paneId()" [replay]="replayState.isReplayActive()"
          (series)="displayFlow($event)" />
      }
      <div class="ohlc-legend">
        <div class="legend-top-row">
          <div class="sym-badge">
            <span class="symbol-title">{{ symbolOverride() || state.activeSymbol() }}</span>
            <span class="tf-badge">{{ timeframeOverride() || state.activeTimeframe() }}</span>
            <span
              class="market-status-badge"
              [style.display]="paneType().startsWith('footprint-') ? 'none' : null"
              [class.open]="marketOpen() && displayFreshness() === 'LIVE'"
              [class.delayed]="displayFreshness() === 'DELAYED' || displayFreshness() === 'STALE'"
              [class.closed]="!marketOpen() || displayFreshness() === 'DISCONNECTED' || displayFreshness() === 'MARKET_CLOSED' || displayFreshness() === 'NO_PROVIDER_DATA'"
              [title]="marketOpen() ? 'Feed status: ' + displayFreshness() : 'Market is currently closed'">
              <span class="status-dot"></span>
              <span class="status-text">{{ displayFreshness() === 'MARKET_CLOSED' ? 'Closed' : displayFreshness() }}</span>
            </span>
            @if (aiEnabled() && aiAdvisor.aiLensEnabled()) {
              @if (aiAdvisor.chartModels(); as ml) {
                @if (ml.symbol === (symbolOverride() || state.activeSymbol()) && ml.timeframe === (timeframeOverride() || state.activeTimeframe())) {
                  <span class="tf-badge" [title]="ml.labels.join(' · ')">{{ ml.labels[0] }}</span>
                }
              }
            }
            @if (!paneType().startsWith('footprint-') && barCountdown(); as cd) {
              <span class="countdown-badge" title="Time remaining until active candle close">
                ⏱ {{ cd }}
              </span>
            }
            @if (devMode) {
              <button
                type="button"
                class="maximize-btn"
                (click)="showDiagnosticPanel.set(!showDiagnosticPanel()); $event.stopPropagation()"
                title="Toggle Development Market Data Diagnostics">
                Diag
              </button>
            }
            <button
              type="button"
              class="maximize-btn"
              (click)="toggleQuantOverlays(); $event.stopPropagation()"
              title="Toggle Quantitative Structure, Liquidity & SMC Overlays">
              {{ quantService.config().enabled ? 'Quant: ON' : 'Quant' }}
            </button>
            @if (aiEnabled()) {
              <button
                type="button"
                class="maximize-btn"
                (click)="toggleLens(); $event.stopPropagation()"
                title="Toggle AscentAI Leading Advisor Overlays & Side Panel">
                {{ aiAdvisor.aiLensEnabled() ? 'AI Lens: ON' : 'AI Lens' }}
              </button>
            }
            <button 
              class="maximize-btn" 
              (click)="maximizeToggled.emit(paneId()); $event.stopPropagation()"
              [title]="isMaximized() ? 'Restore Grid' : 'Maximize Chart'">
              {{ isMaximized() ? '🗗' : '🗖' }}
            </button>
          </div>
          @if (inspectedCandle(); as c) {
            <div class="ohlc-values">
              <span>O: <strong [class.bull]="c.close >= c.open" [class.bear]="c.close < c.open">{{ c.open | number:ohlcNumberFormat() }}</strong></span>
              <span>H: <strong [class.bull]="c.close >= c.open" [class.bear]="c.close < c.open">{{ c.high | number:ohlcNumberFormat() }}</strong></span>
              <span>L: <strong [class.bull]="c.close >= c.open" [class.bear]="c.close < c.open">{{ c.low | number:ohlcNumberFormat() }}</strong></span>
              <span>C: <strong [class.bull]="c.close >= c.open" [class.bear]="c.close < c.open">{{ c.close | number:ohlcNumberFormat() }}</strong></span>
              <span>Vol: <strong>{{ c.volume | number }}</strong></span>
              @if (c.flow; as f) {
                <span>Sell × Buy {{f.sellVolume}} × {{f.buyVolume}}</span>
                <span>Δ {{f.delta}} ({{f.deltaPercent ?? '—'}}%)</span>
                <span>CVD {{f.cvdPartial ? '~' : ''}}{{f.cumulativeDelta}}</span>
                <span>POC {{f.pointOfControl}} · {{f.tradeCount}} fills · {{f.coverage}}</span>
              }
            </div>
          }
        </div>

        <!-- Paper Trading Quick Buy / Sell Quote Buttons -->
        @if (paperState.currentSymbolQuote(); as pq) {
          @if (!paneType().startsWith('footprint-') && (pq.bid > 0 || pq.ask > 0)) {
            <div class="chart-trade-bar" (click)="$event.stopPropagation()">
              <button
                type="button"
                class="trade-q-btn sell"
                (click)="onQuickTradeClick('SHORT')"
                [title]="'Sell ' + pq.symbol + ' @ ' + pq.bid + ' (' + pq.freshness + ')'">
                <span class="tq-lbl">SELL</span>
                <span class="tq-px">{{ pq.bid | number:ohlcNumberFormat() }}</span>
              </button>
              <span class="tq-spread" title="Current Bid-Ask Spread">{{ pq.spread }}</span>
              <button
                type="button"
                class="trade-q-btn buy"
                (click)="onQuickTradeClick('LONG')"
                [title]="'Buy ' + pq.symbol + ' @ ' + pq.ask + ' (' + pq.freshness + ')'">
                <span class="tq-px">{{ pq.ask | number:ohlcNumberFormat() }}</span>
                <span class="tq-lbl">BUY</span>
              </button>
            </div>
          }
        }

        <!-- Stacked Active Overlay Indicators Legend (below symbol/OHLCV row; sub-panes live in their own panes) -->
        @if (showIndicatorList() && indicatorState.overlays().length > 0) {
          <div class="indicator-tags" [class.scrollable]="indicatorState.overlays().length > 5">
            @for (ind of indicatorState.overlays(); track ind.id) {
              <div class="ind-pill" [class.hidden]="!ind.visible">
                <button type="button" class="ind-title-btn" (click)="openIndicatorSettings(ind.id); $event.stopPropagation()" title="Open indicator settings">
                  {{ ind.name }}
                </button>
                <button type="button" class="pill-btn" (click)="indicatorState.toggleVisibility(ind.id); redrawSeriesOnly(); $event.stopPropagation()" [title]="ind.visible ? 'Hide indicator' : 'Show indicator'" [attr.aria-label]="ind.visible ? 'Hide indicator' : 'Show indicator'">
                  @if (ind.visible) {
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>
                    </svg>
                  } @else {
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>
                    </svg>
                  }
                </button>
                <button type="button" class="pill-btn" (click)="openIndicatorSettings(ind.id); $event.stopPropagation()" title="Edit indicator" aria-label="Edit indicator">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>
                  </svg>
                </button>
                <button type="button" class="pill-btn danger" (click)="indicatorState.removeIndicator(ind.id); redrawSeriesOnly(); $event.stopPropagation()" title="Delete indicator" aria-label="Delete indicator">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
                  </svg>
                </button>
              </div>
            }
          </div>
        }

        @if (indicatorState.overlays().length > 0) {
          <div class="indicator-list-bar">
            <button
              type="button"
              class="ind-list-toggle"
              (click)="showIndicatorList.set(!showIndicatorList()); $event.stopPropagation()"
              [title]="showIndicatorList() ? 'Hide indicator list' : 'Show indicator list'"
              [attr.aria-label]="showIndicatorList() ? 'Hide indicator list' : 'Show indicator list'"
              [attr.aria-expanded]="showIndicatorList()">
              @if (showIndicatorList()) {
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="18 15 12 9 6 15"/>
                </svg>
              } @else {
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9"/>
                </svg>
              }
            </button>
          </div>
        }
      </div>

      <!-- Sub-Pane Headers (Name + Value + Eye + Edit + Delete inside each sub-pane) -->
      @for (sp of subPaneHeaders(); track sp.indicator.id) {
        <div
          class="subpane-header-row"
          [class.hidden]="!sp.indicator.visible"
          [style.top.px]="sp.top + 2"
          (click)="$event.stopPropagation()">
          <button type="button" class="ind-title-btn" (click)="openIndicatorSettings(sp.indicator.id)" title="Open indicator settings">
            {{ sp.indicator.name }}
            @if (sp.latestValue !== null) {
              <span class="subpane-val">{{ sp.latestValue | number:'1.2-2' }}</span>
            }
          </button>
          <button type="button" class="pill-btn" (click)="indicatorState.toggleVisibility(sp.indicator.id); redrawAll()" [title]="sp.indicator.visible ? 'Hide indicator' : 'Show indicator'" [attr.aria-label]="sp.indicator.visible ? 'Hide indicator' : 'Show indicator'">
            @if (sp.indicator.visible) {
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>
              </svg>
            } @else {
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>
              </svg>
            }
          </button>
          <button type="button" class="pill-btn" (click)="openIndicatorSettings(sp.indicator.id)" title="Edit indicator" aria-label="Edit indicator">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>
            </svg>
          </button>
          <button type="button" class="pill-btn danger" (click)="indicatorState.removeIndicator(sp.indicator.id); redrawAll()" title="Delete indicator" aria-label="Delete indicator">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
            </svg>
          </button>
        </div>
      }

      <!-- Floating Navigation Dock (Zoom, Reset, Jump to Latest, Fullscreen) -->
      <app-chart-floating-nav
        [bottomOffset]="34 + subPaneTotalHeight()"
        (zoomIn)="zoomStep(1.2)"
        (zoomOut)="zoomStep(0.8)"
        (resetView)="resetView()"
        (jumpToLatest)="jumpToLatest()"
        (toggleFullscreen)="toggleFullscreen()">
      </app-chart-floating-nav>

      <!-- Historical Bar Replay Floating Toolbar -->
      @if (replayState.isReplayActive()) {
        <app-chart-replay-toolbar></app-chart-replay-toolbar>
      }

      <!-- Bottom-Right Axis Corner Settings Trigger (Reg, %, Indexed, Log, Auto, Invert) -->
      <button
        type="button"
        class="axis-corner-settings-btn"
        (click)="openAxisCornerSettings($event)"
        title="Price Scale Settings (Reg, %, Indexed, Log, Auto, Invert)"
        aria-label="Price Scale Settings">
        @if (settings.scaleMode !== 'normal') {
          <span class="corner-mode-tag">
            {{ settings.scaleMode === 'logarithmic' ? 'log' : settings.scaleMode === 'percentage' ? '%' : '100' }}
          </span>
        }
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      </button>

      <!-- Contextual Floating Drawing Toolbar -->
      @if (drawingState.selectedDrawing(); as selectedDraw) {
        <app-drawing-toolbar-floating
          [drawing]="selectedDraw"
          [x]="floatingToolbarPos().x"
          [y]="floatingToolbarPos().y"
          (changeColor)="drawingState.updateDrawingStyle(selectedDraw.id, { strokeColor: $event })"
          (changeWidth)="drawingState.updateDrawingStyle(selectedDraw.id, { strokeWidth: $event })"
          (toggleLock)="drawingState.toggleLock(selectedDraw.id)"
          (toggleVisibility)="drawingState.toggleVisibility(selectedDraw.id)"
          (delete)="drawingState.deleteDrawing(selectedDraw.id)"
          (updateExtraProps)="drawingState.updateDrawingExtraProps(selectedDraw.id, $event)">
        </app-drawing-toolbar-floating>
      }

      <!-- 3-Tier Multi-Layer Canvas Architecture -->
      <canvas #bgCanvas class="chart-canvas bg-layer"></canvas>
      <canvas #seriesCanvas class="chart-canvas series-layer"></canvas>
      <canvas 
        #overlayCanvas 
        class="chart-canvas overlay-layer"
        [style.cursor]="overlayCursor()"
        (pointerdown)="onPointerDown($event)"
        (pointermove)="onPointerMove($event)"
        (pointerup)="onPointerUp($event)"
        (pointercancel)="onPointerCancel($event)"
        (lostpointercapture)="onPointerCancel($event)"
        (pointerleave)="onPointerLeave($event)"
        (wheel)="onWheel($event)"
        (dblclick)="onDoubleClick($event)"
        (contextmenu)="onContextMenu($event)">
      </canvas>

      <!-- Right-Click Context Menu -->
      @if (contextMenuPos(); as pos) {
        <app-chart-context-menu 
          [x]="pos.x" 
          [y]="pos.y" 
          [clickedPrice]="contextMenuPrice()"
          [bid]="paperState.currentSymbolQuote().bid"
          [ask]="paperState.currentSymbolQuote().ask"
          [scaleMode]="settings.scaleMode"
          [autoScale]="settings.autoScale"
          [lockScale]="settings.lockScale"
          [invertScale]="!!settings.invertScale"
          (action)="handleContextMenuAction($event)">
        </app-chart-context-menu>
      }

      <!-- Inline TradingView-style Order Size Popover (when clicking qty on chart preview pill) -->
      @if (qtyPopover(); as pop) {
        @if (paperState.chartOrderPreview(); as prev) {
          <div
            class="tv-qty-pop"
            [style.left.px]="pop.x"
            [style.top.px]="pop.y"
            (pointerdown)="$event.stopPropagation()"
            (click)="$event.stopPropagation()">
            <div class="tv-qty-head">
              <span>Order size</span>
              <button type="button" class="tv-qty-x" (click)="qtyPopover.set(null)" aria-label="Close Order Size">✕</button>
            </div>
            <div class="tv-qty-label">Lots / Units</div>
            <div class="tv-qty-row">
              <button type="button" class="tv-qty-step" (click)="stepPreviewQty(-1)">−</button>
              <input
                type="number"
                class="tv-qty-input"
                step="any"
                [min]="paperState.activeInstrumentSpec()?.minQuantity ?? 0.01"
                [ngModel]="prev.quantity"
                (ngModelChange)="setPreviewQty($event)"
                (keydown.enter)="qtyPopover.set(null)"
                aria-label="Order quantity" />
              <button type="button" class="tv-qty-step" (click)="stepPreviewQty(1)">+</button>
            </div>
            <div class="tv-qty-meta">
              <div><span>Margin</span><strong>\${{ getPreviewMarginUsd(prev) | number:'1.2-2' }} USD</strong></div>
              <div><span>% balance</span><strong>{{ getPreviewMarginPct(prev) | number:'1.2-2' }}%</strong></div>
            </div>
            <div class="tv-qty-types">
              @for (ot of ['MARKET', 'LIMIT', 'STOP']; track ot) {
                <button
                  type="button"
                  class="tv-qty-type-btn"
                  [class.active]="prev.orderType === ot"
                  (click)="setPreviewOrderType(ot)">
                  {{ ot === 'MARKET' ? 'Market' : ot === 'LIMIT' ? 'Limit' : 'Stop' }}
                </button>
              }
            </div>
          </div>
        }
      }

      <!-- Chart Settings Modal -->
      @if (showSettingsModal()) {
        <app-chart-settings-modal
          [settings]="settings"
          (close)="showSettingsModal.set(false)"
          (changed)="onSettingsChanged($event)">
        </app-chart-settings-modal>
      }

      <!-- Indicators Modal Launcher -->
      @if (state.isIndicatorModalOpen()) {
        <app-indicator-modal (close)="state.isIndicatorModalOpen.set(false)"></app-indicator-modal>
      }

      <!-- Indicator Settings Modal -->
      @if (getEditingIndicator(); as editingInd) {
        <app-indicator-settings-modal
          [instance]="editingInd"
          (applied)="onIndicatorSettingsApplied()"
          (close)="editingIndicatorId.set(null)">
        </app-indicator-settings-modal>
      }

      <!-- Loading Overlay -->
      @if (isLoading()) {
        <div class="chart-loader">
          <div class="spinner"></div>
          <span>Loading market candles...</span>
        </div>
      }

      @if (devMode && showDiagnosticPanel()) {
        <app-xauusd-diagnostic-panel
          [symbol]="symbolOverride() || state.activeSymbol()"
          [timeframe]="timeframeOverride() || state.activeTimeframe()"
          [historicalStatus]="historicalStatus()"
          (close)="showDiagnosticPanel.set(false)">
        </app-xauusd-diagnostic-panel>
      }
    </div>
  `,
  styles: [`
    .tv-qty-pop {
      position: absolute;
      z-index: 60;
      width: 224px;
      padding: 12px;
      border-radius: 10px;
      background: var(--bg-primary, #ffffff);
      backdrop-filter: blur(12px);
      border: 1px solid var(--border-subtle, #e2e8f0);
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
      color: var(--text-primary, #0f172a);
      font-size: 12px;
    }
    .tv-qty-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 13px; margin-bottom: 8px; color: var(--text-primary, #0f172a); }
    .tv-qty-x { background: transparent; border: none; color: var(--text-muted, #64748b); cursor: pointer; font-size: 13px; padding: 2px 4px; border-radius: 4px; transition: color 150ms ease, background 150ms ease; }
    .tv-qty-x:hover { color: var(--text-primary, #0f172a); background: var(--bg-secondary, rgba(148, 163, 184, 0.14)); }
    .tv-qty-label { font-size: 11px; font-weight: 600; color: var(--text-muted, #64748b); margin-bottom: 4px; }
    .tv-qty-row { display: flex; align-items: center; gap: 5px; margin-bottom: 10px; }
    .tv-qty-step { width: 28px; height: 30px; border-radius: 6px; border: 1px solid var(--border-subtle, #cbd5e1); background: var(--bg-secondary, #f8fafc); color: var(--text-primary, #0f172a); font-size: 15px; font-weight: 700; cursor: pointer; transition: border-color 150ms ease, color 150ms ease; }
    .tv-qty-step:hover { border-color: var(--accent-brand, #d1a450); color: var(--accent-brand, #b58428); }
    .tv-qty-input { flex: 1; min-width: 0; height: 30px; padding: 0 8px; border-radius: 6px; border: 1.5px solid #2563eb; background: var(--bg-primary, #ffffff); color: var(--text-primary, #0f172a); font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; text-align: center; outline: none; }
    .tv-qty-meta { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 6px; background: var(--bg-secondary, #f8fafc); border: 1px solid var(--border-subtle, #e2e8f0); margin-bottom: 8px; font-size: 11px; }
    .tv-qty-meta > div { display: flex; align-items: center; justify-content: space-between; }
    .tv-qty-meta span { color: var(--text-muted, #64748b); }
    .tv-qty-meta strong { font-variant-numeric: tabular-nums; color: var(--text-primary, #0f172a); }
    .tv-qty-types { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
    .tv-qty-type-btn { padding: 5px 6px; border-radius: 5px; font-size: 10.5px; font-weight: 600; border: 1px solid var(--border-subtle, #cbd5e1); background: var(--bg-secondary, transparent); color: var(--text-muted, #64748b); cursor: pointer; transition: all 150ms ease; }
    .tv-qty-type-btn:hover { color: var(--text-primary, #0f172a); border-color: var(--accent-brand, #d1a450); }
    .tv-qty-type-btn.active { background: var(--accent-brand, #d1a450); border-color: var(--accent-brand, #d1a450); color: #111; font-weight: 700; }
    @media (max-width: 768px) {
      .status-text,
      .countdown-badge,
      .sym-badge .maximize-btn,
      .ohlc-values > span:nth-child(n+2) {
        display: none !important;
      }
      .ohlc-legend { max-width: calc(100% - 8px); gap: 4px; }
    }
    :host {
      flex: 1;
      min-width: 0;
      width: 100%;
      height: 100%;
      display: block;
      position: relative;
    }
    .chart-wrapper {
      width: 100%;
      height: 100%;
      position: relative;
      background-color: var(--bg-primary);
      overflow: hidden;
      cursor: crosshair;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      box-sizing: border-box;
      border: 1px solid var(--border-subtle);
      &.active-pane {
        border-color: rgba(255, 255, 255, 0.12);
        box-shadow: var(--rim-highlight-soft);
      }
    }
    .chart-canvas {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      touch-action: none;
      user-select: none;
    }
    .bg-layer { z-index: 1; pointer-events: none; }
    .series-layer { z-index: 2; pointer-events: none; }
    .overlay-layer { z-index: 3; }

    .ohlc-legend {
      position: absolute;
      top: 6px;
      left: 8px;
      right: 60px;
      z-index: 10;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      pointer-events: none;
      font-size: 11px;
      font-family: var(--font-family);
      .legend-top-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .sym-badge {
        display: flex;
        align-items: center;
        gap: 4px;
        .symbol-title { font-weight: 700; font-size: 11px; color: var(--text-primary); }
        .tf-badge {
          background: var(--bg-tertiary);
          padding: 1px 4px;
          border-radius: 2px;
          font-size: 10px;
          color: var(--text-secondary);
        }
        .market-status-badge {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 1px 6px;
          border-radius: var(--radius-xs);
          font-size: 10px;
          font-weight: 600;
          .status-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            display: inline-block;
          }
          &.open {
            background: rgba(8, 153, 129, 0.14);
            color: var(--color-bull);
            .status-dot { background: var(--color-bull); }
          }
          &.delayed {
            background: rgba(245, 158, 11, 0.14);
            color: #d97706;
            .status-dot { background: #f59e0b; }
          }
          &.closed {
            background: rgba(242, 54, 69, 0.12);
            color: var(--color-bear);
            .status-dot { background: var(--color-bear); }
          }
        }
        .countdown-badge {
          background: var(--accent-lime-surface);
          border: 1px solid var(--border-elevated);
          color: var(--accent-on-container);
          padding: 1px 6px;
          border-radius: var(--radius-xs);
          font-size: 10px;
          font-weight: 600;
          font-family: var(--font-mono);
          letter-spacing: 0.3px;
        }
        .maximize-btn {
          pointer-events: auto;
          background: var(--bg-tertiary);
          border: 1px solid var(--border-primary);
          color: var(--text-secondary);
          border-radius: 2px;
          font-size: 9px;
          padding: 1px 3px;
          cursor: pointer;
          &:hover { color: var(--text-primary); border-color: var(--ascent-brand); }
        }
      }
      .ohlc-values {
        display: flex;
        gap: 6px;
        font-family: var(--font-mono);
        color: var(--text-secondary);
        font-size: 10px;
        strong { font-weight: 600; color: var(--text-primary); }
        .bull { color: var(--color-bull); }
        .bear { color: var(--color-bear); }
      }
      .indicator-list-bar {
        display: flex;
        align-items: center;
        gap: 6px;
        pointer-events: auto;
      }
      .ind-list-toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: color-mix(in srgb, var(--bg-secondary) 78%, transparent);
        backdrop-filter: blur(2px);
        border: 1px solid transparent;
        border-radius: var(--radius-xs);
        padding: 1px 6px;
        font-size: 10px;
        font-weight: 600;
        color: var(--text-secondary);
        cursor: pointer;
        transition: all 0.12s ease;
        &:hover {
          color: var(--text-primary);
          background: var(--glass-surface-pill-hover);
        }
        .toggle-state { color: var(--accent-primary); font-size: 9px; text-transform: uppercase; }
      }
      .scroll-indication {
        font-size: 9.5px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: var(--radius-xs);
        background: color-mix(in srgb, var(--bg-secondary) 82%, transparent);
        backdrop-filter: blur(2px);
        color: var(--accent-primary);
      }
      .indicator-tags {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        margin-left: 0;
        pointer-events: auto;
        &.scrollable {
          max-height: 126px;
          overflow-y: auto;
          scrollbar-width: none;
          -ms-overflow-style: none;
          &::-webkit-scrollbar {
            display: none;
          }
        }
      }
      .ind-pill {
        display: flex;
        align-items: center;
        gap: 5px;
        background: color-mix(in srgb, var(--bg-secondary) 76%, transparent);
        backdrop-filter: blur(2px);
        border: 1px solid transparent;
        border-radius: var(--radius-xs);
        padding: 1px 6px;
        font-size: 11px;
        color: var(--text-secondary);
        font-weight: 500;
        transition: background 0.12s ease;
        &:hover {
          background: var(--glass-surface-pill-hover);
        }
        &.hidden { opacity: 0.45; }
        .ind-title-btn {
          font-size: 11px;
          font-weight: 600;
          color: var(--text-primary);
          cursor: pointer;
        }
        .pill-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 1px 2px;
          color: var(--text-muted);
          opacity: 0.78;
          cursor: pointer;
          border-radius: 2px;
          &:hover { opacity: 1; color: var(--text-primary); background: var(--glass-surface-pill); }
          &.danger:hover { color: var(--color-bear); }
        }
      }
    }

    .subpane-header-row {
      position: absolute;
      left: 8px;
      z-index: 10;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 1px 6px;
      border-radius: var(--radius-xs);
      background: color-mix(in srgb, var(--bg-secondary) 78%, transparent);
      backdrop-filter: blur(2px);
      font-size: 11px;
      pointer-events: auto;
      &.hidden { opacity: 0.55; }
      .ind-title-btn {
        font-size: 10.5px;
        font-weight: 700;
        color: var(--text-primary);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .subpane-val {
        font-family: var(--font-mono);
        font-weight: 600;
        color: var(--text-secondary);
      }
      .pill-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 1px 2px;
        color: var(--text-muted);
        cursor: pointer;
        border-radius: 2px;
        &:hover { color: var(--text-primary); background: var(--glass-surface-pill); }
        &.danger:hover { color: var(--color-bear); }
      }
    }

    .axis-corner-settings-btn {
      position: absolute;
      bottom: 2px;
      right: 6px;
      z-index: 12;
      height: 22px;
      min-width: 56px;
      padding: 0 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      border-radius: var(--radius-xs);
      color: var(--text-secondary);
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      cursor: pointer;
      transition: all 0.12s ease;
      .corner-mode-tag {
        font-size: 10px;
        font-weight: 700;
        font-family: var(--font-mono);
        color: var(--accent-primary);
      }
      &:hover {
        color: var(--text-primary);
        background: var(--bg-tertiary);
        border-color: var(--border-elevated);
      }
    }

    .chart-trade-bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      pointer-events: auto;
      margin-top: 2px;
    }
    .trade-q-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      border: 1px solid transparent;
      transition: transform 0.1s ease, filter 0.15s ease;
    }
    .trade-q-btn:active { transform: scale(0.97); }
    .trade-q-btn.sell { background: rgba(239, 68, 68, 0.16); border-color: rgba(239, 68, 68, 0.5); color: #f87171; }
    .trade-q-btn.buy { background: rgba(16, 185, 129, 0.16); border-color: rgba(16, 185, 129, 0.5); color: #34d399; }
    .tq-lbl { font-size: 9px; opacity: 0.85; }
    .tq-spread { font-size: 10px; color: var(--text-muted); font-variant-numeric: tabular-nums; padding: 0 2px; }
    .chart-loader {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(19, 23, 34, 0.6);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      z-index: 20;
      color: var(--text-secondary);
      font-size: 12px;
      .spinner {
        width: 28px;
        height: 28px;
        border: 2px solid var(--border-primary);
        border-top-color: var(--ascent-brand);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `]
})
export class ChartContainerComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly aiEnabled = aiEnabled;
  @ViewChild('chartWrapper', { static: true }) wrapperRef!: ElementRef<HTMLDivElement>;
  @ViewChild('bgCanvas', { static: true }) bgCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('seriesCanvas', { static: true }) seriesCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('overlayCanvas', { static: true }) overlayCanvasRef!: ElementRef<HTMLCanvasElement>;

  readonly state = inject(WorkstationStateService);
  readonly drawingState = inject(DrawingStateService);
  readonly indicatorState = inject(IndicatorStateService);
  readonly replayState = inject(ReplayStateService);
  readonly strategyState = inject(StrategyStateService);
  private readonly marketData = inject(ChartMarketDataService);
  private readonly syncBus = inject(MultiChartSyncBusService);
  readonly workspace = inject(MultiChartWorkspaceService);
  readonly quantService = inject(QuantAnalysisService);
  readonly paperState = inject(PaperTradingStateService);
  private readonly lensAuth = inject(AuthStateService);

  toggleLens(): void {
    this.lensAuth.requireAuthOrPrompt('use AI Lens', () => {
      this.aiAdvisor.toggleAiLens(this.symbolOverride() || this.state.activeSymbol(), this.timeframeOverride() || this.state.activeTimeframe());
      this.redrawSeriesOnly();
    });
  }

  readonly aiAdvisor = inject(AiAdvisorStateService);
  readonly tradingBrain = inject(TradingBrainStateService);

  // Pane & Layout Identification Inputs
  readonly paneId = input<string>('pane-0');
  readonly symbolOverride = input<string | null>(null);
  readonly timeframeOverride = input<Timeframe | null>(null);
  readonly isActivePane = input<boolean>(true);
  readonly isMaximized = input<boolean>(false);

  readonly paneActivated = output<string>();
  readonly maximizeToggled = output<string>();

  public readonly settings: ChartSettings = { ...DEFAULT_CHART_SETTINGS };
  public readonly isLoading = signal<boolean>(false);
  public readonly isLoadingOlder = signal<boolean>(false);
  public readonly hasMoreHistorical = signal<boolean>(true);
  public readonly isPanDragging = signal<boolean>(false);
  public readonly overlayCursor = signal<'grab' | 'grabbing' | 'crosshair' | 'ns-resize' | 'ew-resize' | 'pointer'>('crosshair');
  public readonly rawCandles = signal<ICandle[]>([]);
  public readonly candles = signal<ICandle[]>([]);
  public readonly inspectedCandle = signal<ICandle | null>(null);
  public readonly barCountdown = signal<string>('');
  private countdownTimer?: any;

  public readonly showSettingsModal = signal<boolean>(false);
  public readonly showIndicatorList = signal<boolean>(true);
  public readonly marketOpen = signal<boolean>(true);
  public readonly devMode = isDevMode();
  public readonly showDiagnosticPanel = signal<boolean>(false);
  public readonly historicalStatus = signal<string>('');
  public readonly volumeSemantics = signal<'quote-ticks' | 'exchange-volume' | 'unavailable'>('exchange-volume');
  public readonly pricePrecision = signal<number>(2);
  public readonly ohlcNumberFormat = computed(() => (this.pricePrecision() === 3 ? '1.3-3' : '1.2-2'));
  public readonly displayFreshness = computed<DataFreshnessState>(() => {
    const sym = (this.symbolOverride() || this.state.activeSymbol()).toUpperCase();
    const ws = this.marketData.wsConnectionState?.() ?? 'CONNECTED';
    const tel = this.marketData.telemetryBySymbol?.()?.[sym];
    if (!this.marketOpen()) return 'MARKET_CLOSED';
    if (tel?.freshness) {
      if (tel.freshness === 'LIVE' && ws === 'DISCONNECTED') return 'DISCONNECTED';
      return tel.freshness;
    }
    if (ws === 'CONNECTED') return 'LIVE';
    return ws === 'DISCONNECTED' ? 'DISCONNECTED' : 'UNKNOWN';
  });
  public readonly subPaneHeaders = signal<{ indicator: any; top: number; height: number; verticalZoom: number; panOffset: number; latestValue: number | null }[]>([]);
  public readonly subPaneTotalHeight = signal<number>(0);
  private subPaneZooms = new Map<string, number>();
  private subPanePanOffsets = new Map<string, number>();
  private activeSubPaneDragId: string | null = null;
  private dragStartSubPaneZoom = 1;
  private activeSubPanePanId: string | null = null;
  private activeSubPanePanHeight = 80;
  private dragStartSubPanePan = 0;
  public readonly showIndicatorModal = signal<boolean>(false);
  public readonly editingIndicatorId = signal<string | null>(null);
  public readonly contextMenuPos = signal<{ x: number; y: number } | null>(null);
  public readonly contextMenuPrice = signal<number>(0);
  public readonly qtyPopover = signal<{ x: number; y: number } | null>(null);
  private paperHitRegions: IPaperOverlayHitRegion[] = [];
  private activePaperDrag: IPaperDragState | null = null;
  private hoveredPaperId: string | null = null;
  public readonly floatingToolbarPos = signal<{ x: number; y: number }>({ x: 100, y: 100 });

  private renderer!: ChartRenderer;
  public readonly interaction: ChartInteractionConfig = { ...DEFAULT_CHART_INTERACTION };
  private transform: ViewportTransform = {
    scrollOffset: 0,
    minPrice: 0,
    maxPrice: 100,
    basePrice: 100,
    width: 800,
    height: 500,
  };

  // Viewport & Axis Dragging
  private isDragging = false;
  private isPriceScaleDragging = false;
  private isTimeScaleDragging = false;
  private activeDragPointerId: number | null = null;
  readonly touchMode = signal<TouchInteractionMode>('IDLE');
  readonly touchController = new TouchGestureController({
    onModeChange: (mode) => this.touchMode.set(mode),
    onActivateCrosshair: (pt) => this.updateTouchCrosshair(pt),
    onMoveCrosshair: (pt) => this.updateTouchCrosshair(pt),
    onDismissCrosshair: () => this.clearCrosshairDisplay(),
    onBeginPan: (pt) => {
      this.isDragging = true;
      this.isPanDragging.set(true);
      this.dragStartX = pt.x;
      this.dragStartY = pt.y;
      this.dragStartOffset = this.transform.scrollOffset;
      this.dragStartMinPrice = this.transform.minPrice;
      this.dragStartMaxPrice = this.transform.maxPrice;
      this.overlayCursor.set('grabbing');
    },
  });
  private activePointers = new Map<number, { x: number; y: number }>();
  private pinchStartDist = 0;
  private pinchStartBarSpacing = DEFAULT_CHART_SETTINGS.barSpacing;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragStartOffset = 0;
  private dragStartBarSpacing = DEFAULT_CHART_SETTINGS.barSpacing;
  private dragStartMinPrice = 0;
  private dragStartMaxPrice = 0;
  private loadGeneration = 0;

  // Active Drawing Creation / Anchor Manipulation
  private pendingDrawingPoints: ILogicalPoint[] = [];
  private previewDrawingPoint: ILogicalPoint | null = null;
  private isFreehandDrawing = false;
  private activeAnchorIndex: number | null = null;
  private draggingDrawingId: string | null = null;
  private dragStartLogical: ILogicalPoint | null = null;
  private dragStartBarIdx = 0;
  private dragStartDrawingPoints: ILogicalPoint[] | null = null;
  private dragStartBarIndices: number[] | null = null;

  private dataSub?: Subscription;
  private olderDataSub?: Subscription;
  private tickSub?: Subscription;
  private reconnectSub?: Subscription;
  private activeSubscriptionSymbol: string | null = null;
  private loadedSymbolTfKey: string | null = null;
  private readonly lastAcceptedProviderTsBySymbol = new Map<string, number>();
  private resizeObserver?: ResizeObserver;
  private resizeRafId: number | null = null;
  private visualViewportCleanup?: () => void;
  private lastScaledSymbol: string = '';
  private dprMediaCleanup?: () => void;
  private lastDpr = 1;

  private syncCrosshairSub?: Subscription;
  private syncTimeRangeSub?: Subscription;
  private cachedRect: DOMRect | null = null;
  private lastHoveredIdx = -1;
  private rafRedrawId: number | null = null;
  private rafTickPending = false;
  readonly paneType = computed(()=>this.isActivePane() ? this.state.activeChartType() :
    this.workspace.activeLayout().panes.find(p=>p.id===this.paneId())?.chartType ?? this.state.activeChartType());
  readonly flowHint = signal('');
  private previousView?: [number,number,number];

  displayFlow({data,style}:{data:FlowResponse|null;style:FlowStyle}) {
    if (!this.paneType().startsWith('footprint-')) return;
    this.settings.flowStyle=style;
    const flowByTime = new Map((data?.bars ?? []).map(b => [b.openTime, b]));
    const existing = this.candles();
    const bars = existing.length > 0
      ? existing.map(c => {
          const flow = flowByTime.get(c.timestamp);
          return flow ? { ...c, flow, volume: +flow.totalVolume } : c;
        })
      : (data?.bars ?? []).map(flow => ({
          flow,
          timestamp: flow.openTime,
          open: +flow.open,
          high: +flow.high,
          low: +flow.low,
          close: +flow.close,
          volume: +flow.totalVolume
        }));
    this.candles.set(bars);
    this.inspectedCandle.set(bars[this.lastHoveredIdx]??bars.at(-1)??null);
    this.flowHint.set('');
    this.recomputeIndicators(bars);
    this.recalculateAutoscale();
    this.redrawAll();
  }

  constructor() {
    effect(() => {
      const sym = this.symbolOverride() || this.state.activeSymbol();
      const tf = this.timeframeOverride() || this.state.activeTimeframe();
      const chartType = this.paneType().startsWith('footprint-') ? 'candles' : this.paneType();
      this.settings.chartType = chartType;
      if (chartType.startsWith('footprint-')) {
        if (!this.previousView) {
          this.previousView=[this.settings.barSpacing,this.settings.maxBarSpacing,this.transform.scrollOffset];
          this.settings.maxBarSpacing=320;
          this.settings.barSpacing=156;
          this.transform.scrollOffset=0.65;
        }
      } else if (this.previousView) {
        [this.settings.barSpacing,this.settings.maxBarSpacing,this.transform.scrollOffset]=this.previousView;
        this.previousView=undefined;
        this.candles.set([]);
        this.inspectedCandle.set(null);
      }
      const nextKey = `${sym.toUpperCase()}:${tf}`;
      if (this.loadedSymbolTfKey !== nextKey) {
        this.loadedSymbolTfKey = nextKey;
        this.loadCandles(sym, tf);
      } else if (untracked(() => this.rawCandles().length > 0)) {
        this.applyTimeframeAggregation(tf);
      }
    });

    // Auto-redraw when drawings update
    effect(() => {
      const drawings = this.drawingState.drawings();
      this.redrawSeriesOnly();
    });

    // Auto-redraw when strategy backtest finishes or marker visibility changes
    effect(() => {
      const res = this.strategyState.lastResult();
      const showMarkers = this.strategyState.showTradeMarkersOnChart();
      this.redrawSeriesOnly();
    });

    // Auto-redraw when paper positions, pending orders, or chart preview update
    effect(() => {
      this.paperState.openPositions();
      this.paperState.pendingOrders();
      this.paperState.chartOrderPreview();
      this.scheduleSeriesRedraw();
    });

    // Feed live active-pane candles into Trading Brain & redraw when overlays change
    effect(() => {
      const c = this.candles();
      if (this.isActivePane() && c.length > 0 && !c[0].flow) {
        const sym = this.symbolOverride() || this.state.activeSymbol();
        const tf = this.timeframeOverride() || this.state.activeTimeframe();
        untracked(() => this.tradingBrain.syncLiveCandles(sym, tf, c));
      }
    });

    effect(() => {
      this.tradingBrain.overlayRevision();
      this.scheduleSeriesRedraw();
    });

    // Replay mode bar truncation listener
    effect(() => {
      const isReplay = this.replayState.isReplayActive();
      if (isReplay && !this.paneType().startsWith('footprint-')) {
        const replayCandles = this.replayState.visibleCandles();
        this.candles.set(replayCandles);
        if (replayCandles.length > 0) {
          this.inspectedCandle.set(replayCandles[replayCandles.length - 1]);
        }
        this.recalculateAutoscale();
        this.redrawAll();
      }
    });

    // Auto-recalculate and redraw ONLY when active indicators configuration changes
    effect(() => {
      const indicators = this.indicatorState.activeIndicators();
      const currentCandles = untracked(() => this.candles());
      if (currentCandles.length > 0) {
        indicators.forEach(instance => {
          instance.cachedResult = IndicatorRegistry.calculate(instance, currentCandles) || undefined;
        });
        this.redrawSeriesOnly();
      }
    });

    // Sync Canvas theme palette when workstation theme changes
    effect(() => {
      const mode = this.state.theme();
      this.settings.theme = { ...getThemeDefinition(mode).chart };
      if (this.renderer) {
        this.redrawAll();
      }
    });

    // Update cursor and clear partial drawing state whenever active tool switches
    effect(() => {
      const tool = this.state.activeDrawingTool();
      this.pendingDrawingPoints = [];
      if (!this.isDragging && !this.isPriceScaleDragging && !this.isTimeScaleDragging) {
        this.overlayCursor.set(tool === 'hand' ? 'grab' : 'crosshair');
      }
    });
  }

  ngOnInit(): void {
    this.startBarCountdownLoop();
    this.reconnectSub = this.marketData.reconnected$?.subscribe(() => {
      if (this.previousView) return;
      const sym = this.symbolOverride() || this.state.activeSymbol();
      const tf = this.timeframeOverride() || this.state.activeTimeframe();
      this.reconcileGapAfterReconnect(sym, tf);
    });
    // Crosshair Sync Subscription
    this.syncCrosshairSub = this.syncBus.crosshairEvents$.subscribe(evt => {
      if (evt.sourcePaneId === this.paneId()) return;
      if (!this.workspace.activeLayout().syncSettings.crosshair) return;

      if (!this.renderer || !this.candles().length) return;

      if (evt.time === null) {
        this.renderer.renderCrosshair(null, null, []);
        return;
      }

      // Convert time to local screen X
      const transformer = (this.renderer as any).transformer;
      if (!transformer) return;

      const idx = this.candles().findIndex(c => Math.abs(c.timestamp - evt.time!) < 60000);
      if (idx >= 0) {
        const localX = transformer.indexToScreenX(idx, this.candles().length);
        let localY: number | null = null;
        if (evt.price !== null) {
          localY = transformer.priceToScreenY(evt.price);
        }
        this.renderer.renderCrosshair(localX, localY, this.candles());
      } else {
        this.renderer.renderCrosshair(null, null, []);
      }
    });

    // Visible Time Range Sync Subscription
    this.syncTimeRangeSub = this.syncBus.visibleRangeEvents$.subscribe(evt => {
      if (evt.sourcePaneId === this.paneId()) return;
      if (!this.workspace.activeLayout().syncSettings.timeRange) return;

      if (!this.candles().length || !this.renderer) return;

      // Find index matching fromTime / toTime to align scrollOffset
      const list = this.candles();
      const targetIdx = list.findIndex(c => Math.abs(c.timestamp - evt.toTime) < 120000);
      if (targetIdx >= 0) {
        const barsFromRight = list.length - 1 - targetIdx;
        this.transform.scrollOffset = -barsFromRight;
        this.recalculateAutoscale();
        this.redrawAll();
      }
    });
  }

  ngAfterViewInit(): void {
    this.initCanvasAndRenderer();
    this.setupResizeObserver();
    this.setupDprListener();
    // In case the initial effect ran before canvases were bound in the DOM
    if (this.candles().length > 0) {
      this.recalculateAutoscale();
      this.redrawAll();
    }
  }

  ngOnDestroy(): void {
    this.touchController.destroy();
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = undefined;
    }
    if (this.rafRedrawId !== null) {
      cancelAnimationFrame(this.rafRedrawId);
      this.rafRedrawId = null;
    }
    this.syncCrosshairSub?.unsubscribe();
    this.syncTimeRangeSub?.unsubscribe();
    this.dataSub?.unsubscribe();
    this.olderDataSub?.unsubscribe();
    this.tickSub?.unsubscribe();
    this.reconnectSub?.unsubscribe();
    if (this.activeSubscriptionSymbol) {
      this.marketData.unsubscribeSymbol?.(this.activeSubscriptionSymbol);
      this.activeSubscriptionSymbol = null;
    }
    this.resizeObserver?.disconnect();
    if (this.resizeRafId !== null) {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }
    this.visualViewportCleanup?.();
    this.dprMediaCleanup?.();
  }

  private initCanvasAndRenderer(): void {
    const bg = this.bgCanvasRef.nativeElement.getContext('2d')!;
    const series = this.seriesCanvasRef.nativeElement.getContext('2d')!;
    const overlay = this.overlayCanvasRef.nativeElement.getContext('2d')!;

    this.renderer = new ChartRenderer(bg, series, overlay, this.settings, this.transform);
    this.handleResize();
  }

  private setupResizeObserver(): void {
    const scheduleResize = () => {
      if (this.resizeRafId !== null) return;
      this.resizeRafId = requestAnimationFrame(() => {
        this.resizeRafId = null;
        this.handleResize();
      });
    };
    this.resizeObserver = new ResizeObserver(scheduleResize);
    this.resizeObserver.observe(this.wrapperRef.nativeElement);

    if (typeof window !== 'undefined' && window.visualViewport) {
      const vv = window.visualViewport;
      vv.addEventListener('resize', scheduleResize);
      vv.addEventListener('scroll', scheduleResize);
      this.visualViewportCleanup = () => {
        vv.removeEventListener('resize', scheduleResize);
        vv.removeEventListener('scroll', scheduleResize);
      };
    }
  }

  private setupDprListener(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    this.dprMediaCleanup?.();
    const mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const onDprChange = () => {
      this.setupDprListener();
      this.handleResize();
    };
    mql.addEventListener('change', onDprChange, { once: true });
    const onWinResize = () => {
      const curDpr = window.devicePixelRatio || 1;
      if (Math.abs(curDpr - this.lastDpr) > 0.001) {
        this.handleResize();
      }
    };
    window.addEventListener('resize', onWinResize);
    this.dprMediaCleanup = () => {
      mql.removeEventListener('change', onDprChange);
      window.removeEventListener('resize', onWinResize);
    };
  }

  private handleResize(): void {
    const wrapper = this.wrapperRef.nativeElement;
    const rect = wrapper.getBoundingClientRect();
    this.cachedRect = rect;
    if (rect.width === 0 || rect.height === 0) return;

    const { backingWidth, backingHeight, dpr } = computeCanvasBackingSize(
      rect.width,
      rect.height,
      window.devicePixelRatio || 1
    );
    this.lastDpr = dpr;
    this.renderer?.setDpr(dpr);
    const w = rect.width;
    const h = rect.height;

    [this.bgCanvasRef, this.seriesCanvasRef, this.overlayCanvasRef].forEach((ref) => {
      const canvas = ref.nativeElement;
      canvas.width = backingWidth;
      canvas.height = backingHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.resetTransform();
      ctx.scale(dpr, dpr);
    });

    const curSym = this.symbolOverride() || this.state.activeSymbol();
    const symbolChanged = curSym !== this.lastScaledSymbol;
    if (symbolChanged) {
      this.lastScaledSymbol = curSym;
      this.settings.autoScale = true;
    }

    // Dynamically size rightPriceScaleWidth to fit formatted price labels without clipping
    const list = this.candles();
    const samplePx = list.length > 0 ? list[list.length - 1].close : this.transform.maxPrice || 100;
    const prec = this.settings.pricePrecision ?? 2;
    const sampleLabel = samplePx >= 1000
      ? samplePx.toLocaleString('en-US', { minimumFractionDigits: prec, maximumFractionDigits: prec })
      : samplePx.toFixed(prec);
    const measCtx = this.seriesCanvasRef.nativeElement.getContext('2d');
    if (measCtx) {
      measCtx.font = '700 11px "Chivo Mono", monospace';
      const labelW = Math.ceil(measCtx.measureText(sampleLabel).width) + 20;
      this.settings.rightPriceScaleWidth = Math.max(56, Math.min(92, labelW));
    }

    this.transform.width = Math.max(10, w - this.settings.rightPriceScaleWidth);
    const { totalSubHeight } = this.getSubPaneMetrics(h);
    this.transform.height = Math.max(40, h - this.settings.bottomTimeScaleHeight - totalSubHeight);
    this.transform.scrollOffset = this.clampScrollOffset(this.transform.scrollOffset, list.length);

    this.recalculateAutoscale(symbolChanged);
    this.redrawAll();
  }

  toggleQuantOverlays(): void {
    this.quantService.toggleOverlay('enabled');
    if (this.quantService.config().enabled) {
      const sym = this.symbolOverride() || this.state.activeSymbol();
      const tf = this.timeframeOverride() || this.state.activeTimeframe();
      this.refreshQuantOverview(sym, tf);
    } else {
      this.redrawAll();
    }
  }

  private refreshQuantOverview(symbol: string, timeframe: string): void {
    this.quantService.fetchOverview(symbol, timeframe).subscribe({
      next: (ov) => {
        this.quantService.latestOverview.set(ov);
        this.redrawAll();
      },
      error: () => {},
    });
  }

  public loadCandles(symbol: string, timeframe: string): void {
    this.isLoading.set(true);
    this.isLoadingOlder.set(false);
    this.hasMoreHistorical.set(true);
    this.loadGeneration += 1;
    const gen = this.loadGeneration;
    this.dataSub?.unsubscribe();
    this.olderDataSub?.unsubscribe();

    this.dataSub = this.marketData.getHistoricalCandles(symbol, timeframe, 320).subscribe({
      next: (res) => {
        if (gen !== this.loadGeneration) return;
        this.rawCandles.set(res.candles);
        this.hasMoreHistorical.set(res.hasMore !== false);
        this.historicalStatus.set(res.historicalStatus || '');
        this.volumeSemantics.set(res.volumeSemantics || 'exchange-volume');
        const prec = res.mapping?.pricePrecision ?? 2;
        this.pricePrecision.set(prec);
        this.settings.pricePrecision = prec;
        this.marketData.updateTelemetryFromCandleResponse?.(res);
        if (typeof res.marketOpen === 'boolean') {
          this.marketOpen.set(res.marketOpen);
        }
        if (res.quote?.providerEventTimestamp) {
          this.lastAcceptedProviderTsBySymbol.set(symbol.toUpperCase(), res.quote.providerEventTimestamp);
        }
        this.restoreViewportState(symbol, timeframe, res.candles.length);
        this.applyTimeframeAggregation(timeframe);
        this.isLoading.set(false);
        this.subscribeLiveTicks(symbol);
        if (this.quantService.config().enabled) {
          this.refreshQuantOverview(symbol, timeframe);
        }
      },
      error: (err) => {
        if (gen !== this.loadGeneration) return;
        console.error('[ChartContainer] Failed to load candles:', err);
        this.isLoading.set(false);
      }
    });
  }

  private reconcileGapAfterReconnect(symbol: string, timeframe: string): void {
    const gen = this.loadGeneration;
    this.marketData.getHistoricalCandles(symbol, timeframe, 120).subscribe({
      next: (res) => {
        if (gen !== this.loadGeneration || !res.candles?.length) return;
        this.marketData.updateTelemetryFromCandleResponse?.(res);
        if (typeof res.marketOpen === 'boolean') {
          this.marketOpen.set(res.marketOpen);
        }
        const byTs = new Map<number, ICandle>(this.rawCandles().map(c => [c.timestamp, c]));
        for (const bar of res.candles) {
          const existing = byTs.get(bar.timestamp);
          // Never overwrite a newer already-forming candle with an older snapshot
          if (!existing || bar.timestamp < (this.rawCandles()[this.rawCandles().length - 1]?.timestamp ?? Infinity)) {
            byTs.set(bar.timestamp, bar);
          } else if (bar.timestamp === existing.timestamp) {
            byTs.set(bar.timestamp, {
              ...existing,
              high: Math.max(existing.high, bar.high),
              low: Math.min(existing.low, bar.low),
              close: bar.close,
              volume: Math.max(existing.volume, bar.volume),
            });
          }
        }
        const merged = [...byTs.values()].sort((a, b) => a.timestamp - b.timestamp);
        this.rawCandles.set(merged);
        const descriptor = TIMEFRAMES_CONFIG.find(t => t.id === timeframe);
        const targetMinutes = descriptor ? descriptor.minutes : 15;
        let aggregated = aggregateCandles(merged, targetMinutes);
        if (this.settings.chartType === 'heikin_ashi') {
          aggregated = ChartTypeTransformers.toHeikinAshi(aggregated);
        }
        this.recomputeIndicators(aggregated);
        this.candles.set(aggregated);
        if (aggregated.length > 0) {
          this.inspectedCandle.set(aggregated[aggregated.length - 1]);
        }
        this.redrawSeriesOnly();
      },
      error: () => {},
    });
  }

  /**
   * Loads older historical candles when panning nears the beginning of the loaded series.
   * Preserves visible screen range without jump and skips duplicate or concurrent calls.
   */
  public loadOlderCandlesIfNeeded(): void {
    const list = this.candles();
    if (!list.length || this.isLoadingOlder() || !this.hasMoreHistorical() || this.replayState.isReplayActive()) {
      return;
    }

    const visibleBarsCount = Math.ceil(this.transform.width / Math.max(1, this.settings.barSpacing));
    const rightIndex = Math.min(list.length - 1, Math.max(0, Math.floor(list.length - 1 + this.transform.scrollOffset)));
    const leftIndex = Math.max(0, rightIndex - visibleBarsCount);

    if (leftIndex > 15) return;

    const sym = this.symbolOverride() || this.state.activeSymbol();
    const tf = this.timeframeOverride() || this.state.activeTimeframe();
    const oldestTs = list[0].timestamp;
    const gen = this.loadGeneration;

    this.isLoadingOlder.set(true);
    this.olderDataSub?.unsubscribe();
    this.olderDataSub = this.marketData.getHistoricalCandles(sym, tf, 300, oldestTs).subscribe({
      next: (res) => {
        this.isLoadingOlder.set(false);
        if (gen !== this.loadGeneration) return;

        const currentRaw = this.rawCandles();
        const existingTimestamps = new Set(currentRaw.map(c => c.timestamp));
        const currentOldest = currentRaw.length > 0 ? currentRaw[0].timestamp : oldestTs;

        const olderBars = (res.candles || [])
          .filter(c => c.timestamp < currentOldest && !existingTimestamps.has(c.timestamp))
          .sort((a, b) => a.timestamp - b.timestamp);

        if (olderBars.length === 0 || res.hasMore === false) {
          this.hasMoreHistorical.set(olderBars.length > 0 && res.hasMore !== false);
          if (olderBars.length === 0) return;
        }

        const mergedRaw = [...olderBars, ...currentRaw];
        this.rawCandles.set(mergedRaw);

        const descriptor = TIMEFRAMES_CONFIG.find(t => t.id === tf);
        const targetMinutes = descriptor ? descriptor.minutes : 15;
        let aggregated = aggregateCandles(mergedRaw, targetMinutes);
        if (this.settings.chartType === 'heikin_ashi') {
          aggregated = ChartTypeTransformers.toHeikinAshi(aggregated);
        }

        // Preserve any newer realtime forming bar already appended on the right
        const currentDisplayed = this.candles();
        if (currentDisplayed.length > 0) {
          const lastDisplayed = currentDisplayed[currentDisplayed.length - 1];
          const aggLast = aggregated[aggregated.length - 1];
          if (aggLast && lastDisplayed.timestamp === aggLast.timestamp) {
            aggregated[aggregated.length - 1] = lastDisplayed;
          } else if (aggLast && lastDisplayed.timestamp > aggLast.timestamp) {
            aggregated.push(lastDisplayed);
          }
        }

        this.recomputeIndicators(aggregated);
        this.candles.set(aggregated);
        // Because indexToScreenX anchors to `totalBars - 1`, prepending bars preserves exact screen X coordinates!
        if (this.settings.autoScale && !this.settings.lockScale) {
          this.recalculateAutoscale();
        }
        this.scheduleSeriesRedraw();
      },
      error: () => {
        this.isLoadingOlder.set(false);
      }
    });
  }

  private recomputeIndicators(candles: ICandle[]): void {
    const indicators = this.indicatorState.activeIndicators();
    if (!indicators.length || !candles.length) return;
    indicators.forEach(instance => {
      instance.cachedResult = IndicatorRegistry.calculate(instance, candles) || undefined;
    });
  }

  private scheduleSeriesRedraw(): void {
    if (this.rafRedrawId !== null) return;
    this.rafRedrawId = requestAnimationFrame(() => {
      this.rafRedrawId = null;
      this.redrawSeriesOnly();
    });
  }

  private applyTimeframeAggregation(tf: string): void {
    const raw = this.rawCandles();
    const descriptor = TIMEFRAMES_CONFIG.find(t => t.id === tf);
    const targetMinutes = descriptor ? descriptor.minutes : 15;

    let aggregated = aggregateCandles(raw, targetMinutes);
    if (this.settings.chartType === 'heikin_ashi') {
      aggregated = ChartTypeTransformers.toHeikinAshi(aggregated);
    }

    this.recomputeIndicators(aggregated);
    this.candles.set(aggregated);
    this.replayState.setFullDataset(aggregated);
    if (aggregated.length > 0) {
      this.inspectedCandle.set(aggregated[aggregated.length - 1]);
    }
    this.recalculateAutoscale();
    this.redrawAll();
  }

  private subscribeLiveTicks(symbol: string): void {
    this.tickSub?.unsubscribe();
    const upper = symbol.toUpperCase();
    if (this.activeSubscriptionSymbol && this.activeSubscriptionSymbol !== upper) {
      this.marketData.unsubscribeSymbol?.(this.activeSubscriptionSymbol);
    }
    this.activeSubscriptionSymbol = upper;

    this.tickSub = this.marketData.connectLiveStream(upper).subscribe((tickMsg) => {
      // Strictly ignore ticks meant for other instruments to prevent cross-symbol contamination
      if (tickMsg.symbol.toUpperCase() !== upper) {
        return;
      }

      if (typeof tickMsg.marketOpen === 'boolean') {
        this.marketOpen.set(tickMsg.marketOpen);
      }

      // If Replay mode is active, do not allow live incoming ticks to contaminate the historical view
      if (this.replayState.isReplayActive()) {
        return;
      }

      if (typeof tickMsg.providerEventTimestamp === 'number') {
        const lastTs = this.lastAcceptedProviderTsBySymbol.get(upper) || 0;
        if (tickMsg.providerEventTimestamp < lastTs) {
          return;
        }
        this.lastAcceptedProviderTsBySymbol.set(upper, tickMsg.providerEventTimestamp);
      }

      const activeTf = this.timeframeOverride() || this.state.activeTimeframe();
      const current = this.candles();
      const tick = tickMsg.candle;
      const tickUpdate: ITickUpdate = {
        timestamp: tick.timestamp || Date.now(),
        price: tick.close,
        volume: this.volumeSemantics() === 'unavailable' ? 0 : (tick.volume ?? 0),
        providerEventTimestamp: tickMsg.providerEventTimestamp,
      };

      const { updatedCandles } = LiveCandleAggregator.applyTick(
        current,
        tickUpdate,
        activeTf
      );

      this.candles.set(updatedCandles);
      if (updatedCandles.length > 0) {
        this.inspectedCandle.set(updatedCandles[updatedCandles.length - 1]);
      }

      // Throttle render cycles via requestAnimationFrame to coalesce high-frequency ticks
      if (!this.rafTickPending) {
        this.rafTickPending = true;
        requestAnimationFrame(() => {
          this.rafTickPending = false;
          const latest = this.candles();
          this.recomputeIndicators(latest);
          if (this.transform.scrollOffset === 0 && this.settings.autoScale && !this.settings.lockScale) {
            this.recalculateAutoscale();
          }
          this.redrawSeriesOnly();
          this.marketData.recordChartUpdateTelemetry?.(
            upper,
            Date.now(),
            latest[latest.length - 1]?.timestamp
          );
        });
      }
    });
  }

  private clampScrollOffset(rawOffset: number, totalBars: number): number {
    const visibleBars = Math.max(1, Math.floor(this.transform.width / Math.max(1, this.settings.barSpacing)));
    const minOffset = totalBars > 0 ? -(totalBars - Math.min(totalBars, 5)) : -50;
    const maxOffset = Math.max(10, Math.floor(visibleBars * 0.6));
    return Math.max(minOffset, Math.min(maxOffset, rawOffset));
  }

  private recalculateAutoscale(force: boolean = false): void {
    if (!force && (!this.settings.autoScale || this.settings.lockScale)) {
      return;
    }
    const list = this.candles();
    if (!list || list.length === 0) return;

    const totalBars = list.length;
    const visibleBarsCount = Math.ceil(this.transform.width / Math.max(1, this.settings.barSpacing));
    const rightIndex = Math.min(totalBars - 1, Math.max(0, Math.ceil(totalBars - 1 + this.transform.scrollOffset)));
    const leftIndex = Math.max(0, Math.floor(rightIndex - visibleBarsCount));

    let min = Infinity;
    let max = -Infinity;

    for (let i = leftIndex; i <= rightIndex; i++) {
      if (list[i].low < min) min = list[i].low;
      if (list[i].high > max) max = list[i].high;
    }

    // Include visible overlay indicator bounds in auto-scale calculation
    for (const ind of this.indicatorState.overlays()) {
      if (!ind.visible || !ind.cachedResult?.plots) continue;
      for (const plotData of Object.values(ind.cachedResult.plots)) {
        if (!Array.isArray(plotData)) continue;
        for (let i = leftIndex; i <= rightIndex; i++) {
          const val = plotData[i];
          if (val !== null && val !== undefined && Number.isFinite(val)) {
            if (val < min) min = val;
            if (val > max) max = val;
          }
        }
      }
    }

    if (min === Infinity || max === -Infinity) {
      min = 100;
      max = 110;
    }

    const span = max - min || 1;
    if (this.previousView && list[0]?.flow) {
      const step=+list[0].flow.bucketSize;
      min=Math.floor(min/step)*step;
      max=Math.floor(max/step)*step+step;
      const range=max-min;
      this.transform.minPrice=min-range*0.48;
      this.transform.maxPrice=max+range*0.20;
      this.transform.basePrice=list[0].close;
      return;
    }
    this.transform.minPrice = min - span * this.interaction.autoScaleBottomMargin;
    this.transform.maxPrice = max + span * this.interaction.autoScaleTopMargin;
    this.transform.basePrice = list[0]?.close || 100;
  }

  private startBarCountdownLoop(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
    }

    this.countdownTimer = setInterval(() => {
      const tf = this.timeframeOverride() || this.state.activeTimeframe();
      const cd = LiveCandleAggregator.getCountdown(Date.now(), tf);
      this.barCountdown.set(cd.formatted);

      // Redraw scales to update the countdown timer badge on the price axis
      if (this.renderer && this.candles().length > 0) {
        this.renderer.renderScales(this.candles(), cd.formatted);
        this.drawPaperAxisBadges();
      }
    }, 1000);
  }

  private getSubPaneMetrics(totalWrapperHeight?: number) {
    const h = totalWrapperHeight || this.cachedRect?.height || this.wrapperRef?.nativeElement?.clientHeight || 500;
    const availH = Math.max(120, h - this.settings.bottomTimeScaleHeight);
    const allSubPanes = this.indicatorState.subPanes();
    const visibleCount = allSubPanes.filter(s => s.visible).length;
    const hiddenCount = allSubPanes.length - visibleCount;
    const hiddenRowH = 24;
    const hiddenTotalH = hiddenCount * hiddenRowH;
    const maxVisibleBudget = Math.max(0, Math.floor(availH * 0.45) - hiddenTotalH);
    const visiblePaneH =
      visibleCount > 0
        ? Math.min(88, Math.max(52, Math.floor(maxVisibleBudget / visibleCount)))
        : 0;
    const totalSubHeight = hiddenTotalH + visibleCount * visiblePaneH;
    const mainHeight = Math.max(80, availH - totalSubHeight);

    const candles = this.candles();
    const lastIdx = candles.length - 1;
    let cursorTop = mainHeight;
    const items = allSubPanes.map(ind => {
      const paneH = ind.visible ? visiblePaneH : hiddenRowH;
      let latestValue: number | null = null;
      if (lastIdx >= 0 && ind.cachedResult?.plots) {
        const firstKey = Object.keys(ind.cachedResult.plots)[0];
        const v = firstKey ? ind.cachedResult.plots[firstKey][lastIdx] : null;
        if (v !== null && v !== undefined && Number.isFinite(v)) latestValue = v;
      }
      const item = {
        indicator: ind,
        top: cursorTop,
        height: paneH,
        verticalZoom: this.subPaneZooms.get(ind.id) ?? 1,
        panOffset: this.subPanePanOffsets.get(ind.id) ?? 0,
        latestValue,
      };
      cursorTop += paneH;
      return item;
    });

    return { availH, mainHeight, items, totalSubHeight };
  }

  public redrawAll(): void {
    if (!this.renderer) return;
    const { mainHeight, items, totalSubHeight } = this.getSubPaneMetrics();
    this.transform.height = mainHeight;
    this.subPaneHeaders.set(items);
    this.subPaneTotalHeight.set(totalSubHeight);
    this.renderer.updateViewport(this.transform, this.settings, totalSubHeight);
    this.renderer.renderBackground();
    this.renderActiveSeriesAndDrawings(items);
    this.renderer.renderScales(this.candles(), this.barCountdown());
    this.drawPaperAxisBadges();
  }

  public redrawSeriesOnly(): void {
    if (!this.renderer) return;
    const { mainHeight, items, totalSubHeight } = this.getSubPaneMetrics();
    this.transform.height = mainHeight;
    this.subPaneHeaders.set(items);
    this.subPaneTotalHeight.set(totalSubHeight);
    this.renderer.updateViewport(this.transform, this.settings, totalSubHeight);
    this.renderActiveSeriesAndDrawings(items);
    this.renderer.renderScales(this.candles(), this.barCountdown());
    this.drawPaperAxisBadges();
  }

  private drawPaperAxisBadges(): void {
    if (!this.renderer || !(this.renderer as any).transformer) return;
    const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
    const transformer = (this.renderer as any).transformer;
    const sym = this.symbolOverride() || this.state.activeSymbol();
    const prec = this.paperState.currentSymbolQuote().precision;
    renderPaperPriceAxisBadges(
      seriesCtx,
      transformer,
      this.transform.width,
      this.transform.height,
      sym,
      this.paperState.openPositions(),
      this.paperState.pendingOrders(),
      this.paperState.chartOrderPreview(),
      this.activePaperDrag,
      prec,
      this.settings.rightPriceScaleWidth
    );
  }

  private renderActiveSeriesAndDrawings(subPaneItems?: ReturnType<ChartContainerComponent['getSubPaneMetrics']>['items']): void {
    this.renderer.renderSeries(this.candles());

    // Render Indicator Overlays (SMA, EMA, Bollinger Bands, VWAP, custom formula plots)
    const isLuxSmc = (ind: any) =>
      ind.customDefinition?.engineType === 'luxalgo-smc' ||
      /Smart Money Concepts.*LuxAlgo|LuxAlgo.*Smart Money/i.test(ind.customDefinition?.name || ind.name || '');

    const formulaOverlays = this.indicatorState.overlays().filter(ind => !isLuxSmc(ind));
    this.renderer.renderIndicatorOverlays(formulaOverlays, this.candles());

    // Render Pine Script LuxAlgo Smart Money Concepts native overlays
    const smcInstances = this.indicatorState.overlays().filter(ind => ind.visible && isLuxSmc(ind));
    if (smcInstances.length > 0 && this.renderer && (this.renderer as any).transformer) {
      const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
      const transformer = (this.renderer as any).transformer;
      for (const smc of smcInstances) {
        renderLuxAlgoSmcOverlays(
          seriesCtx,
          transformer,
          this.transform.width,
          this.transform.height,
          this.candles(),
          smc.inputs || {},
          this.state.isDarkTheme()
        );
      }
    }

    // Render Non-Overlay Sub-Pane Indicators (MACD, RSI, Stochastic, ATR, OBV, etc.)
    const items = subPaneItems ?? this.getSubPaneMetrics().items;
    if (items.length > 0) {
      this.renderer.renderIndicatorSubPanes(items, this.candles());
    }

    // Render registered drawings on series canvas (unless globally hidden)
    if (!this.drawingState.hideAllDrawings()) {
      const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
      const transformer = (this.renderer as any).transformer;
      const drawings = this.drawingState.drawings();

      drawings.forEach(d => {
        if (!d.visible) return;
        const toolDef = DrawingToolRegistry.get(d.type);
        if (toolDef) {
          toolDef.render(seriesCtx, d, transformer, this.candles());
        }
      });

      // Live rubber-band preview while placing a multi-point drawing (e.g. Alt+T trendline)
      const activeTool = this.state.activeDrawingTool();
      if (activeTool && this.pendingDrawingPoints.length > 0 && this.previewDrawingPoint) {
        const previewTool = DrawingToolRegistry.get(activeTool);
        if (previewTool) {
          previewTool.render(
            seriesCtx,
            {
              id: '__preview__',
              name: 'Preview',
              symbol: this.state.activeSymbol(),
              type: activeTool as any,
              points: [...this.pendingDrawingPoints, this.previewDrawingPoint],
              style: { strokeColor: '#2962ff', strokeWidth: 2, lineDash: [5, 4] },
              visible: true,
              locked: false,
              selected: true,
              zIndex: 9999,
              createdAt: 0,
              updatedAt: 0
            },
            transformer,
            this.candles()
          );
        }
      }
    }

    if (this.previousView) {
      this.paperHitRegions=[];
      return;
    }
    // Render Paper Trading Overlays (Positions, SL/TP, Working Orders, Interactive Preview)
    if (this.renderer && (this.renderer as any).transformer) {
      const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
      const transformer = (this.renderer as any).transformer;
      const sym = this.symbolOverride() || this.state.activeSymbol();
      const prec = this.paperState.currentSymbolQuote().precision;
      this.paperHitRegions = renderPaperChartOverlays(
        seriesCtx,
        transformer,
        this.transform.width,
        this.transform.height,
        sym,
        this.paperState.openPositions(),
        this.paperState.pendingOrders(),
        this.paperState.chartOrderPreview(),
        this.activePaperDrag,
        prec,
        this.settings.rightPriceScaleWidth,
        this.hoveredPaperId
      );
    }

    // Render Strategy Backtest Trade Markers (Buy arrows & Exit tags)
    if (this.strategyState.showTradeMarkersOnChart()) {
      const result = this.strategyState.lastResult();
      if (result && result.trades.length > 0) {
        const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
        const transformer = (this.renderer as any).transformer;
        this.renderStrategyTradeMarkers(seriesCtx, transformer, result.trades);
      }
    }

    // Render Phase 2 Quant Overlays (OBs, FVGs, BOS/CHoCH, Swings, Liquidity, PDH/PDL/PWH/PWL/Session)
    if (this.quantService.config().enabled && this.quantService.latestOverview()) {
      const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
      const transformer = (this.renderer as any).transformer;
      this.renderQuantCanvasOverlays(seriesCtx, transformer, this.quantService.latestOverview());
    }

    // Render Phase 5 AscentAI Leading Advisor Overlays
    if (this.aiEnabled() && this.aiAdvisor.aiLensEnabled() && this.renderer && (this.renderer as any).transformer) {
      const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
      const transformer = (this.renderer as any).transformer;
      renderAiLensOverlays(
        seriesCtx,
        transformer,
        this.transform.width,
        this.transform.height,
        this.candles().length,
        this.aiAdvisor.outlook(),
        this.aiAdvisor.draftThesis(),
        this.aiAdvisor.thesisAssessment()
      );
    }

    // Render Trading Brain Overlays (1D/2D Main & Sub S/R, User-Added Chart Patterns, Entry/SL/TP1/TP2/Trailing SL)
    if (this.isActivePane() && this.renderer && (this.renderer as any).transformer) {
      const hasAnyTbOverlay =
        this.tradingBrain.showSrZones() ||
        this.tradingBrain.showIctOverlays() ||
        this.tradingBrain.addedPatterns().length > 0 ||
        (this.tradingBrain.showTradePlanOnChart() && this.tradingBrain.activeTradePlan() !== null);
      if (hasAnyTbOverlay) {
        const seriesCtx = this.seriesCanvasRef.nativeElement.getContext('2d')!;
        const transformer = (this.renderer as any).transformer;
        renderTradingBrainOverlays(
          seriesCtx,
          transformer,
          this.transform.width,
          this.transform.height,
          this.candles().length,
          {
            analysis: this.tradingBrain.analysis(),
            addedPatterns: this.tradingBrain.addedPatterns(),
            showSrZones: this.tradingBrain.showSrZones(),
            showMainSr: this.tradingBrain.showMainSr(),
            showSubSr: this.tradingBrain.showSubSr(),
            showIctOverlays: this.tradingBrain.showIctOverlays(),
            activeTradePlan: this.tradingBrain.activeTradePlan(),
            showTradePlanOnChart: this.tradingBrain.showTradePlanOnChart(),
            isDark: this.state.isDarkTheme(),
          }
        );
      }
    }
  }

  private findClosestCandleIndex(candlesList: ICandle[], timestamp: number): number {
    if (candlesList.length === 0) return -1;
    let bestIdx = 0;
    let bestDiff = Math.abs(candlesList[0].timestamp - timestamp);
    for (let i = 1; i < candlesList.length; i++) {
      const diff = Math.abs(candlesList[i].timestamp - timestamp);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private renderQuantCanvasOverlays(
    ctx: CanvasRenderingContext2D,
    transformer: any,
    ov: any
  ): void {
    const candlesList = this.candles();
    const cfg = this.quantService.config();
    if (!transformer || candlesList.length === 0 || !ov) return;

    const rightX = Math.max(40, this.transform.width - 10);
    ctx.save();
    ctx.font = '10px monospace';

    // 1. Key Price Levels (PDH, PDL, PWH, PWL, Session H/L)
    if (cfg.showKeyLevels && ov.indicators?.levels) {
      const lv = ov.indicators.levels;
      const entries: Array<[string, number | null]> = [
        ['PDH', lv.pdh],
        ['PDL', lv.pdl],
        ['PWH', lv.pwh],
        ['PWL', lv.pwl],
        ['SESS_H', lv.sessionHigh],
        ['SESS_L', lv.sessionLow]
      ];
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = cfg.levelColor;
      ctx.fillStyle = cfg.levelColor;
      for (const [label, price] of entries) {
        if (typeof price !== 'number') continue;
        const y = transformer.priceToScreenY(price);
        if (y < 0 || y > this.transform.height) continue;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(rightX, y);
        ctx.stroke();
        ctx.fillText(`${label} ${price.toFixed(2)}`, 8, Math.max(12, y - 3));
      }
      ctx.setLineDash([]);
    }

    // 2. Order Blocks & FVGs
    if (cfg.showOrderBlocks && Array.isArray(ov.zones?.orderBlocks)) {
      for (const ob of ov.zones.orderBlocks.filter((z: any) => !z.invalidated).slice(-6)) {
        const idx = this.findClosestCandleIndex(candlesList, ob.creationTimestamp);
        if (idx < 0) continue;
        const x1 = transformer.indexToScreenX(idx, candlesList.length);
        const yTop = transformer.priceToScreenY(ob.high);
        const yBot = transformer.priceToScreenY(ob.low);
        const h = Math.max(2, yBot - yTop);
        ctx.fillStyle = ob.direction === 'BULLISH' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';
        ctx.strokeStyle = ob.direction === 'BULLISH' ? cfg.bullishColor : cfg.bearishColor;
        ctx.fillRect(x1, yTop, Math.max(12, rightX - x1), h);
        ctx.strokeRect(x1, yTop, Math.max(12, rightX - x1), h);
      }
    }

    if (cfg.showFvg && Array.isArray(ov.zones?.fvgs)) {
      for (const fvg of ov.zones.fvgs.filter((z: any) => !z.invalidated).slice(-6)) {
        const idx = this.findClosestCandleIndex(candlesList, fvg.creationTimestamp);
        if (idx < 0) continue;
        const x1 = transformer.indexToScreenX(idx, candlesList.length);
        const yTop = transformer.priceToScreenY(fvg.high);
        const yBot = transformer.priceToScreenY(fvg.low);
        const h = Math.max(2, yBot - yTop);
        ctx.fillStyle = fvg.direction === 'BULLISH' ? 'rgba(56, 189, 248, 0.12)' : 'rgba(251, 146, 60, 0.12)';
        ctx.fillRect(x1, yTop, Math.max(12, rightX - x1), h);
      }
    }

    // 3. Liquidity Levels
    if (cfg.showLiquidity && Array.isArray(ov.liquidity?.levels)) {
      ctx.strokeStyle = cfg.liquidityColor;
      ctx.fillStyle = cfg.liquidityColor;
      ctx.setLineDash([2, 3]);
      for (const liq of ov.liquidity.levels.slice(-6)) {
        const idx = this.findClosestCandleIndex(candlesList, liq.timestamp);
        if (idx < 0) continue;
        const x1 = transformer.indexToScreenX(idx, candlesList.length);
        const y = transformer.priceToScreenY(liq.price);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(rightX, y);
        ctx.stroke();
        ctx.fillText(liq.type, x1 + 4, y - 3);
      }
      ctx.setLineDash([]);
    }

    // 4. Swing Highs/Lows & BOS/CHoCH Labels
    if (cfg.showSwings && Array.isArray(ov.structure?.swings)) {
      for (const sw of ov.structure.swings.slice(-12)) {
        const idx = this.findClosestCandleIndex(candlesList, sw.timestamp);
        if (idx < 0) continue;
        const x = transformer.indexToScreenX(idx, candlesList.length);
        const y = transformer.priceToScreenY(sw.price);
        ctx.fillStyle = sw.type === 'HIGH' ? cfg.bearishColor : cfg.bullishColor;
        ctx.fillText(sw.label || sw.type, x - 10, sw.type === 'HIGH' ? y - 6 : y + 12);
      }
    }

    if (cfg.showStructure && Array.isArray(ov.structure?.events)) {
      for (const ev of ov.structure.events.slice(-8)) {
        const idx = this.findClosestCandleIndex(candlesList, ev.candleTimestamp);
        if (idx < 0) continue;
        const x = transformer.indexToScreenX(idx, candlesList.length);
        const y = transformer.priceToScreenY(ev.priceLevel);
        ctx.fillStyle = ev.direction === 'BULLISH' ? cfg.bullishColor : cfg.bearishColor;
        ctx.fillText(ev.eventType, x - 12, y - 4);
      }
    }

    ctx.restore();
  }

  private renderStrategyTradeMarkers(
    ctx: CanvasRenderingContext2D,
    transformer: any,
    trades: any[]
  ): void {
    const candlesList = this.candles();
    if (!transformer || candlesList.length === 0) return;

    trades.forEach(t => {
      const entryIdx = candlesList.findIndex(c => Math.abs(c.timestamp - t.entryTimestamp) < 60000);
      if (entryIdx >= 0) {
        const x = transformer.indexToScreenX(entryIdx, candlesList.length);
        const y = transformer.priceToScreenY(t.entryPrice);
        // Draw Entry Arrow
        ctx.save();
        ctx.fillStyle = t.side === 'long' ? '#089981' : '#f23645';
        ctx.beginPath();
        if (t.side === 'long') {
          ctx.moveTo(x, y + 14);
          ctx.lineTo(x - 5, y + 24);
          ctx.lineTo(x + 5, y + 24);
        } else {
          ctx.moveTo(x, y - 14);
          ctx.lineTo(x - 5, y - 24);
          ctx.lineTo(x + 5, y - 24);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      const exitIdx = candlesList.findIndex(c => Math.abs(c.timestamp - t.exitTimestamp) < 60000);
      if (exitIdx >= 0) {
        const x = transformer.indexToScreenX(exitIdx, candlesList.length);
        const y = transformer.priceToScreenY(t.exitPrice);
        // Draw Exit Point
        ctx.save();
        ctx.fillStyle = t.netProfit >= 0 ? '#089981' : '#f23645';
        ctx.strokeStyle = '#131722';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  private persistViewportState(): void {
    if (this.previousView) return;
    if (typeof localStorage === 'undefined') return;
    try {
      const sym = this.symbolOverride() || this.state.activeSymbol();
      const tf = this.timeframeOverride() || this.state.activeTimeframe();
      localStorage.setItem(
        `ascentview_viewport_${this.paneId()}`,
        JSON.stringify({
          symbol: sym,
          timeframe: tf,
          scrollOffset: this.transform.scrollOffset,
          barSpacing: this.settings.barSpacing,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  private restoreViewportState(symbol: string, timeframe: string, totalBars: number): void {
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`ascentview_viewport_${this.paneId()}`);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved.symbol === symbol && saved.timeframe === timeframe) {
            if (typeof saved.barSpacing === 'number' && Number.isFinite(saved.barSpacing)) {
              this.settings.barSpacing = Math.max(
                this.settings.minBarSpacing,
                Math.min(this.settings.maxBarSpacing, saved.barSpacing)
              );
            }
            if (typeof saved.scrollOffset === 'number' && Number.isFinite(saved.scrollOffset)) {
              this.transform.scrollOffset = this.clampScrollOffset(saved.scrollOffset, totalBars);
              return;
            }
          }
        }
      } catch {
        // Ignore parse errors
      }
    }
    this.transform.scrollOffset = 0;
    this.persistViewportState();
  }

  public zoomStep(factor: number, anchorX?: number): void {
    const oldSpacing = this.settings.barSpacing;
    const nextSpacing = Math.max(
      this.settings.minBarSpacing,
      Math.min(this.settings.maxBarSpacing, oldSpacing * factor)
    );
    if (nextSpacing === oldSpacing) return;

    const pivotX = anchorX !== undefined ? anchorX : this.transform.width;
    const barsFromRightAtPivot = (this.transform.width - pivotX) / oldSpacing - this.transform.scrollOffset;
    this.settings.barSpacing = nextSpacing;
    const rawOffset = (this.transform.width - pivotX) / nextSpacing - barsFromRightAtPivot;
    this.transform.scrollOffset = this.clampScrollOffset(rawOffset, this.candles().length);

    this.recalculateAutoscale();
    this.redrawAll();
    this.loadOlderCandlesIfNeeded();
    this.persistViewportState();
  }

  public jumpToLatest(): void {
    this.transform.scrollOffset = 0;
    this.recalculateAutoscale();
    this.redrawAll();
    this.persistViewportState();
  }

  public toggleAutoScale(): void {
    this.settings.autoScale = !this.settings.autoScale;
    if (this.settings.autoScale && !this.settings.lockScale) {
      this.recalculateAutoscale(true);
      this.redrawAll();
    }
  }

  public toggleLockScale(): void {
    this.settings.lockScale = !this.settings.lockScale;
  }

  public getTransformSnapshot(): ViewportTransform {
    return { ...this.transform };
  }

  public toggleFullscreen(): void {
    const elem = this.wrapperRef.nativeElement;
    if (!document.fullscreenElement) {
      elem.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  public setScaleMode(mode: ScaleMode): void {
    this.settings.scaleMode = mode;
    this.recalculateAutoscale();
    this.redrawAll();
  }

  public resetView(): void {
    this.transform.scrollOffset = 0;
    this.settings.barSpacing = DEFAULT_CHART_SETTINGS.barSpacing;
    this.settings.scaleMode = 'normal';
    this.settings.autoScale = true;
    this.settings.lockScale = false;
    this.recalculateAutoscale(true);
    this.redrawAll();
    this.persistViewportState();
  }

  public onSettingsChanged(newSettings: ChartSettings): void {
    this.recalculateAutoscale();
    this.redrawAll();
  }

  public onPaneClicked(): void {
    this.indicatorState.setActivePane(this.paneId());
    this.paneActivated.emit(this.paneId());
    this.closeContextMenu();
  }

  public openIndicatorSettings(id: string): void {
    this.editingIndicatorId.set(id);
  }

  public getEditingIndicator() {
    const id = this.editingIndicatorId();
    if (!id) return null;
    return this.indicatorState.activeIndicators().find(i => i.id === id) || null;
  }

  public onIndicatorSettingsApplied(): void {
    const list = this.candles();
    if (list.length > 0) {
      this.indicatorState.computeAll(list);
      this.recalculateAutoscale();
      this.redrawAll();
    }
  }

  public openAxisCornerSettings(event: MouseEvent): void {
    event.stopPropagation();
    if (this.contextMenuPos()) {
      this.closeContextMenu();
      return;
    }
    const btn = event.currentTarget as HTMLElement | null;
    const rect = btn?.getBoundingClientRect();
    const x = rect ? Math.max(8, rect.right - 224) : 800;
    const y = rect ? Math.max(8, rect.top - 455) : 300;
    this.contextMenuPos.set({ x, y });
  }

  public closeContextMenu(): void {
    this.contextMenuPos.set(null);
  }

  public handleContextMenuAction(action: string): void {
    this.closeContextMenu();
    switch (action) {
      case 'reset_view':
        this.resetView();
        break;
      case 'toggle_autoscale':
        this.toggleAutoScale();
        break;
      case 'toggle_lock_scale':
        this.toggleLockScale();
        break;
      case 'scale_normal':
        this.setScaleMode('normal');
        break;
      case 'scale_percentage':
        this.setScaleMode('percentage');
        break;
      case 'scale_logarithmic':
        this.setScaleMode('logarithmic');
        break;
      case 'scale_indexed':
        this.setScaleMode('indexed');
        break;
      case 'invert_scale':
        this.settings.invertScale = !this.settings.invertScale;
        this.redrawAll();
        break;
      case 'type_candles':
        this.state.setChartType('candles');
        break;
      case 'type_heikin_ashi':
        this.state.setChartType('heikin_ashi');
        break;
      case 'type_baseline':
        this.state.setChartType('baseline');
        break;
      case 'type_ohlc':
        this.state.setChartType('bars');
        break;
      case 'type_line':
        this.state.setChartType('line');
        break;
      case 'type_area':
        this.state.setChartType('area');
        break;
      case 'open_settings':
        this.showSettingsModal.set(true);
        break;
      case 'copy_price': {
        const px = this.contextMenuPrice();
        if (px > 0 && navigator?.clipboard) {
          navigator.clipboard.writeText(String(px)).catch(() => {});
        }
        break;
      }
      case 'trade_buy_market':
        this.onQuickTradeClick('LONG');
        break;
      case 'trade_sell_market':
        this.onQuickTradeClick('SHORT');
        break;
      case 'trade_buy_limit':
        this.paperState.createChartOrderPreview('LONG', 'LIMIT', this.contextMenuPrice());
        break;
      case 'trade_buy_stop':
        this.paperState.createChartOrderPreview('LONG', 'STOP', this.contextMenuPrice());
        break;
      case 'trade_sell_limit':
        this.paperState.createChartOrderPreview('SHORT', 'LIMIT', this.contextMenuPrice());
        break;
      case 'trade_sell_stop':
        this.paperState.createChartOrderPreview('SHORT', 'STOP', this.contextMenuPrice());
        break;
      case 'trade_custom':
        this.paperState.openOrderTicket('LONG', 'LIMIT', this.contextMenuPrice());
        break;
      case 'add_alert':
        this.state.toggleDockTab('alerts');
        break;
    }
  }

  onQuickTradeClick(direction: 'LONG' | 'SHORT'): void {
    const q = this.paperState.currentSymbolQuote();
    const fallbackClose = this.candles().length > 0 ? this.candles()[this.candles().length - 1].close : 0;
    const px = (direction === 'LONG' ? q.ask : q.bid) || fallbackClose;
    if (px <= 0) return;
    // Show inline on-chart preview so user can adjust qty, type (Market/Limit/Stop), SL & TP
    // and explicitly click Buy/Sell on the chart pill to proceed.
    this.paperState.createChartOrderPreview(direction, 'MARKET', px);
    this.qtyPopover.set(null);
  }

  public setPreviewQty(val: any): void {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return;
    const spec = this.paperState.activeInstrumentSpec();
    const min = spec?.minQuantity ?? 0.01;
    const prec = spec?.quantityPrecision ?? 2;
    const next = Number(Math.max(min, num).toFixed(prec));
    this.paperState.ticketQuantity.set(next);
    this.paperState.updateChartOrderPreview({ quantity: next });
    this.scheduleSeriesRedraw();
  }

  public stepPreviewQty(dir: -1 | 1): void {
    const prev = this.paperState.chartOrderPreview();
    if (!prev) return;
    const spec = this.paperState.activeInstrumentSpec();
    const step = spec?.quantityStep ?? 0.01;
    const next = Number(prev.quantity) + dir * step;
    this.setPreviewQty(next);
  }

  public setPreviewOrderType(nextType: string): void {
    const prev = this.paperState.chartOrderPreview();
    if (!prev) return;
    const orderType = (nextType === 'LIMIT' || nextType === 'STOP' ? nextType : 'MARKET') as 'MARKET' | 'LIMIT' | 'STOP';
    this.paperState.updateChartOrderPreview({
      orderType,
      limitPrice: orderType === 'LIMIT' ? prev.price : undefined,
      stopPrice: orderType === 'STOP' ? prev.price : undefined
    });
    this.scheduleSeriesRedraw();
  }

  public getPreviewMarginUsd(prev: any): number {
    const spec = this.paperState.activeInstrumentSpec();
    const mult = spec?.contractSize ?? (String(prev.symbol).toUpperCase().includes('XAUUSD') ? 100 : 1);
    const fx = spec?.fxRateToAccount ?? 1;
    const lev = Math.max(1, Number(prev.leverage || spec?.defaultLeverage || 50));
    const notional = Number(prev.price || 0) * Number(prev.quantity || 0) * mult * fx;
    return notional / lev;
  }

  public getPreviewMarginPct(prev: any): number {
    const bal = Number(this.paperState.account()?.balance || 100000);
    if (bal <= 0) return 0;
    return (this.getPreviewMarginUsd(prev) / bal) * 100;
  }

  // --- Pointer, Axis, Multi-Touch & Hand-Tool Interaction Engine ---

  private getCanvasOffset(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.cachedRect || this.wrapperRef.nativeElement.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  private screenToLogical(screenX: number, screenY: number): ILogicalPoint {
    const transformer = (this.renderer as any).transformer;
    let price = transformer.screenYToPrice(screenY);
    const list = this.candles();
    const isMagnet = this.drawingState.magnetMode();
    const barIdx = isMagnet
      ? transformer.screenXToIndex(screenX, list.length)
      : transformer.screenXToExactIndex(screenX, list.length);
    const time = barIndexToTime(list, barIdx);
    const nearestIdx = Math.round(barIdx);
    const candle = nearestIdx >= 0 && nearestIdx < list.length ? list[nearestIdx] : undefined;

    // Magnet Mode: snap price to nearest OHLC of the hovered candle
    if (isMagnet && candle) {
      const ohlc = [candle.open, candle.high, candle.low, candle.close];
      let nearest = price;
      let minDist = Infinity;
      for (const p of ohlc) {
        const d = Math.abs(p - price);
        if (d < minDist) {
          minDist = d;
          nearest = p;
        }
      }
      price = nearest;
    }

    return { time, price };
  }

  private resetInteractionState(): void {
    const canvas = this.overlayCanvasRef?.nativeElement;
    if (canvas && this.activeDragPointerId !== null) {
      try {
        if (canvas.hasPointerCapture?.(this.activeDragPointerId)) {
          canvas.releasePointerCapture(this.activeDragPointerId);
        }
      } catch {
        // Ignore in synthetic JSDOM test environments
      }
    }
    this.isDragging = false;
    this.isPriceScaleDragging = false;
    this.isTimeScaleDragging = false;
    this.activeDragPointerId = null;
    this.draggingDrawingId = null;
    this.activeAnchorIndex = null;
    this.previewDrawingPoint = null;
    this.dragStartLogical = null;
    this.dragStartDrawingPoints = null;
    this.dragStartBarIndices = null;
    this.pinchStartDist = 0;
    this.isPanDragging.set(false);
    this.overlayCursor.set(this.state.activeDrawingTool() === 'hand' ? 'grab' : 'crosshair');
    this.persistViewportState();
  }

  private applyVerticalPan(dy: number): void {
    // Respect Auto-Scale and Scale-Lock strictly; do not silently mutate scale settings
    if (this.settings.autoScale || this.settings.lockScale || this.transform.height <= 0) {
      return;
    }

    if (this.settings.scaleMode === 'logarithmic') {
      const minLog = Math.log(Math.max(0.0001, this.dragStartMinPrice));
      const maxLog = Math.log(Math.max(0.0001, this.dragStartMaxPrice));
      const logSpan = maxLog - minLog;
      const logDelta = (dy / this.transform.height) * logSpan;
      this.transform.minPrice = Math.exp(minLog + logDelta);
      this.transform.maxPrice = Math.exp(maxLog + logDelta);
      return;
    }

    const span = this.dragStartMaxPrice - this.dragStartMinPrice;
    const deltaPrice = (dy / this.transform.height) * span;
    this.transform.minPrice = this.dragStartMinPrice + deltaPrice;
    this.transform.maxPrice = this.dragStartMaxPrice + deltaPrice;
  }

  private applyPriceScaleZoom(factor: number, startMin: number, startMax: number, anchorRatio: number = 0.5): void {
    if (this.settings.lockScale || this.transform.height <= 0) return;
    const clampedAnchor = Math.max(0, Math.min(1, anchorRatio));

    if (this.settings.scaleMode === 'logarithmic') {
      const minLog = Math.log(Math.max(0.0001, startMin));
      const maxLog = Math.log(Math.max(0.0001, startMax));
      const anchorLog = minLog + clampedAnchor * (maxLog - minLog);
      const nextMinLog = anchorLog - (anchorLog - minLog) * factor;
      const nextMaxLog = anchorLog + (maxLog - anchorLog) * factor;
      this.transform.minPrice = Math.exp(nextMinLog);
      this.transform.maxPrice = Math.exp(nextMaxLog);
      return;
    }

    const anchorPrice = startMin + clampedAnchor * (startMax - startMin);
    const nextMin = anchorPrice - (anchorPrice - startMin) * factor;
    const nextMax = anchorPrice + (startMax - anchorPrice) * factor;
    if (nextMax > nextMin) {
      this.transform.minPrice = nextMin;
      this.transform.maxPrice = nextMax;
    }
  }

  private broadcastVisibleRange(): void {
    const list = this.candles();
    if (list.length === 0) return;
    const rightIndex = Math.min(list.length - 1, Math.max(0, Math.floor(list.length - 1 + this.transform.scrollOffset)));
    const toTime = list[rightIndex]?.timestamp || Date.now();
    const fromTime = list[0]?.timestamp || toTime;
    this.syncBus.broadcastVisibleRange({
      sourcePaneId: this.paneId(),
      fromTime,
      toTime
    });
  }

  onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.closeContextMenu();

    const { x, y } = this.getCanvasOffset(event.clientX, event.clientY);
    const pointerId = event.pointerId ?? 1;
    this.activePointers.set(pointerId, { x, y });

    // Capture pointer so drags released outside canvas still terminate cleanly
    try {
      this.overlayCanvasRef?.nativeElement?.setPointerCapture?.(pointerId);
    } catch {
      // Safe fallback in unit tests
    }

    // Multi-touch Pinch Zoom detection (2 simultaneous touch pointers)
    if (this.activePointers.size === 2) {
      if (event.pointerType === 'touch') {
        this.touchController.onSecondTouchDown();
      }
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.pinchStartBarSpacing = this.settings.barSpacing;
      this.isDragging = false;
      this.isPanDragging.set(false);
      return;
    }

    // 0. Paper Trading Overlays Hit-Test (Close, Cancel, Confirm Preview, Remove/Add/Drag SL/TP/Order)
    // Ignore hover-only bounding boxes (*_BODY) so they never swallow clicks or drags on child buttons/chips.
    if (x <= this.transform.width && y <= this.transform.height && this.paperHitRegions.length > 0) {
      const hit = this.paperHitRegions.find(
        r =>
          r.kind !== 'POS_BODY' &&
          r.kind !== 'ORD_BODY' &&
          r.kind !== 'PREVIEW_BODY' &&
          x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2
      );
      if (hit) {
        if (hit.kind === 'POS_EDIT') {
          const pos = this.paperState.openPositions().find((p: any) => p.id === hit.id);
          if (pos) this.paperState.openEditPosition(pos);
          return;
        }
        if (hit.kind === 'POS_CLOSE') {
          this.paperState.closePosition(hit.id).subscribe();
          return;
        }
        if (hit.kind === 'POS_REMOVE_SL') {
          this.paperState.modifyPosition(hit.id, { stopLoss: 0 }).subscribe();
          return;
        }
        if (hit.kind === 'POS_REMOVE_TP') {
          this.paperState.modifyPosition(hit.id, { takeProfit: 0 }).subscribe();
          return;
        }
        if (hit.kind === 'ORD_CANCEL') {
          this.paperState.cancelOrder(hit.id).subscribe();
          return;
        }
        if (hit.kind === 'PREVIEW_QTY') {
          const popX = Math.max(12, Math.min(this.transform.width - 230, hit.x1 - 80));
          const popY = Math.max(12, Math.min(this.transform.height - 195, hit.y2 + 8));
          const cur = this.qtyPopover();
          this.qtyPopover.set(cur ? null : { x: popX, y: popY });
          return;
        }
        if (hit.kind === 'PREVIEW_TYPE') {
          const prev = this.paperState.chartOrderPreview();
          if (prev) {
            const next = prev.orderType === 'MARKET' ? 'LIMIT' : prev.orderType === 'LIMIT' ? 'STOP' : 'MARKET';
            this.setPreviewOrderType(next);
          }
          return;
        }
        if (hit.kind === 'PREVIEW_CONFIRM') {
          this.qtyPopover.set(null);
          this.paperState.confirmChartOrderPreview();
          return;
        }
        if (hit.kind === 'PREVIEW_CANCEL') {
          this.qtyPopover.set(null);
          this.paperState.cancelChartOrderPreview();
          return;
        }
        if (hit.kind === 'PREVIEW_REMOVE_SL') {
          this.paperState.updateChartOrderPreview({ stopLoss: 0 });
          this.paperState.ticketUseSl.set(false);
          this.scheduleSeriesRedraw();
          return;
        }
        if (hit.kind === 'PREVIEW_REMOVE_TP') {
          this.paperState.updateChartOrderPreview({ takeProfit: 0 });
          this.paperState.ticketUseTp.set(false);
          this.scheduleSeriesRedraw();
          return;
        }
        if (hit.kind === 'POS_ADD_SL' || hit.kind === 'POS_ADD_TP') {
          const dragKind = hit.kind === 'POS_ADD_SL' ? 'POS_SL' : 'POS_TP';
          this.activePaperDrag = {
            kind: dragKind,
            id: hit.id,
            proposedPrice: hit.originalPrice ?? 0,
            originalPrice: 0
          };
          this.activeDragPointerId = pointerId;
          this.overlayCursor.set('ns-resize');
          return;
        }
        if (hit.kind === 'PREVIEW_ADD_SL' || hit.kind === 'PREVIEW_ADD_TP') {
          const dragKind = hit.kind === 'PREVIEW_ADD_SL' ? 'PREVIEW_SL' : 'PREVIEW_TP';
          this.activePaperDrag = {
            kind: dragKind,
            id: hit.id,
            proposedPrice: hit.originalPrice ?? 0,
            originalPrice: 0
          };
          this.activeDragPointerId = pointerId;
          this.overlayCursor.set('ns-resize');
          return;
        }
        if (
          hit.kind === 'POS_SL' ||
          hit.kind === 'POS_TP' ||
          hit.kind === 'ORD_PRICE' ||
          hit.kind === 'PREVIEW_PRICE' ||
          hit.kind === 'PREVIEW_SL' ||
          hit.kind === 'PREVIEW_TP'
        ) {
          this.activePaperDrag = {
            kind: hit.kind,
            id: hit.id,
            proposedPrice: hit.originalPrice ?? 0,
            originalPrice: hit.originalPrice ?? 0
          };
          this.activeDragPointerId = pointerId;
          this.overlayCursor.set('ns-resize');
          return;
        }
      }
    }

    // 1. Price Axis Drag (Right Scale): vertical scale zoom when unlocked
    if (x > this.transform.width && y <= this.transform.height) {
      if (this.settings.lockScale) {
        return;
      }
      this.settings.autoScale = false;
      this.isPriceScaleDragging = true;
      this.activeDragPointerId = pointerId;
      this.dragStartY = y;
      this.dragStartMinPrice = this.transform.minPrice;
      this.dragStartMaxPrice = this.transform.maxPrice;
      this.overlayCursor.set('ns-resize');
      return;
    }

    // 1b. Sub-Pane Vertical Axis Drag (Right Scale below main price chart)
    const { items: subItems, totalSubHeight } = this.getSubPaneMetrics();
    const fullChartH = this.transform.height + totalSubHeight;
    if (x > this.transform.width && y > this.transform.height && y <= fullChartH) {
      const hitPane = subItems.find(sp => y >= sp.top && y <= sp.top + sp.height && sp.indicator.visible);
      if (hitPane) {
        this.activeSubPaneDragId = hitPane.indicator.id;
        this.dragStartSubPaneZoom = this.subPaneZooms.get(hitPane.indicator.id) ?? 1;
        this.dragStartY = y;
        this.activeDragPointerId = pointerId;
        this.overlayCursor.set('ns-resize');
        return;
      }
    }

    // 2. Time Axis Drag (Bottom Scale): horizontal bar spacing scale
    if (y > fullChartH && x <= this.transform.width) {
      this.isTimeScaleDragging = true;
      this.activeDragPointerId = pointerId;
      this.dragStartX = x;
      this.dragStartBarSpacing = this.settings.barSpacing;
      this.dragStartOffset = this.transform.scrollOffset;
      this.overlayCursor.set('ew-resize');
      return;
    }

    const activeTool = this.state.activeDrawingTool();

    // 2b. Sub-Pane Hand / Pan Tool: adjusts both horizontal time and that sub-pane's vertical view
    if (x <= this.transform.width && y > this.transform.height && y <= fullChartH) {
      const hitPane = subItems.find(sp => y >= sp.top && y <= sp.top + sp.height && sp.indicator.visible);
      if (hitPane && (activeTool === 'hand' || !activeTool || activeTool === 'cursor')) {
        this.activeSubPanePanId = hitPane.indicator.id;
        this.activeSubPanePanHeight = hitPane.height;
        this.dragStartSubPanePan = this.subPanePanOffsets.get(hitPane.indicator.id) ?? 0;
        this.activeDragPointerId = pointerId;
        this.dragStartX = x;
        this.dragStartY = y;
        this.dragStartOffset = this.transform.scrollOffset;
        this.isPanDragging.set(true);
        this.overlayCursor.set('grabbing');
        return;
      }
    }

    // 3. Dedicated Hand / Pan Tool: exclusively pans chart without touching or creating drawings
    if (activeTool === 'hand') {
      this.isDragging = true;
      this.activeDragPointerId = pointerId;
      this.dragStartX = x;
      this.dragStartY = y;
      this.dragStartOffset = this.transform.scrollOffset;
      this.dragStartMinPrice = this.transform.minPrice;
      this.dragStartMaxPrice = this.transform.maxPrice;
      this.isPanDragging.set(true);
      this.overlayCursor.set('grabbing');
      return;
    }

    // 4. Active Drawing Tool placement (ignored for default/cursor/hand)
    if (activeTool === 'zoom_in') {
      this.zoomStep(1.25, x);
      return;
    }

    if (activeTool && activeTool !== 'cursor') {
      const logical = this.screenToLogical(x, y);

      if (activeTool === 'brush' || activeTool === 'highlighter') {
        this.isFreehandDrawing = true;
        this.activeDragPointerId = pointerId;
        this.pendingDrawingPoints = [logical];
        return;
      }

      const toolDef = DrawingToolRegistry.get(activeTool);

      if (toolDef) {
        const extraProps = activeTool === 'sticker' ? { glyph: this.drawingState.activeStampGlyph() } : undefined;
        if (toolDef.requiredPoints === 1) {
          this.drawingState.addDrawing(activeTool as any, this.state.activeSymbol(), [logical], {}, extraProps);
          if (!this.drawingState.stayInDrawingMode()) {
            this.state.selectDrawingTool(null);
          }
          this.redrawSeriesOnly();
          return;
        }

        this.pendingDrawingPoints.push(logical);
        if (this.pendingDrawingPoints.length === toolDef.requiredPoints) {
          this.drawingState.addDrawing(
            activeTool as any,
            this.state.activeSymbol(),
            [...this.pendingDrawingPoints],
            {},
            extraProps
          );
          this.pendingDrawingPoints = [];
          this.previewDrawingPoint = null;
          if (!this.drawingState.stayInDrawingMode()) {
            this.state.selectDrawingTool(null);
          }
          this.redrawSeriesOnly();
          return;
        } else {
          this.previewDrawingPoint = logical;
          this.scheduleSeriesRedraw();
        }
      }
      return;
    }

    // 5. Default/Cursor mode: hit-test existing drawings first (unless globally locked), otherwise pan chart
    const transformer = (this.renderer as any)?.transformer;
    const drawings = this.drawingState.drawings();
    let hitFound = false;

    if (transformer && !this.drawingState.lockAllDrawings() && !this.drawingState.hideAllDrawings()) {
      for (let i = drawings.length - 1; i >= 0; i--) {
        const d = drawings[i];
        if (!d.visible || d.locked) continue;
        const toolDef = DrawingToolRegistry.get(d.type);
        if (toolDef) {
          const result = toolDef.hitTest(x, y, d, transformer, this.candles());
          if (result.hit) {
            const list = this.candles();
            this.drawingState.selectDrawing(d.id);
            this.draggingDrawingId = d.id;
            this.activeDragPointerId = pointerId;
            this.activeAnchorIndex = result.anchorIndex;
            this.dragStartBarIdx = transformer.screenXToExactIndex(x, list.length);
            this.dragStartLogical = {
              time: barIndexToTime(list, this.dragStartBarIdx),
              price: transformer.screenYToPrice(y)
            };
            this.dragStartDrawingPoints = d.points.map(p => ({ ...p }));
            this.dragStartBarIndices = d.points.map(p => resolveBarIndex(list, p.time));
            this.floatingToolbarPos.set({ x: event.clientX, y: Math.max(60, event.clientY - 45) });
            hitFound = true;
            this.overlayCursor.set('grabbing');
            this.redrawSeriesOnly();
            break;
          }
        }
      }
    }

    if (!hitFound) {
      this.drawingState.selectDrawing(null);
      this.redrawSeriesOnly();

      if (event.pointerType === 'touch') {
        this.activeDragPointerId = pointerId;
        this.touchController.onSingleTouchDown(pointerId, { x, y });
        return;
      }

      this.isDragging = true;
      this.activeDragPointerId = pointerId;
      this.dragStartX = x;
      this.dragStartY = y;
      this.dragStartOffset = this.transform.scrollOffset;
      this.dragStartMinPrice = this.transform.minPrice;
      this.dragStartMaxPrice = this.transform.maxPrice;
      this.isPanDragging.set(true);
      this.overlayCursor.set('grabbing');
    }
  }

  onPointerMove(event: PointerEvent): void {
    const { x, y } = this.getCanvasOffset(event.clientX, event.clientY);
    const pointerId = event.pointerId ?? 1;

    if (this.activePointers.has(pointerId)) {
      this.activePointers.set(pointerId, { x, y });
    }

    // Two-finger Pinch Zoom
    if (this.activePointers.size === 2 && this.pinchStartDist > 10) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const factor = dist / this.pinchStartDist;
      const oldSpacing = this.settings.barSpacing;
      const nextSpacing = Math.max(
        this.settings.minBarSpacing,
        Math.min(this.settings.maxBarSpacing, this.pinchStartBarSpacing * factor)
      );
      if (nextSpacing !== oldSpacing) {
        const barsAtMid = (this.transform.width - midX) / oldSpacing - this.transform.scrollOffset;
        this.settings.barSpacing = nextSpacing;
        this.transform.scrollOffset = this.clampScrollOffset(
          (this.transform.width - midX) / nextSpacing - barsAtMid,
          this.candles().length
        );
        this.recalculateAutoscale();
        this.scheduleSeriesRedraw();
        this.loadOlderCandlesIfNeeded();
      }
      return;
    }

    // Touch Gesture State Machine (prevents simultaneous pan + crosshair on mobile/tablet)
    if (event.pointerType === 'touch' && !this.isPriceScaleDragging && !this.isTimeScaleDragging && !this.draggingDrawingId && !this.activePaperDrag) {
      const touchAction = this.touchController.onTouchMove(pointerId, { x, y });
      if (touchAction === 'NONE' || touchAction === 'CROSSHAIR') {
        return;
      }
    }

    // Update hover axis & drawing grab/handle cursor hints when idle
    if (!this.isDragging && !this.isPriceScaleDragging && !this.isTimeScaleDragging && !this.draggingDrawingId) {
      if (x > this.transform.width && y <= this.transform.height) {
        this.overlayCursor.set(this.settings.lockScale ? 'crosshair' : 'ns-resize');
      } else if (y > this.transform.height && x <= this.transform.width) {
        this.overlayCursor.set('ew-resize');
      } else {
        const activeTool = this.state.activeDrawingTool();
        if (activeTool === 'hand') {
          this.overlayCursor.set('grab');
        } else if (!activeTool || activeTool === 'cursor') {
          let cursorHint: 'grab' | 'grabbing' | 'crosshair' | 'ns-resize' | 'ew-resize' | 'pointer' = 'crosshair';
          const transformer = (this.renderer as any)?.transformer;
          const drawings = this.drawingState.drawings();
          if (transformer && !this.drawingState.lockAllDrawings() && !this.drawingState.hideAllDrawings()) {
            const list = this.candles();
            for (let i = drawings.length - 1; i >= 0; i--) {
              const d = drawings[i];
              if (!d.visible || d.locked) continue;
              const toolDef = DrawingToolRegistry.get(d.type);
              if (toolDef) {
                const res = toolDef.hitTest(x, y, d, transformer, list);
                if (res.hit) {
                  cursorHint = res.anchorIndex !== null ? 'pointer' : 'grab';
                  break;
                }
              }
            }
          }
          this.overlayCursor.set(cursorHint);
        } else {
          this.overlayCursor.set('crosshair');
        }
      }
    }

    // Live rubber-band preview when placing multi-point drawing
    const currentTool = this.state.activeDrawingTool();
    if (
      currentTool &&
      currentTool !== 'cursor' &&
      currentTool !== 'hand' &&
      !this.isFreehandDrawing &&
      this.pendingDrawingPoints.length > 0 &&
      x <= this.transform.width &&
      y <= this.transform.height
    ) {
      this.previewDrawingPoint = this.screenToLogical(x, y);
      this.scheduleSeriesRedraw();
    }

    // Freehand Brush / Highlighter stroke capture
    if (this.isFreehandDrawing) {
      this.pendingDrawingPoints.push(this.screenToLogical(x, y));
      return;
    }

    // 0. Dragging Paper Trading Overlay (SL / TP / Pending Order / Order Preview)
    if (this.activePaperDrag) {
      const transformer = (this.renderer as any)?.transformer;
      if (transformer) {
        const rawPx = transformer.screenYToPrice(y);
        const tick = this.paperState.activeInstrumentSpec()?.tickSize ?? 0.01;
        const prec = this.paperState.currentSymbolQuote().precision;
        const snapped = tick > 0 ? Number((Math.round(rawPx / tick) * tick).toFixed(prec)) : Number(rawPx.toFixed(prec));
        if (snapped > 0) {
          this.activePaperDrag.proposedPrice = snapped;
          if (this.activePaperDrag.kind === 'PREVIEW_PRICE') {
            this.paperState.updateChartOrderPreview({ price: snapped, stopPrice: snapped, limitPrice: snapped });
          } else if (this.activePaperDrag.kind === 'PREVIEW_SL') {
            this.paperState.updateChartOrderPreview({ stopLoss: snapped });
          } else if (this.activePaperDrag.kind === 'PREVIEW_TP') {
            this.paperState.updateChartOrderPreview({ takeProfit: snapped });
          }
          this.scheduleSeriesRedraw();
        }
      }
      return;
    }

    // A. Dragging drawing anchor or drawing body
    if (this.draggingDrawingId) {
      const selected = this.drawingState.selectedDrawing();
      if (selected) {
        if (this.activeAnchorIndex !== null) {
          const logical = this.screenToLogical(x, y);
          const newPoints = [...selected.points];
          newPoints[this.activeAnchorIndex] = logical;
          this.drawingState.updateDrawingPoints(selected.id, newPoints);
        } else if (this.dragStartLogical && this.dragStartDrawingPoints && this.dragStartBarIndices) {
          const transformer = (this.renderer as any)?.transformer;
          const list = this.candles();
          if (transformer) {
            const currentBarIdx = transformer.screenXToExactIndex(x, list.length);
            const dBars = currentBarIdx - this.dragStartBarIdx;
            const dPrice = transformer.screenYToPrice(y) - this.dragStartLogical.price;
            const moved = this.dragStartDrawingPoints.map((p, idx) => ({
              time: barIndexToTime(list, this.dragStartBarIndices![idx] + dBars),
              price: p.price + dPrice
            }));
            this.drawingState.updateDrawingPoints(selected.id, moved);
          }
        }
        this.floatingToolbarPos.set({ x: event.clientX, y: Math.max(60, event.clientY - 45) });
        this.scheduleSeriesRedraw();
      }
      return;
    }

    // B. Chart Panning (Horizontal + optional Vertical when manual & unlocked)
    if (this.isDragging) {
      const dx = x - this.dragStartX;
      const dy = y - this.dragStartY;
      const barsDelta = (dx * this.interaction.horizontalPanSensitivity) / Math.max(1, this.settings.barSpacing);
      // Dragging RIGHT (dx > 0) reveals older bars on the left => decrease scrollOffset
      const rawOffset = this.dragStartOffset - barsDelta;
      const nextOffset = this.clampScrollOffset(rawOffset, this.candles().length);
      let needsRedraw = false;

      if (nextOffset !== this.transform.scrollOffset) {
        this.transform.scrollOffset = nextOffset;
        this.recalculateAutoscale();
        this.broadcastVisibleRange();
        this.loadOlderCandlesIfNeeded();
        needsRedraw = true;
      }

      if (!this.settings.autoScale && !this.settings.lockScale && dy !== 0) {
        this.applyVerticalPan(dy * this.interaction.verticalPanSensitivity);
        needsRedraw = true;
      }

      if (needsRedraw) {
        this.scheduleSeriesRedraw();
      }
    } else if (this.activeSubPanePanId) {
      const dx = x - this.dragStartX;
      const dy = y - this.dragStartY;
      const barsDelta = (dx * this.interaction.horizontalPanSensitivity) / Math.max(1, this.settings.barSpacing);
      const nextOffset = this.clampScrollOffset(this.dragStartOffset - barsDelta, this.candles().length);
      if (nextOffset !== this.transform.scrollOffset) {
        this.transform.scrollOffset = nextOffset;
        this.recalculateAutoscale();
        this.broadcastVisibleRange();
        this.loadOlderCandlesIfNeeded();
      }
      const nextPan = Math.max(-2, Math.min(2, this.dragStartSubPanePan + dy / Math.max(20, this.activeSubPanePanHeight)));
      this.subPanePanOffsets.set(this.activeSubPanePanId, nextPan);
      this.scheduleSeriesRedraw();
      return;
    } else if (this.activeSubPaneDragId) {
      const dy = y - this.dragStartY;
      const nextZoom = Math.max(0.2, Math.min(8, this.dragStartSubPaneZoom * Math.exp(-dy * 0.008)));
      this.subPaneZooms.set(this.activeSubPaneDragId, nextZoom);
      this.scheduleSeriesRedraw();
      return;
    } else if (this.isPriceScaleDragging) {
      if (!this.settings.lockScale) {
        const dy = y - this.dragStartY;
        const factor = Math.exp(dy * this.interaction.priceScaleDragSensitivity);
        this.applyPriceScaleZoom(factor, this.dragStartMinPrice, this.dragStartMaxPrice, 0.5);
        this.scheduleSeriesRedraw();
      }
    } else if (this.isTimeScaleDragging) {
      const dx = x - this.dragStartX;
      const factor = Math.exp(dx * this.interaction.timeScaleDragSensitivity);
      const nextSpacing = Math.max(
        this.settings.minBarSpacing,
        Math.min(this.settings.maxBarSpacing, this.dragStartBarSpacing * factor)
      );
      if (nextSpacing !== this.settings.barSpacing) {
        const barsAtAnchor = (this.transform.width - this.dragStartX) / Math.max(1, this.dragStartBarSpacing) - this.dragStartOffset;
        this.settings.barSpacing = nextSpacing;
        this.transform.scrollOffset = this.clampScrollOffset(
          (this.transform.width - this.dragStartX) / nextSpacing - barsAtAnchor,
          this.candles().length
        );
        this.recalculateAutoscale();
        this.scheduleSeriesRedraw();
        this.broadcastVisibleRange();
        this.loadOlderCandlesIfNeeded();
      }
    }

    // Hover tracking for paper trading pills (reveals [SL] / [TP] chips when not yet set)
    if (!this.activePaperDrag && !this.draggingDrawingId && this.paperHitRegions.length > 0 && x <= this.transform.width && y <= this.transform.height) {
      const hoverHit = this.paperHitRegions.find(r =>
        (r.kind === 'POS_BODY' ||
          r.kind === 'POS_ADD_SL' ||
          r.kind === 'POS_ADD_TP' ||
          r.kind === 'PREVIEW_BODY' ||
          r.kind === 'PREVIEW_ADD_SL' ||
          r.kind === 'PREVIEW_ADD_TP' ||
          r.kind === 'PREVIEW_CONFIRM' ||
          r.kind === 'PREVIEW_CANCEL' ||
          r.kind === 'PREVIEW_PRICE' ||
          r.kind === 'ORD_BODY') &&
        x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2
      );
      const nextHoverId = hoverHit ? hoverHit.id : null;
      if (nextHoverId !== this.hoveredPaperId) {
        this.hoveredPaperId = nextHoverId;
        this.scheduleSeriesRedraw();
      }
      if (hoverHit && (hoverHit.kind === 'POS_ADD_SL' || hoverHit.kind === 'POS_ADD_TP' || hoverHit.kind === 'PREVIEW_ADD_SL' || hoverHit.kind === 'PREVIEW_ADD_TP' || hoverHit.kind === 'PREVIEW_PRICE')) {
        this.overlayCursor.set('ns-resize');
      } else if (hoverHit && (hoverHit.kind === 'PREVIEW_CONFIRM' || hoverHit.kind === 'PREVIEW_CANCEL' || hoverHit.kind === 'PREVIEW_QTY' || hoverHit.kind === 'PREVIEW_TYPE')) {
        this.overlayCursor.set('pointer');
      }
    } else if (this.hoveredPaperId !== null && !this.activePaperDrag) {
      this.hoveredPaperId = null;
      this.scheduleSeriesRedraw();
    }

    // C. Inspect candle & D. Render crosshair (mouse/pen only; touch crosshair is driven by TouchGestureController)
    if (event.pointerType !== 'touch') {
      const list = this.candles();
      if (list.length > 0 && x <= this.transform.width && y <= this.transform.height) {
        const fromRightPixels = this.transform.width - x;
        const barsFromRight = Math.round(fromRightPixels / Math.max(1, this.settings.barSpacing) - this.transform.scrollOffset);
        const hoveredIdx = Math.max(0, Math.min(list.length - 1, list.length - 1 - barsFromRight));
        if (hoveredIdx !== this.lastHoveredIdx) {
          this.lastHoveredIdx = hoveredIdx;
          this.inspectedCandle.set(list[hoveredIdx]);
        }
      }

      if (this.renderer) {
        this.renderer.renderCrosshair(x, y, this.candles());
        if(this.previousView) this.flowHint.set(this.renderer.flowHint(x,y,list));

        const transformer = (this.renderer as any).transformer;
        if (transformer) {
          const hoveredPrice = transformer.screenYToPrice(y);
          const hoveredTime = this.inspectedCandle()?.timestamp || null;
          this.syncBus.broadcastCrosshair({
            sourcePaneId: this.paneId(),
            time: hoveredTime,
            price: hoveredPrice
          });
        }
      }
    }
  }

  onPointerUp(event: PointerEvent): void {
    if (this.activePaperDrag) {
      const drag = this.activePaperDrag;
      this.activePaperDrag = null;
      if (drag.proposedPrice > 0 && drag.proposedPrice !== drag.originalPrice) {
        if (drag.kind === 'POS_SL') {
          this.paperState.modifyPosition(drag.id, { stopLoss: drag.proposedPrice }).subscribe();
        } else if (drag.kind === 'POS_TP') {
          this.paperState.modifyPosition(drag.id, { takeProfit: drag.proposedPrice }).subscribe();
        } else if (drag.kind === 'ORD_PRICE') {
          this.paperState.modifyOrder(drag.id, { price: drag.proposedPrice }).subscribe();
        }
      }
      this.scheduleSeriesRedraw();
    }
    if (this.isFreehandDrawing) {
      this.isFreehandDrawing = false;
      const tool = this.state.activeDrawingTool();
      if (tool && this.pendingDrawingPoints.length >= 2) {
        this.drawingState.addDrawing(tool as any, this.state.activeSymbol(), [...this.pendingDrawingPoints]);
        if (!this.drawingState.stayInDrawingMode()) {
          this.state.selectDrawingTool(null);
        }
        this.redrawSeriesOnly();
      }
      this.pendingDrawingPoints = [];
    }
    const pointerId = event.pointerId ?? 1;
    this.activePointers.delete(pointerId);
    if (event.pointerType === 'touch') {
      this.touchController.onTouchUp(pointerId, this.activePointers.size);
    }
    if (this.activePointers.size === 0 || pointerId === this.activeDragPointerId) {
      this.activeSubPaneDragId = null;
      this.activeSubPanePanId = null;
      this.resetInteractionState();
    }
  }

  onPointerCancel(event: PointerEvent): void {
    const pointerId = event.pointerId ?? 1;
    this.activePointers.delete(pointerId);
    if (event.pointerType === 'touch') {
      this.touchController.cancel();
    }
    this.resetInteractionState();
  }

  onPointerLeave(event: PointerEvent): void {
    this.flowHint.set('');
    // If pointer is captured during an active drag outside the canvas, wait for pointerup/cancel
    if (this.isDragging || this.isPriceScaleDragging || this.isTimeScaleDragging || this.draggingDrawingId) {
      return;
    }
    if (this.touchController.getMode() === 'CROSSHAIR_PINNED') {
      return;
    }
    this.clearCrosshairDisplay();
  }

  private updateTouchCrosshair(rawPt: TouchPoint): void {
    const pt = this.touchController.applyTouchOffset(rawPt, this.transform.width, this.transform.height);
    const list = this.candles();
    if (list.length > 0 && pt.x <= this.transform.width && pt.y <= this.transform.height) {
      const fromRightPixels = this.transform.width - pt.x;
      const barsFromRight = Math.round(fromRightPixels / Math.max(1, this.settings.barSpacing) - this.transform.scrollOffset);
      const hoveredIdx = Math.max(0, Math.min(list.length - 1, list.length - 1 - barsFromRight));
      if (hoveredIdx !== this.lastHoveredIdx) {
        this.lastHoveredIdx = hoveredIdx;
        this.inspectedCandle.set(list[hoveredIdx]);
      }
    }
    if (this.renderer) {
      this.renderer.renderCrosshair(pt.x, pt.y, list);
      if(this.previousView) this.flowHint.set(this.renderer.flowHint(pt.x,pt.y,list));
      const transformer = (this.renderer as any).transformer;
      if (transformer) {
        this.syncBus.broadcastCrosshair({
          sourcePaneId: this.paneId(),
          time: this.inspectedCandle()?.timestamp || null,
          price: transformer.screenYToPrice(pt.y),
        });
      }
    }
  }

  private clearCrosshairDisplay(): void {
    this.lastHoveredIdx = -1;
    this.inspectedCandle.set(null);
    if (this.renderer) {
      this.renderer.renderCrosshair(null, null, []);
      this.syncBus.broadcastCrosshair({
        sourcePaneId: this.paneId(),
        time: null,
        price: null,
      });
    }
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const { x, y } = this.getCanvasOffset(event.clientX, event.clientY);
    const normalizedDelta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    const clampedNotches = Math.max(-2, Math.min(2, normalizedDelta / 100));

    // Wheel over Right Price Axis zooms the vertical price scale around cursor Y
    if (x > this.transform.width && y <= this.transform.height) {
      if (!this.settings.lockScale && this.transform.height > 0) {
        this.settings.autoScale = false;
        const priceFactor = Math.exp(clampedNotches * this.interaction.wheelZoomSensitivity * 1.5);
        const anchorRatio = 1 - y / this.transform.height;
        this.applyPriceScaleZoom(priceFactor, this.transform.minPrice, this.transform.maxPrice, anchorRatio);
        this.redrawAll();
      }
      return;
    }

    const { items: subItems, totalSubHeight } = this.getSubPaneMetrics();
    const fullChartH = this.transform.height + totalSubHeight;
    if (x > this.transform.width && y > this.transform.height && y <= fullChartH) {
      const hitPane = subItems.find(sp => y >= sp.top && y <= sp.top + sp.height && sp.indicator.visible);
      if (hitPane) {
        const curZoom = this.subPaneZooms.get(hitPane.indicator.id) ?? 1;
        const nextZoom = Math.max(0.2, Math.min(8, curZoom * Math.exp(-clampedNotches * 0.12)));
        this.subPaneZooms.set(hitPane.indicator.id, nextZoom);
        this.redrawSeriesOnly();
      }
      return;
    }

    const zoomFactor = Math.exp(-clampedNotches * this.interaction.wheelZoomSensitivity * 1.5);
    this.zoomStep(zoomFactor, Math.max(0, Math.min(this.transform.width, x)));

    if (this.renderer) {
      this.renderer.renderCrosshair(x, y, this.candles());
    }

    this.broadcastVisibleRange();
  }

  onDoubleClick(event: MouseEvent): void {
    const { x, y } = this.getCanvasOffset(event.clientX, event.clientY);

    // Double-click on Right Price Axis restores Auto-Scale
    if (x > this.transform.width && y <= this.transform.height) {
      if (!this.settings.lockScale) {
        this.settings.autoScale = true;
        this.recalculateAutoscale(true);
        this.redrawAll();
      }
      return;
    }

    // Double-click on Sub-Pane (or its Right Vertical Axis) resets that sub-pane's vertical zoom & pan
    const { items: subItems, totalSubHeight } = this.getSubPaneMetrics();
    const fullChartH = this.transform.height + totalSubHeight;
    if (y > this.transform.height && y <= fullChartH) {
      const hitPane = subItems.find(sp => y >= sp.top && y <= sp.top + sp.height);
      if (hitPane) {
        this.subPaneZooms.set(hitPane.indicator.id, 1);
        this.subPanePanOffsets.set(hitPane.indicator.id, 0);
        this.redrawSeriesOnly();
      }
      return;
    }

    // Double-click on Bottom Time Axis resets horizontal bar spacing & jumps to latest
    if (y > fullChartH && x <= this.transform.width) {
      this.settings.barSpacing = DEFAULT_CHART_SETTINGS.barSpacing;
      this.transform.scrollOffset = 0;
      this.recalculateAutoscale();
      this.redrawAll();
      this.broadcastVisibleRange();
    }
  }

  onContextMenu(event: MouseEvent): void {
    event.preventDefault();
    const { y } = this.getCanvasOffset(event.clientX, event.clientY);
    const transformer = (this.renderer as any)?.transformer;
    if (transformer && y <= this.transform.height) {
      const raw = transformer.screenYToPrice(y);
      const tick = this.paperState.activeInstrumentSpec()?.tickSize ?? 0.01;
      const prec = this.paperState.currentSymbolQuote().precision;
      const snapped = tick > 0 ? Number((Math.round(raw / tick) * tick).toFixed(prec)) : Number(raw.toFixed(prec));
      this.contextMenuPrice.set(snapped > 0 ? snapped : 0);
    } else {
      this.contextMenuPrice.set(0);
    }
    this.contextMenuPos.set({ x: event.clientX, y: event.clientY });
  }

  @HostListener('window:blur')
  onWindowBlur(): void {
    this.activePointers.clear();
    this.resetInteractionState();
  }

  @HostListener('selectstart', ['$event'])
  onSelectStart(event: Event): void {
    if (this.isDragging || this.isPriceScaleDragging || this.isTimeScaleDragging) {
      event.preventDefault();
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.altKey && (event.key === 'r' || event.key === 'R')) {
      event.preventDefault();
      this.resetView();
    }
    // Delete selected drawing
    if (event.key === 'Delete' || event.key === 'Backspace') {
      const target = event.target as HTMLElement;
      if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
        const id = this.drawingState.selectedDrawingId();
        if (id) {
          event.preventDefault();
          this.drawingState.deleteDrawing(id);
          this.redrawSeriesOnly();
        }
      }
    }
    // Ctrl+Z Undo / Ctrl+Y Redo
    if ((event.ctrlKey || event.metaKey) && (event.key === 'z' || event.key === 'Z')) {
      event.preventDefault();
      this.drawingState.undo();
      this.redrawSeriesOnly();
    }
    if ((event.ctrlKey || event.metaKey) && (event.key === 'y' || event.key === 'Y')) {
      event.preventDefault();
      this.drawingState.redo();
      this.redrawSeriesOnly();
    }
  }
}
