import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { map, catchError, tap } from 'rxjs/operators';
import { CategorySummary, INormalizedInstrument, InstrumentSearchResponse } from '../models/watchlist.models';

const RECENT_SEARCHES_KEY = 'ascentview_recent_searches_v1';
const FAVORITE_SYMBOLS_KEY = 'ascentview_favorite_symbols_v1';

@Injectable({
  providedIn: 'root'
})
export class InstrumentSearchService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = 'http://localhost:4000/api/v1/market';
  private readonly searchCache = new Map<string, InstrumentSearchResponse>();

  readonly recentSearches = signal<string[]>([]);
  readonly favoriteSymbols = signal<string[]>([]);

  constructor() {
    this.loadPersistedState();
  }

  searchInstruments(query: string, exchange?: string, assetType?: string): Observable<INormalizedInstrument[]> {
    return this.searchInstrumentsPage(query, exchange, assetType, 50, 0).pipe(
      map(res => res.items),
      catchError(() => of([]))
    );
  }

  searchInstrumentsPage(
    query: string,
    exchange?: string,
    assetType?: string,
    limit: number = 30,
    offset: number = 0
  ): Observable<InstrumentSearchResponse> {
    const q = (query || '').trim();
    const ex = exchange && exchange !== 'ALL' ? exchange.toUpperCase() : '';
    const cat = assetType && assetType !== 'all' ? assetType.toLowerCase() : '';
    const cacheKey = `${q}|${ex}|${cat}|${limit}|${offset}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached) {
      return of(cached);
    }

    const params: Record<string, string> = {
      paginated: 'true',
      limit: String(limit),
      offset: String(offset),
    };
    if (q) params['q'] = q;
    if (ex) params['exchange'] = ex;
    if (cat) params['assetType'] = cat;

    return this.http.get<InstrumentSearchResponse | INormalizedInstrument[]>(`${this.baseUrl}/instruments`, { params }).pipe(
      map(raw => {
        if (Array.isArray(raw)) {
          return {
            items: raw,
            total: raw.length,
            limit,
            offset,
            hasMore: false,
          };
        }
        return raw;
      }),
      tap(res => {
        if (this.searchCache.size > 100) {
          this.searchCache.clear();
        }
        this.searchCache.set(cacheKey, res);
      }),
      catchError(err => throwError(() => err))
    );
  }

  getCategories(): Observable<CategorySummary[]> {
    return this.http.get<CategorySummary[]>(`${this.baseUrl}/instruments/categories`).pipe(
      catchError(() =>
        of([
          { id: 'all', label: 'All', count: 0, supported: true },
          { id: 'stock', label: 'Stocks', count: 0, supported: true },
          { id: 'fund', label: 'Funds', count: 0, supported: true },
          { id: 'futures', label: 'Futures', count: 0, supported: true },
          { id: 'forex', label: 'Forex', count: 0, supported: true },
          { id: 'crypto', label: 'Crypto', count: 0, supported: true },
          { id: 'index', label: 'Indices', count: 0, supported: true },
          { id: 'bond', label: 'Bonds', count: 0, supported: true },
          { id: 'options', label: 'Options', count: 0, supported: true },
        ])
      )
    );
  }

  getInstrumentBySymbol(symbol: string): Observable<INormalizedInstrument | null> {
    return this.http.get<INormalizedInstrument>(`${this.baseUrl}/instruments/${encodeURIComponent(symbol)}`).pipe(
      catchError(() => of(null))
    );
  }

  addRecentSearch(symbol: string): void {
    const list = this.recentSearches().filter(s => s !== symbol);
    const updated = [symbol, ...list].slice(0, 10);
    this.recentSearches.set(updated);
    try {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to save recent searches', e);
    }
  }

  toggleFavorite(symbol: string): void {
    const favs = new Set(this.favoriteSymbols());
    if (favs.has(symbol)) {
      favs.delete(symbol);
    } else {
      favs.add(symbol);
    }
    const updated = Array.from(favs);
    this.favoriteSymbols.set(updated);
    try {
      localStorage.setItem(FAVORITE_SYMBOLS_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to save favorites', e);
    }
  }

  isFavorite(symbol: string): boolean {
    return this.favoriteSymbols().includes(symbol);
  }

  private loadPersistedState(): void {
    try {
      const rec = localStorage.getItem(RECENT_SEARCHES_KEY);
      if (rec) this.recentSearches.set(JSON.parse(rec));

      const fav = localStorage.getItem(FAVORITE_SYMBOLS_KEY);
      if (fav) this.favoriteSymbols.set(JSON.parse(fav));
    } catch (e) {
      console.warn('Failed to load persisted searches/favorites', e);
    }
  }
}
