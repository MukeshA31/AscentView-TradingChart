import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { InstrumentSearchService } from './instrument-search.service';

describe('InstrumentSearchService', () => {
  let service: InstrumentSearchService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [InstrumentSearchService],
    });
    service = TestBed.inject(InstrumentSearchService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('queries paginated instruments with category and exchange filters and caches results', () => {
    const mockRes = {
      items: [
        {
          id: 'nse-reliance-eq',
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
          basePrice: 1377.4,
        },
      ],
      total: 1,
      limit: 25,
      offset: 0,
      hasMore: false,
    };

    let received: any;
    service.searchInstrumentsPage('RELIANCE', 'NSE', 'stock', 25, 0).subscribe(res => (received = res));

    const req = httpMock.expectOne(
      r =>
        r.url === 'http://localhost:4000/api/v1/market/instruments' &&
        r.params.get('q') === 'RELIANCE' &&
        r.params.get('exchange') === 'NSE' &&
        r.params.get('assetType') === 'stock' &&
        r.params.get('paginated') === 'true'
    );
    req.flush(mockRes);
    expect(received.items.length).toBe(1);
    expect(received.items[0].id).toBe('nse-reliance-eq');

    // Second identical call hits cache with zero HTTP requests
    let cached: any;
    service.searchInstrumentsPage('RELIANCE', 'NSE', 'stock', 25, 0).subscribe(res => (cached = res));
    expect(cached.items[0].symbol).toBe('NSE:RELIANCE');
  });

  it('persists recent searches and favorites cleanly', () => {
    service.addRecentSearch('NSE:NIFTY');
    expect(service.recentSearches()).toEqual(['NSE:NIFTY']);

    service.toggleFavorite('NSE:NIFTY');
    expect(service.isFavorite('NSE:NIFTY')).toBe(true);
    service.toggleFavorite('NSE:NIFTY');
    expect(service.isFavorite('NSE:NIFTY')).toBe(false);
  });
});
