import { Injectable, inject, effect, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject } from 'rxjs';
import { ICandle } from '../models/chart-models';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { SessionSyncService } from '../../../core/auth/session-sync.service';

export type DataFreshnessState =
  | 'LIVE'
  | 'DELAYED'
  | 'STALE'
  | 'DISCONNECTED'
  | 'MARKET_CLOSED'
  | 'NO_PROVIDER_DATA'
  | 'UNKNOWN';

export type WsConnectionState = 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED';

export interface InstrumentMappingInfo {
  symbol: string;
  displayName: string;
  assetClass: string;
  baseCurrency: string;
  quoteCurrency: string;
  quoteProvider: string;
  quoteProviderName: string;
  quoteProviderSymbol: string;
  historicalProvider: string;
  historicalProviderName: string;
  historicalProviderSymbol: string;
  priceSemantics: 'mid' | 'last';
  pricePrecision: number;
  tickSize: number;
  sessionDescription: string;
  timezone: string;
  expectedUpdateMs: number;
  dataDelayMs: number;
}

export interface MarketTelemetryState {
  symbol: string;
  provider?: string;
  providerName?: string;
  providerSymbol?: string;
  priceSemantics?: 'mid' | 'last';
  pricePrecision?: number;
  bid?: number;
  ask?: number;
  mid?: number;
  spread?: number;
  lastPrice?: number;
  freshness: DataFreshnessState;
  marketOpen: boolean;
  providerEventTimestamp?: number;
  backendReceivedTimestamp?: number;
  backendProcessedTimestamp?: number;
  wsPublishedTimestamp?: number;
  frontendReceivedTimestamp?: number;
  chartUpdateTimestamp?: number;
  providerToBackendMs?: number;
  wsDeliveryMs?: number;
  chartUpdateMs?: number;
  totalLatencyMs?: number;
  lastCandleTimestamp?: number;
  validationErrors: string[];
}

export interface CandleResponse {
  symbol: string;
  timeframe: string;
  source?: string;
  historicalStatus?: string;
  volumeSemantics?: 'quote-ticks' | 'exchange-volume' | 'unavailable';
  hasMore?: boolean;
  marketOpen?: boolean;
  mapping?: InstrumentMappingInfo;
  quote?: {
    bid?: number;
    ask?: number;
    mid?: number;
    spread?: number;
    freshness?: DataFreshnessState;
    providerEventTimestamp?: number;
    backendReceivedTimestamp?: number;
    backendProcessedTimestamp?: number;
    providerToBackendLatencyMs?: number;
  } | null;
  count: number;
  candles: ICandle[];
}

export interface ILiveTickMessage {
  type?: 'TICK' | 'QUOTE_STATUS';
  symbol: string;
  candle: ICandle;
  provider?: string;
  providerName?: string;
  providerSymbol?: string;
  priceSemantics?: 'mid' | 'last';
  pricePrecision?: number;
  bid?: number;
  ask?: number;
  mid?: number;
  spread?: number;
  freshness?: DataFreshnessState;
  marketOpen?: boolean;
  providerEventTimestamp?: number;
  backendReceivedTimestamp?: number;
  backendProcessedTimestamp?: number;
  wsPublishedTimestamp?: number;
  frontendReceivedTimestamp?: number;
}

export interface ILiveMarketQuote {
  symbol: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  marketOpen: boolean;
  lastBarTimestamp: number;
  updatedAt: number;
  source: string;
  bid?: number;
  ask?: number;
  mid?: number;
  spread?: number;
  priceSemantics?: 'mid' | 'last';
  provider?: string;
  providerName?: string;
  providerSymbol?: string;
  pricePrecision?: number;
  tickSize?: number;
  providerEventTimestamp?: number;
  backendReceivedTimestamp?: number;
  backendProcessedTimestamp?: number;
  freshness?: DataFreshnessState;
}

export interface XauUsdDiagnosticsResponse {
  instrument: string;
  displayName?: string;
  provider?: string;
  providerName?: string;
  providerSymbol?: string;
  historicalProvider?: string;
  historicalProviderName?: string;
  timeframe: string;
  pricePrecision?: number;
  tickSize?: number;
  bid?: number | null;
  ask?: number | null;
  spread?: number | null;
  mid?: number | null;
  last?: number | null;
  priceSemantics?: 'mid' | 'last';
  providerEventTimestamp?: number | null;
  backendReceivedTimestamp?: number | null;
  backendProcessedTimestamp?: number | null;
  freshness?: DataFreshnessState;
  marketOpen?: boolean;
  lastCandleTimestamp?: number | null;
  recorded1mBarCount?: number;
  timeframeBarCount?: number;
  historicalStatus?: string;
  latency?: {
    sampleCount: number;
    lastProviderToBackendMs: number | null;
    avgProviderToBackendMs: number | null;
    maxProviderToBackendMs: number | null;
    avgBackendProcessingMs: number | null;
  };
  polling?: {
    lastPollAttemptAt: number;
    lastSuccessfulPollAt: number;
    consecutiveFailures: number;
  };
  validationErrors?: string[];
}

@Injectable({
  providedIn: 'root',
})
export class ChartMarketDataService {
  private readonly http = inject(HttpClient);
  private readonly authState = inject(AuthStateService);
  private readonly sync = inject(SessionSyncService);

  private socket: WebSocket | null = null;
  private intentionalDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private readonly symbolRefCounts = new Map<string, number>();
  private readonly tickSubject = new Subject<ILiveTickMessage>();
  private readonly reconnectedSubject = new Subject<void>();
  private readonly paperEventSubject = new Subject<any>();

  public readonly liveTicks$ = this.tickSubject.asObservable();
  public readonly reconnected$ = this.reconnectedSubject.asObservable();
  public readonly paperEvents$ = this.paperEventSubject.asObservable();

  public readonly wsConnectionState = signal<WsConnectionState>('DISCONNECTED');
  public readonly reconnectionCount = signal<number>(0);
  public readonly activeSubscriptions = signal<string[]>([]);
  public readonly telemetryBySymbol = signal<Record<string, MarketTelemetryState>>({});
  public readonly sessionDisconnectWarning = signal<string | null>(null);

  constructor() {
    effect(() => {
      const token = this.authState.accessToken();
      if (this.socket && this.socket.readyState === WebSocket.OPEN && token) {
        this.socket.send(JSON.stringify({ type: 'AUTH', token }));
      }
    });
  }

  public getLiveQuotes(): Observable<ILiveMarketQuote[]> {
    return this.http.get<ILiveMarketQuote[]>('/api/v1/market/quotes');
  }

  public getDiagnostics(symbol: string, timeframe: string = '5m'): Observable<XauUsdDiagnosticsResponse> {
    return this.http.get<XauUsdDiagnosticsResponse>(
      `/api/v1/market/diagnostics?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`
    );
  }

  public getHistoricalCandles(
    symbol: string,
    timeframe: string,
    count: number = 300,
    before?: number
  ): Observable<CandleResponse> {
    let url = `/api/v1/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}&count=${count}`;
    if (before !== undefined && Number.isFinite(before)) {
      url += `&before=${Math.floor(before)}`;
    }
    return this.http.get<CandleResponse>(url);
  }

  public recordChartUpdateTelemetry(
    symbol: string,
    chartUpdateTimestamp: number,
    lastCandleTimestamp?: number
  ): void {
    const key = symbol.toUpperCase();
    this.telemetryBySymbol.update(map => {
      const cur = map[key];
      if (!cur) return map;
      const chartUpdateMs =
        cur.frontendReceivedTimestamp !== undefined
          ? Math.max(0, chartUpdateTimestamp - cur.frontendReceivedTimestamp)
          : undefined;
      const totalLatencyMs =
        cur.providerEventTimestamp !== undefined
          ? Math.max(0, chartUpdateTimestamp - cur.providerEventTimestamp)
          : cur.totalLatencyMs;
      return {
        ...map,
        [key]: {
          ...cur,
          chartUpdateTimestamp,
          chartUpdateMs,
          totalLatencyMs,
          lastCandleTimestamp: lastCandleTimestamp ?? cur.lastCandleTimestamp,
        },
      };
    });
  }

  public updateTelemetryFromCandleResponse(res: CandleResponse): void {
    const key = res.symbol.toUpperCase();
    const lastCandle = res.candles?.[res.candles.length - 1];
    this.telemetryBySymbol.update(map => {
      const cur = map[key] || {
        symbol: key,
        freshness: 'UNKNOWN' as DataFreshnessState,
        marketOpen: res.marketOpen ?? true,
        validationErrors: [],
      };
      return {
        ...map,
        [key]: {
          ...cur,
          provider: res.mapping?.quoteProvider || res.source || cur.provider,
          providerName: res.mapping?.quoteProviderName || cur.providerName,
          providerSymbol: res.mapping?.quoteProviderSymbol || cur.providerSymbol,
          priceSemantics: res.mapping?.priceSemantics || cur.priceSemantics,
          pricePrecision: res.mapping?.pricePrecision ?? cur.pricePrecision,
          bid: res.quote?.bid ?? cur.bid,
          ask: res.quote?.ask ?? cur.ask,
          mid: res.quote?.mid ?? cur.mid,
          spread: res.quote?.spread ?? cur.spread,
          freshness: res.quote?.freshness ?? cur.freshness,
          marketOpen: res.marketOpen ?? cur.marketOpen,
          providerEventTimestamp: res.quote?.providerEventTimestamp ?? cur.providerEventTimestamp,
          backendReceivedTimestamp: res.quote?.backendReceivedTimestamp ?? cur.backendReceivedTimestamp,
          backendProcessedTimestamp: res.quote?.backendProcessedTimestamp ?? cur.backendProcessedTimestamp,
          providerToBackendMs: res.quote?.providerToBackendLatencyMs ?? cur.providerToBackendMs,
          lastCandleTimestamp: lastCandle?.timestamp ?? cur.lastCandleTimestamp,
        },
      };
    });
  }

  public connectLiveStream(symbol: string): Observable<ILiveTickMessage> {
    const upper = symbol.toUpperCase();
    this.intentionalDisconnect = false;
    this.symbolRefCounts.set(upper, (this.symbolRefCounts.get(upper) || 0) + 1);
    this.activeSubscriptions.set([...this.symbolRefCounts.keys()]);

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'SUBSCRIBE', symbol: upper }));
    } else if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
      this.openSocket();
    }

    return this.tickSubject.asObservable();
  }

  public unsubscribeSymbol(symbol: string): void {
    const upper = symbol.toUpperCase();
    const cur = this.symbolRefCounts.get(upper) || 0;
    if (cur <= 1) {
      this.symbolRefCounts.delete(upper);
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify({ type: 'UNSUBSCRIBE', symbol: upper }));
      }
    } else {
      this.symbolRefCounts.set(upper, cur - 1);
    }
    this.activeSubscriptions.set([...this.symbolRefCounts.keys()]);
  }

  private openSocket(): void {
    if (typeof WebSocket === 'undefined') return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    try {
      this.wsConnectionState.set('CONNECTING');
      const token = this.authState.accessToken();
      const wsProto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsHost = typeof window !== 'undefined' ? window.location.host : 'localhost:4000';
      const wsBase = `${wsProto}//${wsHost}/ws`;
      const wsUrl = token ? `${wsBase}?token=${encodeURIComponent(token)}` : wsBase;
      const isReconnect = this.reconnectionCount() > 0 || this.reconnectAttempts > 0;
      this.socket = new WebSocket(wsUrl);

      this.socket.onopen = () => {
        this.wsConnectionState.set('CONNECTED');
        this.reconnectAttempts = 0;
        for (const sym of this.symbolRefCounts.keys()) {
          this.socket?.send(JSON.stringify({ type: 'SUBSCRIBE', symbol: sym }));
        }
        if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = setInterval(() => {
          if (this.socket?.readyState === WebSocket.OPEN) {
            this.socket.send(JSON.stringify({ type: 'PING' }));
          }
        }, 15_000);

        if (isReconnect) {
          this.reconnectedSubject.next();
        }
      };

      this.socket.onmessage = (event) => {
        const frontendReceivedTimestamp = Date.now();
        try {
          const msg = JSON.parse(event.data);
          if (typeof msg.type === 'string' && msg.type.startsWith('paper.')) {
            this.paperEventSubject.next(msg);
            return;
          }
          if (msg.type === 'SESSION_REVOKED') {
            const reason =
              msg.reason === 'LOGGED_IN_ON_NEW_DEVICE'
                ? 'Your account was signed in on another device. Live chart updates have been disconnected.'
                : 'Your live chart session was disconnected.';
            this.sessionDisconnectWarning.set(reason);
            this.disconnect();
            return;
          }
          if ((msg.type === 'TICK' || msg.type === 'QUOTE_STATUS') && msg.candle && msg.symbol) {
            const key = String(msg.symbol).toUpperCase();
            const providerToBackendMs =
              typeof msg.providerEventTimestamp === 'number' && typeof msg.backendReceivedTimestamp === 'number'
                ? Math.max(0, msg.backendReceivedTimestamp - msg.providerEventTimestamp)
                : undefined;
            const wsDeliveryMs =
              typeof msg.wsPublishedTimestamp === 'number'
                ? Math.max(0, frontendReceivedTimestamp - msg.wsPublishedTimestamp)
                : undefined;

            this.telemetryBySymbol.update(map => {
              const prev = map[key] || {
                symbol: key,
                freshness: 'UNKNOWN' as DataFreshnessState,
                marketOpen: true,
                validationErrors: [],
              };
              return {
                ...map,
                [key]: {
                  ...prev,
                  provider: msg.provider ?? prev.provider,
                  providerName: msg.providerName ?? prev.providerName,
                  providerSymbol: msg.providerSymbol ?? prev.providerSymbol,
                  priceSemantics: msg.priceSemantics ?? prev.priceSemantics,
                  pricePrecision: msg.pricePrecision ?? prev.pricePrecision,
                  bid: msg.bid ?? prev.bid,
                  ask: msg.ask ?? prev.ask,
                  mid: msg.mid ?? prev.mid,
                  spread: msg.spread ?? prev.spread,
                  lastPrice: msg.candle.close,
                  freshness: msg.freshness ?? (msg.type === 'TICK' ? 'LIVE' : prev.freshness),
                  marketOpen: msg.marketOpen ?? prev.marketOpen,
                  providerEventTimestamp: msg.providerEventTimestamp ?? prev.providerEventTimestamp,
                  backendReceivedTimestamp: msg.backendReceivedTimestamp ?? prev.backendReceivedTimestamp,
                  backendProcessedTimestamp: msg.backendProcessedTimestamp ?? prev.backendProcessedTimestamp,
                  wsPublishedTimestamp: msg.wsPublishedTimestamp ?? prev.wsPublishedTimestamp,
                  frontendReceivedTimestamp,
                  providerToBackendMs: providerToBackendMs ?? prev.providerToBackendMs,
                  wsDeliveryMs: wsDeliveryMs ?? prev.wsDeliveryMs,
                },
              };
            });

            if (msg.type === 'TICK') {
              this.tickSubject.next({
                type: 'TICK',
                symbol: key,
                candle: msg.candle,
                provider: msg.provider,
                providerName: msg.providerName,
                providerSymbol: msg.providerSymbol,
                priceSemantics: msg.priceSemantics,
                pricePrecision: msg.pricePrecision,
                bid: msg.bid,
                ask: msg.ask,
                mid: msg.mid,
                spread: msg.spread,
                freshness: msg.freshness,
                marketOpen: msg.marketOpen,
                providerEventTimestamp: msg.providerEventTimestamp,
                backendReceivedTimestamp: msg.backendReceivedTimestamp,
                backendProcessedTimestamp: msg.backendProcessedTimestamp,
                wsPublishedTimestamp: msg.wsPublishedTimestamp,
                frontendReceivedTimestamp,
              });
            }
          }
        } catch {
          // Ignore unformatted message
        }
      };

      this.socket.onerror = () => {
        this.wsConnectionState.set('DISCONNECTED');
      };

      this.socket.onclose = () => {
        this.wsConnectionState.set('DISCONNECTED');
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        this.socket = null;
        if (!this.intentionalDisconnect && this.symbolRefCounts.size > 0) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.wsConnectionState.set('DISCONNECTED');
      if (!this.intentionalDisconnect && this.symbolRefCounts.size > 0) {
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delayMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(4, this.reconnectAttempts)));
    this.reconnectAttempts += 1;
    this.reconnectionCount.update(c => c + 1);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalDisconnect && this.symbolRefCounts.size > 0) {
        this.openSocket();
      }
    }, delayMs);
  }

  /**
   * Simulates or performs controlled disconnect for manual recovery / cleanup.
   */
  public forceReconnectForTest(): void {
    if (this.socket) {
      this.intentionalDisconnect = false;
      this.socket.close();
    }
  }

  public disconnect(): void {
    this.intentionalDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.wsConnectionState.set('DISCONNECTED');
  }
}
