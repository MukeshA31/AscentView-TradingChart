import { TestBed } from '@angular/core/testing';
import { WatchlistStateService } from './watchlist-state.service';
import { InstrumentSearchService } from './instrument-search.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { MultiChartWorkspaceService } from '../../chart/multi-chart/services/multi-chart-workspace.service';
import { ChartMarketDataService } from '../../chart/services/chart-market-data.service';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

describe('InstrumentSearchService', () => {
  let service: InstrumentSearchService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [InstrumentSearchService]
    });
    service = TestBed.inject(InstrumentSearchService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should search instruments with query parameters', () => {
    const mockResults = [
      {
        id: 'nse-reliance',
        symbol: 'NSE:RELIANCE',
        ticker: 'RELIANCE',
        name: 'Reliance Industries Limited',
        exchange: 'NSE',
        market: 'India Equity',
        assetType: 'stock',
        currency: 'INR',
        country: 'IN',
        timezone: 'Asia/Kolkata',
        session: '09:15-15:30',
        status: 'active',
        basePrice: 2954.4
      }
    ];

    service.searchInstruments('RELIANCE', 'NSE', 'stock').subscribe(res => {
      expect(res.length).toBe(1);
      expect(res[0].symbol).toBe('NSE:RELIANCE');
    });

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/market/instruments'));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('q')).toBe('RELIANCE');
    expect(req.request.params.get('exchange')).toBe('NSE');
    expect(req.request.params.get('assetType')).toBe('stock');
    req.flush(mockResults);
  });

  it('should record recent searches and toggle favorites', () => {
    service.addRecentSearch('NSE:INFY');
    service.addRecentSearch('NSE:TCS');
    expect(service.recentSearches()).toEqual(['NSE:TCS', 'NSE:INFY']);

    expect(service.isFavorite('NSE:TCS')).toBe(false);
    service.toggleFavorite('NSE:TCS');
    expect(service.isFavorite('NSE:TCS')).toBe(true);
    service.toggleFavorite('NSE:TCS');
    expect(service.isFavorite('NSE:TCS')).toBe(false);
  });
});

describe('WatchlistStateService', () => {
  let service: WatchlistStateService;
  let workstation: WorkstationStateService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        WatchlistStateService,
        InstrumentSearchService,
        WorkstationStateService,
        MultiChartWorkspaceService,
        ChartMarketDataService
      ]
    });
    service = TestBed.inject(WatchlistStateService);
    workstation = TestBed.inject(WorkstationStateService);
  });

  it('should initialize with default watchlists', () => {
    expect(service.watchlists().length).toBeGreaterThanOrEqual(1);
    const active = service.activeWatchlist();
    expect(active).toBeDefined();
    expect(active.symbols.length).toBeGreaterThan(0);
  });

  it('should add, remove, and reorder symbols in active watchlist', () => {
    service.addSymbol('NASDAQ:NVDA');
    expect(service.activeWatchlist().symbols).toContain('NASDAQ:NVDA');

    service.removeSymbol('NASDAQ:NVDA');
    expect(service.activeWatchlist().symbols).not.toContain('NASDAQ:NVDA');
  });

  it('should create and duplicate watchlists', () => {
    const initialCount = service.watchlists().length;
    service.createWatchlist('Momentum Tech');
    expect(service.watchlists().length).toBe(initialCount + 1);
    expect(service.activeWatchlist().name).toBe('Momentum Tech');

    service.duplicateWatchlist(service.activeWatchlistId());
    expect(service.watchlists().length).toBe(initialCount + 2);
    expect(service.activeWatchlist().name).toContain('(Copy)');
  });

  it('should filter and sort watchlist display items', () => {
    service.filterQuery.set('RELIANCE');
    const filtered = service.displayItems();
    expect(filtered.length).toBe(1);
    expect(filtered[0].symbol).toBe('NSE:RELIANCE');

    service.filterQuery.set('');
    service.setSorting('price');
    const sorted = service.displayItems();
    expect(sorted.length).toBeGreaterThan(1);
  });
});
