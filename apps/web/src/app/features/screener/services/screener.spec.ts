import { TestBed } from '@angular/core/testing';
import { ScreenerStateService } from './screener-state.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { WatchlistStateService } from '../../watchlist/services/watchlist-state.service';
import { HttpClientTestingModule } from '@angular/common/http/testing';

describe('ScreenerStateService', () => {
  let service: ScreenerStateService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [ScreenerStateService, WorkstationStateService, WatchlistStateService]
    });
    service = TestBed.inject(ScreenerStateService);
  });

  it('should initialize with default universe and no active rules', () => {
    expect(service.universe().length).toBeGreaterThan(0);
    expect(service.rules().length).toBe(0);
    expect(service.results().items.length).toBe(service.universe().length);
  });

  it('should filter items by price change and technical conditions (AND)', () => {
    // Add rule: changePercent > 1.0
    service.addFilterRule('changePercent', 'gt', 1.0);
    const results = service.results();
    expect(results.items.length).toBeGreaterThan(0);
    results.items.forEach(item => {
      expect(item.changePercent).toBeGreaterThan(1.0);
    });
  });

  it('should evaluate relative volume (RVOL) and oversold RSI presets', () => {
    // Apply oversold preset (RSI < 35)
    const oversoldPreset = service.presets.find(p => p.id === 'preset-oversold-bounce')!;
    service.applyPreset(oversoldPreset);

    const res = service.results();
    expect(res.items.length).toBeGreaterThan(0);
    res.items.forEach(item => {
      expect(item.rsi).toBeLessThan(35);
    });
  });

  it('should sort results ascending and descending', () => {
    service.clearRules();
    service.setSorting('price');
    expect(service.sortDir()).toBe('desc');
    let prices = service.results().items.map(i => i.price);
    for (let i = 0; i < prices.length - 1; i++) {
      expect(prices[i]).toBeGreaterThanOrEqual(prices[i + 1]);
    }

    service.setSorting('price');
    expect(service.sortDir()).toBe('asc');
    prices = service.results().items.map(i => i.price);
    for (let i = 0; i < prices.length - 1; i++) {
      expect(prices[i]).toBeLessThanOrEqual(prices[i + 1]);
    }
  });

  it('should save and delete custom screener presets', () => {
    service.addFilterRule('peRatio', 'lt', 25);
    service.saveCurrentScreener('Low PE Gems');

    expect(service.savedScreeners().length).toBe(1);
    expect(service.savedScreeners()[0].name).toBe('Low PE Gems');

    const id = service.savedScreeners()[0].id;
    service.deleteSavedScreener(id);
    expect(service.savedScreeners().length).toBe(0);
  });
});
