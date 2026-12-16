import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { AdvancedMarketToolsService } from './advanced-market-tools.service';
import { DrawingToolRegistry } from '../../chart/drawing/engine/drawing-registry';
import { IndicatorRegistry } from '../../chart/indicators/engine/indicator-registry';
import { ICandle } from '../../chart/models/chart-models';

describe('AdvancedMarketToolsService & Advanced Tools', () => {
  let service: AdvancedMarketToolsService;
  let httpMock: HttpTestingController;

  const mockCandles: ICandle[] = Array.from({ length: 100 }, (_, i) => ({
    timestamp: 1700000000000 + i * 900000,
    open: 2000 + i,
    high: 2010 + i,
    low: 1990 + i,
    close: 2005 + i,
    volume: 50000
  }));

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AdvancedMarketToolsService,
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(AdvancedMarketToolsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should fetch market overview summary from backend API', () => {
    service.getMarketOverview().subscribe(res => {
      expect(res.indices.length).toBe(4);
      expect(res.topGainers.length).toBe(3);
      expect(res.marketBreadth.advances).toBe(1420);
    });

    const req = httpMock.expectOne('http://localhost:4000/api/v1/market/overview');
    expect(req.request.method).toBe('GET');
    req.flush({
      indices: [{ symbol: 'NSE:NIFTY50', name: 'Nifty 50', price: 24350, change: 140, changePercent: 0.58 }],
      topGainers: [{}, {}, {}],
      topLosers: [],
      volumeLeaders: [],
      marketBreadth: { advances: 1420, declines: 810, unchanged: 70, totalVolume: 5000000 }
    });
  });

  it('should fetch economic calendar filtered by country', () => {
    service.getEconomicCalendar('IN').subscribe(events => {
      expect(events.length).toBe(1);
      expect(events[0].country).toBe('IN');
    });

    const req = httpMock.expectOne('http://localhost:4000/api/v1/market/economic-calendar?country=IN');
    expect(req.request.method).toBe('GET');
    req.flush([
      { id: 'eco-1', country: 'IN', event: 'RBI Interest Rate Decision', date: '2026-12-05', time: '10:00 IST', importance: 'high', previous: '6.5%' }
    ]);
  });

  it('should have Anchored VWAP and Pivot Points registered in IndicatorRegistry', () => {
    const avwap = IndicatorRegistry.get('anchored_vwap');
    expect(avwap).toBeDefined();
    expect(avwap?.metadata.isOverlay).toBe(true);

    const pivots = IndicatorRegistry.get('pivot_points');
    expect(pivots).toBeDefined();
    expect(pivots?.metadata.styles.length).toBe(3);

    // Calculation verification
    const avwapResult = avwap?.execute(mockCandles, { anchorBarsAgo: 40 });
    expect(avwapResult?.plots['plot'].length).toBe(100);

    const pivotsResult = pivots?.execute(mockCandles, { lookback: 20 });
    expect(pivotsResult?.plots['pivot'].length).toBe(100);
  });

  it('should have Trend-Based Fib Extension and Andrews Pitchfork in DrawingToolRegistry', () => {
    const fibExt = DrawingToolRegistry.get('fib_extension');
    expect(fibExt).toBeDefined();
    expect(fibExt?.requiredPoints).toBe(3);

    const pitchfork = DrawingToolRegistry.get('pitchfork');
    expect(pitchfork).toBeDefined();
    expect(pitchfork?.requiredPoints).toBe(3);
  });
});
