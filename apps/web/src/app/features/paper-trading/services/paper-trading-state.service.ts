import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { ChartMarketDataService } from '../../chart/services/chart-market-data.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { NotificationService } from '../../../core/services/notification.service';

export type PaperOrderType = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
export type PaperDirection = 'LONG' | 'SHORT';
export type SizingMode =
  | 'FIXED_QTY'
  | 'FIXED_UNITS'
  | 'FIXED_LOTS'
  | 'FIXED_CONTRACTS'
  | 'TRADE_VALUE'
  | 'MARGIN_AMOUNT'
  | 'FIXED_RISK'
  | 'PERCENT_EQUITY';

export interface ChartOrderPreview {
  id: string;
  symbol: string;
  direction: PaperDirection;
  orderType: PaperOrderType;
  price: number;
  stopPrice?: number;
  limitPrice?: number;
  quantity: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
}

@Injectable({
  providedIn: 'root'
})
export class PaperTradingStateService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthStateService);
  private readonly marketData = inject(ChartMarketDataService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly notifications = inject(NotificationService);

  readonly dashboard = signal<any>(null);
  readonly loading = signal<boolean>(false);
  readonly loadError = signal<string | null>(null);
  readonly busy = signal<boolean>(false);

  readonly selectedAccountId = signal<string | undefined>(undefined);
  readonly isOrderTicketOpen = signal<boolean>(false);
  readonly oneClickTrading = signal<boolean>(false);
  readonly quickModifyOnDrag = signal<boolean>(true);

  readonly activeInstrumentSpec = signal<any>(null);
  readonly activeQuote = signal<any>(null);

  // Synchronized ticket draft & chart order preview
  readonly ticketDirection = signal<PaperDirection>('LONG');
  readonly ticketOrderType = signal<PaperOrderType>('MARKET');
  readonly ticketPrice = signal<number>(0);
  readonly ticketLimitPrice = signal<number>(0);
  readonly ticketQuantity = signal<number>(1);
  readonly ticketSizingMode = signal<SizingMode>('FIXED_QTY');
  readonly ticketLeverage = signal<number>(50);
  readonly ticketUseSl = signal<boolean>(false);
  readonly ticketSl = signal<number>(0);
  readonly ticketUseTp = signal<boolean>(false);
  readonly ticketTp = signal<number>(0);
  readonly ticketTif = signal<'GTC' | 'DAY' | 'IOC' | 'FOK'>('GTC');

  readonly chartOrderPreview = signal<ChartOrderPreview | null>(null);
  readonly editingPosition = signal<any | null>(null);

  // Derived reactive views
  readonly account = computed(() => this.dashboard()?.account ?? null);
  readonly accounts = computed<any[]>(() => this.dashboard()?.accounts ?? []);
  readonly openPositions = computed<any[]>(() => this.dashboard()?.openPositions ?? []);
  readonly pendingOrders = computed<any[]>(() => this.dashboard()?.pendingOrders ?? []);
  readonly orderHistory = computed<any[]>(() => this.dashboard()?.orderHistory ?? []);
  readonly tradeHistory = computed<any[]>(() => this.dashboard()?.tradeHistory ?? []);
  readonly balanceHistory = computed<any[]>(() => this.dashboard()?.balanceHistory ?? []);
  readonly activityLog = computed<any[]>(() => this.dashboard()?.activityLog ?? []);
  readonly rejectedTrades = computed<any[]>(() => this.dashboard()?.rejectedTrades ?? []);
  readonly analytics = computed<any>(() => this.dashboard()?.analytics ?? null);
  readonly riskConfig = computed<any>(() => this.dashboard()?.config ?? null);
  readonly killSwitch = computed<any>(() => this.dashboard()?.killSwitch ?? { active: false, auditLog: [] });
  readonly warnings = computed<string[]>(() => this.dashboard()?.warnings ?? []);

  // Current chart symbol quote from telemetry or fetched quote
  readonly currentSymbolQuote = computed(() => {
    const sym = this.workstation.activeSymbol();
    const key = sym.toUpperCase();
    const tele = this.marketData.telemetryBySymbol?.()?.[key];
    const fetched = this.activeQuote();
    const bid = tele?.bid ?? tele?.lastPrice ?? fetched?.bid ?? fetched?.last ?? 0;
    const ask = tele?.ask ?? tele?.lastPrice ?? fetched?.ask ?? fetched?.last ?? 0;
    const spread = bid > 0 && ask > 0 ? Number(Math.max(0, ask - bid).toFixed(tele?.pricePrecision ?? 3)) : (fetched?.spread ?? 0);
    return {
      symbol: sym,
      bid,
      ask,
      mid: tele?.mid ?? (bid > 0 && ask > 0 ? (bid + ask) / 2 : 0),
      spread,
      provider: tele?.providerName ?? tele?.provider ?? fetched?.provider ?? 'Live Feed',
      freshness: tele?.freshness ?? fetched?.freshness ?? 'LIVE',
      marketOpen: tele?.marketOpen ?? fetched?.marketOpen ?? true,
      timestamp: tele?.backendProcessedTimestamp ?? fetched?.timestamp ?? Date.now(),
      precision: tele?.pricePrecision ?? this.activeInstrumentSpec()?.pricePrecision ?? 2
    };
  });

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) {
        untracked(() => this.loadDashboard());
      } else {
        this.dashboard.set(null);
        this.selectedAccountId.set(undefined);
        this.loading.set(false);
      }
    });

    // Refresh spec + quote when active chart symbol changes and ticket is open (or on demand)
    effect(() => {
      const sym = this.workstation.activeSymbol();
      const open = this.isOrderTicketOpen();
      if (sym && open) {
        this.loadInstrumentQuote(sym);
      }
    });

    // Listen to real-time WebSocket paper.* events
    this.marketData.paperEvents$?.subscribe(evt => {
      this.handlePaperWsEvent(evt);
    });

    // Reconcile on WebSocket reconnect
    this.marketData.reconnected$?.subscribe(() => {
      this.loadDashboard();
    });

    // Live mark-to-market update from incoming chart ticks (smooth 60fps UI P&L)
    this.marketData.liveTicks$?.subscribe(tick => {
      this.applyLiveTickToPositions(tick);
    });
  }

  private apiParams(): string {
    const id = this.selectedAccountId();
    return id ? `?accountId=${encodeURIComponent(id)}` : '';
  }

  loadDashboard(accountId?: string): void {
    if (!this.auth.isAuthenticated()) return;
    if (accountId !== undefined) this.selectedAccountId.set(accountId);
    this.loading.set(this.dashboard() === null);
    this.loadError.set(null);
    this.http.get<any>(`/api/v1/paper/dashboard${this.apiParams()}`).subscribe({
      next: res => {
        if (res.ok && res.dashboard) {
          this.dashboard.set(res.dashboard);
          if (!this.selectedAccountId() && res.dashboard.account?.id) {
            this.selectedAccountId.set(res.dashboard.account.id);
          }
        }
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set('Unable to load paper trading account.');
        this.loading.set(false);
      }
    });
  }

  loadInstrumentQuote(symbol: string): void {
    this.http.get<any>(`/api/v1/paper/quote/${encodeURIComponent(symbol)}`).subscribe({
      next: res => {
        if (res.ok) {
          this.activeInstrumentSpec.set(res.spec);
          this.activeQuote.set(res.quote);
          if (res.spec) {
            this.ticketLeverage.set(res.spec.defaultLeverage ?? 10);
            this.ticketQuantity.set(res.spec.minQuantity ?? 1);
          }
        }
      },
      error: () => {}
    });
  }

  openOrderTicket(direction: PaperDirection, orderType: PaperOrderType = 'MARKET', price?: number): void {
    this.ticketDirection.set(direction);
    this.ticketOrderType.set(orderType);
    const q = this.currentSymbolQuote();
    const targetPrice = price ?? (direction === 'LONG' ? q.ask : q.bid);
    if (targetPrice > 0) {
      this.ticketPrice.set(targetPrice);
      if (orderType === 'STOP_LIMIT') this.ticketLimitPrice.set(targetPrice);
    }
    this.isOrderTicketOpen.set(true);
  }

  createChartOrderPreview(direction: PaperDirection, orderType: PaperOrderType, price: number): void {
    const sym = this.workstation.activeSymbol();
    const spec = this.activeInstrumentSpec();
    const qty = Math.max(spec?.minQuantity ?? 1, this.ticketQuantity() || 1);
    const lev = this.ticketLeverage() || spec?.defaultLeverage || 10;
    const preview: ChartOrderPreview = {
      id: `prev_${Date.now()}`,
      symbol: sym,
      direction,
      orderType,
      price,
      stopPrice: orderType === 'STOP' || orderType === 'STOP_LIMIT' ? price : undefined,
      limitPrice: orderType === 'LIMIT' || orderType === 'STOP_LIMIT' ? price : undefined,
      quantity: qty,
      stopLoss: this.ticketUseSl() ? this.ticketSl() : 0,
      takeProfit: this.ticketUseTp() ? this.ticketTp() : 0,
      leverage: lev
    };
    this.chartOrderPreview.set(preview);
    // Keep chart clean: inline on-chart preview lets users drag entry/TP/SL and click Buy/Sell directly
    // without jumping into the right-hand Order Ticket panel.
  }

  updateChartOrderPreview(patch: Partial<ChartOrderPreview>): void {
    this.chartOrderPreview.update(prev => {
      if (!prev) return null;
      const next = { ...prev, ...patch };
      this.ticketPrice.set(next.price);
      if (next.stopLoss > 0) {
        this.ticketUseSl.set(true);
        this.ticketSl.set(next.stopLoss);
      }
      if (next.takeProfit > 0) {
        this.ticketUseTp.set(true);
        this.ticketTp.set(next.takeProfit);
      }
      return next;
    });
  }

  cancelChartOrderPreview(): void {
    this.chartOrderPreview.set(null);
  }

  openEditPosition(pos: any): void {
    this.editingPosition.set(pos);
    if (pos?.instrument) {
      this.loadInstrumentQuote(pos.instrument);
    }
  }

  closeEditPosition(): void {
    this.editingPosition.set(null);
  }

  confirmChartOrderPreview(): void {
    const prev = this.chartOrderPreview();
    if (!prev) return;
    this.submitOrder({
      instrument: prev.symbol,
      direction: prev.direction,
      orderType: prev.orderType,
      entryPrice: prev.price,
      stopPrice: prev.stopPrice,
      limitPrice: prev.limitPrice,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: prev.quantity,
      leverage: prev.leverage,
      stopLoss: prev.stopLoss > 0 ? prev.stopLoss : undefined,
      takeProfit: prev.takeProfit > 0 ? prev.takeProfit : undefined,
      timeInForce: this.ticketTif()
    }).subscribe({
      next: () => {
        this.chartOrderPreview.set(null);
      },
      error: () => {}
    });
  }

  submitOrder(payload: Record<string, any>): Observable<any> {
    this.busy.set(true);
    const body = {
      ...payload,
      accountId: this.selectedAccountId(),
      idempotencyKey: payload['idempotencyKey'] ?? `idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    };
    return this.http.post<any>('/api/v1/paper/orders', body).pipe(
      tap({
        next: res => {
          this.busy.set(false);
          this.notifications.show({
            type: 'success',
            title: `Paper ${res.order?.direction ?? ''} ${res.order?.status ?? 'SUBMITTED'}`,
            message: `${res.order?.instrument} Qty ${res.order?.quantity}${res.order?.fillPrice ? ' @ ' + res.order.fillPrice : ''}`
          });
          this.loadDashboard();
        },
        error: err => {
          this.busy.set(false);
          const msg = err?.error?.validation?.reasons?.join('; ') ?? err?.error?.error ?? 'Order rejected';
          this.notifications.show({ type: 'error', title: 'Paper Order Rejected', message: msg });
          this.loadDashboard();
        }
      })
    );
  }

  modifyPosition(positionId: string, patch: { stopLoss?: number; takeProfit?: number }): Observable<any> {
    return this.http.patch<any>(`/api/v1/paper/positions/${positionId}${this.apiParams()}`, patch).pipe(
      tap({
        next: () => {
          this.notifications.show({ type: 'info', title: 'Position Updated', message: 'Stop Loss / Take Profit saved' });
          this.loadDashboard();
        },
        error: err => {
          this.notifications.show({ type: 'error', title: 'Invalid Exit Placement', message: err?.error?.error ?? 'Modification rejected' });
          this.loadDashboard();
        }
      })
    );
  }

  closePosition(positionId: string, exitPrice?: number, quantity?: number): Observable<any> {
    this.busy.set(true);
    return this.http
      .post<any>(`/api/v1/paper/positions/${positionId}/close${this.apiParams()}`, { exitPrice, quantity })
      .pipe(
        tap({
          next: res => {
            this.busy.set(false);
            const pnl = Number(res.trade?.netPnl ?? 0);
            this.notifications.show({
              type: 'success',
              title: 'Position Closed',
              message: `${res.trade?.instrument} Net P&L: ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}`
            });
            this.loadDashboard();
          },
          error: () => {
            this.busy.set(false);
          }
        })
      );
  }

  reversePosition(positionId: string): Observable<any> {
    this.busy.set(true);
    return this.http.post<any>(`/api/v1/paper/positions/${positionId}/reverse${this.apiParams()}`, {}).pipe(
      tap({
        next: () => {
          this.busy.set(false);
          this.loadDashboard();
        },
        error: () => {
          this.busy.set(false);
        }
      })
    );
  }

  closeAllPositions(): Observable<any> {
    this.busy.set(true);
    return this.http.post<any>(`/api/v1/paper/positions/close-all${this.apiParams()}`, {}).pipe(
      tap({
        next: res => {
          this.busy.set(false);
          this.notifications.show({ type: 'info', title: 'All Positions Closed', message: `Closed ${res.closedCount ?? 0} positions` });
          this.loadDashboard();
        },
        error: () => {
          this.busy.set(false);
        }
      })
    );
  }

  modifyOrder(orderId: string, patch: Record<string, any>): Observable<any> {
    return this.http.patch<any>(`/api/v1/paper/orders/${orderId}${this.apiParams()}`, patch).pipe(
      tap({
        next: () => {
          this.notifications.show({ type: 'info', title: 'Order Modified', message: 'Working order updated' });
          this.loadDashboard();
        },
        error: err => {
          this.notifications.show({ type: 'error', title: 'Modify Order Failed', message: err?.error?.error ?? 'Could not modify order' });
          this.loadDashboard();
        }
      })
    );
  }

  cancelOrder(orderId: string): Observable<any> {
    return this.http.post<any>(`/api/v1/paper/orders/${orderId}/cancel${this.apiParams()}`, {}).pipe(
      tap({
        next: () => {
          this.notifications.show({ type: 'info', title: 'Order Cancelled', message: 'Working order removed' });
          this.loadDashboard();
        }
      })
    );
  }

  toggleKillSwitch(active: boolean): void {
    this.busy.set(true);
    this.http
      .post<any>(`/api/v1/paper/kill-switch${this.apiParams()}`, {
        active,
        reason: active ? 'User activated kill switch' : 'User resumed paper trading'
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.loadDashboard();
        },
        error: () => {
          this.busy.set(false);
        }
      });
  }

  updateRiskConfig(patch: Record<string, any>): void {
    this.http.put<any>(`/api/v1/paper/config${this.apiParams()}`, patch).subscribe({
      next: () => {
        this.notifications.show({ type: 'success', title: 'Risk Settings Saved', message: 'Paper risk limits updated' });
        this.loadDashboard();
      }
    });
  }

  resetAccount(startingCapital = 100_000): void {
    this.busy.set(true);
    this.http.post<any>(`/api/v1/paper/account/reset${this.apiParams()}`, { startingCapital }).subscribe({
      next: () => {
        this.busy.set(false);
        this.chartOrderPreview.set(null);
        this.loadDashboard();
      },
      error: () => {
        this.busy.set(false);
      }
    });
  }

  createAccount(label: string, startingCapital = 100_000): void {
    this.http.post<any>('/api/v1/paper/accounts', { label, startingCapital }).subscribe({
      next: res => {
        if (res.ok && res.account?.id) {
          this.loadDashboard(res.account.id);
        }
      }
    });
  }

  private handlePaperWsEvent(evt: any): void {
    if (!evt || (this.selectedAccountId() && evt.accountId && evt.accountId !== this.selectedAccountId())) {
      return;
    }
    this.dashboard.update(prev => {
      if (!prev) return prev;
      const next = { ...prev };
      if (evt.type === 'paper.account.updated' && evt.payload?.account) {
        next.account = evt.payload.account;
      } else if (evt.type === 'paper.position.updated' && evt.payload?.position) {
        const up = evt.payload.position;
        next.openPositions = (prev.openPositions ?? []).map((p: any) => (p.id === up.id ? up : p));
      } else if (evt.type === 'paper.position.opened' && evt.payload?.position) {
        const op = evt.payload.position;
        const exists = (prev.openPositions ?? []).some((p: any) => p.id === op.id);
        next.openPositions = exists ? prev.openPositions : [op, ...(prev.openPositions ?? [])];
      } else if (evt.type === 'paper.position.closed') {
        this.loadDashboard();
      } else if (evt.type === 'paper.order.filled' || evt.type === 'paper.order.cancelled' || evt.type === 'paper.order.updated') {
        this.loadDashboard();
      } else if (evt.type === 'paper.kill_switch.updated' && evt.payload?.killSwitch) {
        next.killSwitch = evt.payload.killSwitch;
      }
      return next;
    });
  }

  private applyLiveTickToPositions(tick: any): void {
    const dash = this.dashboard();
    if (!dash || !Array.isArray(dash.openPositions) || dash.openPositions.length === 0) return;
    const symKey = String(tick.symbol ?? '').toUpperCase().replace(/^(FX|BINANCE|CRYPTO):/i, '');
    const bid = Number(tick.bid ?? tick.candle?.close ?? 0);
    const ask = Number(tick.ask ?? tick.candle?.close ?? 0);
    if (bid <= 0 || ask <= 0) return;

    let changed = false;
    const updatedPositions = dash.openPositions.map((p: any) => {
      const pKey = String(p.instrument).toUpperCase().replace(/^(FX|BINANCE|CRYPTO):/i, '');
      if (pKey !== symKey) return p;
      changed = true;
      const exitPrice = p.direction === 'LONG' ? bid : ask;
      const mult = Number(p.contractMultiplier ?? 1);
      const diff = p.direction === 'LONG' ? exitPrice - p.entryPrice : p.entryPrice - exitPrice;
      const unrealizedPnl = Number((diff * p.quantity * mult).toFixed(4));
      const unrealizedPnlPct = p.marginUsed > 0 ? Number(((unrealizedPnl / p.marginUsed) * 100).toFixed(2)) : 0;
      return {
        ...p,
        currentPrice: tick.candle?.close ?? exitPrice,
        currentExecutablePrice: exitPrice,
        unrealizedPnl,
        unrealizedPnlPct
      };
    });

    if (!changed) return;
    const totalUnrealized = updatedPositions.reduce((s: number, p: any) => s + Number(p.unrealizedPnl ?? 0), 0);
    const acct = dash.account;
    const equity = Number((Number(acct.balance) + totalUnrealized).toFixed(4));
    const availableMargin = Number(Math.max(0, equity - Number(acct.usedMargin ?? 0) - Number(acct.reservedMargin ?? 0)).toFixed(4));
    this.dashboard.set({
      ...dash,
      openPositions: updatedPositions,
      account: {
        ...acct,
        equity,
        unrealizedPnl: Number(totalUnrealized.toFixed(4)),
        availableMargin
      }
    });
  }
}
