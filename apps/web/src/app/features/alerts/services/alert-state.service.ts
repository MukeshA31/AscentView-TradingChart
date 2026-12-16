import { Injectable, signal, computed, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { 
  IAlertConfig, 
  IAlertLog, 
  IAlertCondition, 
  AlertStatus, 
  AlertConditionType 
} from '../models/alert.models';
import { WatchlistStateService } from '../../watchlist/services/watchlist-state.service';
import { NotificationService } from '../../../core/services/notification.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { Subscription } from 'rxjs';

const ALERTS_STORAGE_KEY = 'ascentview_alerts_v1';
const ALERTS_HISTORY_STORAGE_KEY = 'ascentview_alerts_history_v1';

@Injectable({
  providedIn: 'root'
})
export class AlertStateService implements OnDestroy {
  private readonly watchlistState = inject(WatchlistStateService);
  private readonly notifications = inject(NotificationService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly http = inject(HttpClient, { optional: true });

  readonly alerts = signal<IAlertConfig[]>([]);
  readonly orderBlockSignals = signal<any[]>([]);
  readonly alertHistory = signal<IAlertLog[]>([]);
  readonly activeFilter = signal<'all' | 'active' | 'triggered' | 'paused'>('all');

  // Track previous prices for crossing detection
  private previousPrices = new Map<string, number>();
  private evalInterval?: any;

  readonly filteredAlerts = computed(() => {
    const list = this.alerts();
    const filter = this.activeFilter();
    if (filter === 'all') return list;
    return list.filter(a => a.status === filter);
  });

  readonly activeCount = computed(() => 
    this.alerts().filter(a => a.status === 'active').length
  );

  constructor() {
    this.loadFromStorage();
    this.startEvaluationLoop();
  }

  ngOnDestroy(): void {
    if (this.evalInterval) {
      clearInterval(this.evalInterval);
    }
  }

  refreshOrderBlockSignals(timeframe = '15m'): void {
    if (!this.http) return;
    this.http.get<any>(`/api/orderflow/signals?timeframe=${timeframe}`).subscribe({
      next: res => {
        if (res?.ok && Array.isArray(res.signals)) {
          this.orderBlockSignals.set(res.signals);
        }
      },
      error: () => {}
    });
  }

  createAlert(params: Omit<IAlertConfig, 'id' | 'createdAt' | 'updatedAt' | 'lastTriggeredAt' | 'triggerCount'>): IAlertConfig {
    const newAlert: IAlertConfig = {
      ...params,
      id: 'alt-' + Math.random().toString(36).substring(2, 9),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      lastTriggeredAt: null,
      triggerCount: 0
    };

    this.alerts.update(list => [newAlert, ...list]);
    this.saveToStorage();
    this.notifications.show({
      type: 'success',
      title: 'Alert Created',
      message: `${newAlert.name} on ${newAlert.symbol}`
    });
    return newAlert;
  }

  updateAlert(id: string, partial: Partial<IAlertConfig>): void {
    this.alerts.update(list => list.map(a => {
      if (a.id === id) {
        return { ...a, ...partial, updatedAt: Date.now() };
      }
      return a;
    }));
    this.saveToStorage();
  }

  deleteAlert(id: string): void {
    this.alerts.update(list => list.filter(a => a.id !== id));
    this.saveToStorage();
  }

  togglePause(id: string): void {
    const target = this.alerts().find(a => a.id === id);
    if (!target) return;
    const nextStatus: AlertStatus = target.status === 'active' ? 'paused' : 'active';
    this.updateAlert(id, { status: nextStatus });
  }

  clearHistory(): void {
    this.alertHistory.set([]);
    this.saveToStorage();
  }

  /**
   * Evaluates active alerts against live market quotes
   */
  public evaluateAlerts(): void {
    const quotes = this.watchlistState.liveQuotes();
    const currentAlerts = this.alerts();
    const now = Date.now();

    currentAlerts.forEach(alert => {
      if (alert.status !== 'active') return;

      // Check Expiration
      if (alert.expiresAt && now >= alert.expiresAt) {
        this.updateAlert(alert.id, { status: 'expired' });
        return;
      }

      const quote = quotes.get(alert.symbol);
      if (!quote) return;

      const currentPrice = quote.price;
      const prevPrice = this.previousPrices.get(alert.symbol) ?? currentPrice;

      const isMet = this.checkCondition(alert.condition, currentPrice, prevPrice, quote);

      if (isMet) {
        this.triggerAlert(alert, currentPrice);
      }
    });

    // Update previous prices map
    quotes.forEach((q, sym) => {
      this.previousPrices.set(sym, q.price);
    });
  }

  private checkCondition(
    condition: IAlertCondition, 
    currentPrice: number, 
    prevPrice: number, 
    quote: any
  ): boolean {
    const { type, threshold } = condition;

    switch (type) {
      case 'price_above':
        return currentPrice > threshold;

      case 'price_below':
        return currentPrice < threshold;

      case 'price_crossing':
        return (prevPrice < threshold && currentPrice >= threshold) ||
               (prevPrice > threshold && currentPrice <= threshold);

      case 'price_crossing_up':
        return prevPrice < threshold && currentPrice >= threshold;

      case 'price_crossing_down':
        return prevPrice > threshold && currentPrice <= threshold;

      case 'percent_change_up':
        return quote.changePercent >= threshold;

      case 'percent_change_down':
        return quote.changePercent <= -threshold;

      case 'volume_spike':
        return quote.volume >= threshold;

      case 'rsi_above':
      case 'rsi_below':
        // Evaluated if RSI metric exists in quote
        return false;

      default:
        return false;
    }
  }

  private triggerAlert(alert: IAlertConfig, triggeredPrice: number): void {
    const log: IAlertLog = {
      id: 'log-' + Math.random().toString(36).substring(2, 9),
      alertId: alert.id,
      symbol: alert.symbol,
      triggeredPrice,
      triggeredValue: triggeredPrice,
      message: alert.message || `${alert.name}: ${alert.condition.type.replace('_', ' ')} ${alert.condition.threshold}`,
      triggeredAt: Date.now()
    };

    // Update alert status depending on frequency
    const nextStatus: AlertStatus = alert.frequency === 'once' ? 'triggered' : 'active';
    this.updateAlert(alert.id, {
      status: nextStatus,
      lastTriggeredAt: Date.now(),
      triggerCount: alert.triggerCount + 1
    });

    // Add to History
    this.alertHistory.update(h => [log, ...h].slice(0, 50));
    this.saveToStorage();

    // Fire In-App Toast & Audio notification
    if (alert.notification.inAppPopup) {
      this.notifications.show({
        type: 'warning',
        title: `🚨 ALERT: ${alert.symbol}`,
        message: log.message
      });
    }

    if (alert.notification.soundAlert) {
      this.playAlertSound();
    }
  }

  private playAlertSound(): void {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch (e) {
      // AudioContext may be blocked before first user gesture
    }
  }

  private startEvaluationLoop(): void {
    // Check condition triggers periodically every 2 seconds
    this.evalInterval = setInterval(() => {
      this.evaluateAlerts();
    }, 2000);
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(this.alerts()));
      localStorage.setItem(ALERTS_HISTORY_STORAGE_KEY, JSON.stringify(this.alertHistory()));
    } catch (e) {
      console.warn('Failed to save alerts to localStorage', e);
    }
  }

  private loadFromStorage(): void {
    try {
      const data = localStorage.getItem(ALERTS_STORAGE_KEY);
      const history = localStorage.getItem(ALERTS_HISTORY_STORAGE_KEY);

      if (data) {
        this.alerts.set(JSON.parse(data));
      } else {
        // Bootstrap sample starter alert
        this.alerts.set([
          {
            id: 'alt-default-1',
            name: 'Reliance Resistance Breakout',
            symbol: 'NSE:RELIANCE',
            timeframe: '15m',
            condition: {
              type: 'price_above',
              threshold: 2980.00
            },
            frequency: 'once',
            notification: {
              inAppPopup: true,
              soundAlert: true,
              browserNotification: false,
              emailNotification: false
            },
            message: 'RELIANCE crossed above key resistance at 2,980.00',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            expiresAt: null,
            status: 'active',
            lastTriggeredAt: null,
            triggerCount: 0
          }
        ]);
      }

      if (history) {
        this.alertHistory.set(JSON.parse(history));
      }
    } catch (e) {
      console.warn('Failed to load alerts from storage', e);
    }
  }
}
