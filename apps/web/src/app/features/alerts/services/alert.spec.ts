import { TestBed } from '@angular/core/testing';
import { AlertStateService } from './alert-state.service';
import { WatchlistStateService } from '../../watchlist/services/watchlist-state.service';
import { NotificationService } from '../../../core/services/notification.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { MultiChartWorkspaceService } from '../../chart/multi-chart/services/multi-chart-workspace.service';
import { ChartMarketDataService } from '../../chart/services/chart-market-data.service';
import { InstrumentSearchService } from '../../watchlist/services/instrument-search.service';
import { HttpClientTestingModule } from '@angular/common/http/testing';

describe('AlertStateService', () => {
  let service: AlertStateService;
  let watchlistState: WatchlistStateService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        AlertStateService,
        WatchlistStateService,
        NotificationService,
        WorkstationStateService,
        MultiChartWorkspaceService,
        ChartMarketDataService,
        InstrumentSearchService
      ]
    });
    service = TestBed.inject(AlertStateService);
    watchlistState = TestBed.inject(WatchlistStateService);
  });

  it('should initialize with default alerts', () => {
    expect(service.alerts().length).toBeGreaterThan(0);
    expect(service.activeCount()).toBeGreaterThan(0);
  });

  it('should create and delete alerts', () => {
    const initialCount = service.alerts().length;
    const created = service.createAlert({
      name: 'TCS Profit Target',
      symbol: 'NSE:TCS',
      timeframe: '15m',
      condition: {
        type: 'price_above',
        threshold: 4300.00
      },
      frequency: 'once',
      notification: {
        inAppPopup: true,
        soundAlert: true,
        browserNotification: false,
        emailNotification: false
      },
      expiresAt: null,
      status: 'active'
    });

    expect(service.alerts().length).toBe(initialCount + 1);
    expect(created.name).toBe('TCS Profit Target');

    service.deleteAlert(created.id);
    expect(service.alerts().length).toBe(initialCount);
  });

  it('should toggle pause and resume status', () => {
    const alertId = service.alerts()[0].id;
    expect(service.alerts()[0].status).toBe('active');

    service.togglePause(alertId);
    expect(service.alerts().find(a => a.id === alertId)!.status).toBe('paused');

    service.togglePause(alertId);
    expect(service.alerts().find(a => a.id === alertId)!.status).toBe('active');
  });

  it('should evaluate and trigger condition when price exceeds threshold', () => {
    // Set up alert with threshold 2900 on RELIANCE
    const alert = service.createAlert({
      name: 'Reliance Dip Test',
      symbol: 'NSE:RELIANCE',
      timeframe: '15m',
      condition: {
        type: 'price_above',
        threshold: 2900.00
      },
      frequency: 'once',
      notification: {
        inAppPopup: true,
        soundAlert: false,
        browserNotification: false,
        emailNotification: false
      },
      expiresAt: null,
      status: 'active'
    });

    // Mock quote at 2954.40 (> 2900.00)
    const quoteMap = new Map();
    quoteMap.set('NSE:RELIANCE', {
      symbol: 'NSE:RELIANCE',
      price: 2954.40,
      change: 36.50,
      changePercent: 1.25,
      volume: 1420500
    });
    (watchlistState as any).liveQuotes.set(quoteMap);

    // Run evaluation
    service.evaluateAlerts();

    const updated = service.alerts().find(a => a.id === alert.id)!;
    expect(updated.status).toBe('triggered');
    expect(updated.triggerCount).toBe(1);
    expect(service.alertHistory().length).toBeGreaterThan(0);
    expect(service.alertHistory()[0].symbol).toBe('NSE:RELIANCE');
  });
});
