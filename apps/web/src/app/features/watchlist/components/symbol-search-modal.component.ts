import { Component, inject, signal, OnInit, AfterViewInit, OnDestroy, ElementRef, ViewChild, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InstrumentSearchService } from '../services/instrument-search.service';
import { WatchlistStateService } from '../services/watchlist-state.service';
import { CategorySummary, INormalizedInstrument } from '../models/watchlist.models';
import { Subject, Subscription, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';

@Component({
  selector: 'app-symbol-search-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="modal-backdrop" (click)="closeModal()">
      <div class="search-panel" (click)="$event.stopPropagation()" role="dialog" aria-label="Symbol Search">
        <!-- Search Input Bar -->
        <div class="search-input-wrap">
          <svg class="search-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            #searchInput
            type="text"
            [(ngModel)]="searchQuery"
            (ngModelChange)="onQueryChange($event)"
            (keydown)="onKeyDown($event)"
            placeholder="Search symbol, company, index, futures, forex, crypto..."
            aria-label="Search instruments"
            autofocus>
          @if (searchQuery) {
            <button type="button" class="clear-btn" (click)="clearSearch()" title="Clear search">Clear</button>
          }
          <select
            class="exchange-select"
            [ngModel]="selectedExchange()"
            (ngModelChange)="selectExchange($event)"
            aria-label="Filter by exchange">
            <option value="ALL">All Exchanges</option>
            <option value="NSE">NSE</option>
            <option value="BSE">BSE</option>
            <option value="NASDAQ">NASDAQ</option>
            <option value="NYSE">NYSE</option>
            <option value="BINANCE">BINANCE</option>
            <option value="FX">FX</option>
            <option value="MCX">MCX</option>
          </select>
          <button type="button" class="esc-badge" (click)="closeModal()">ESC</button>
        </div>

        <!-- Category Navigation Pills -->
        <div class="category-tabs" role="tablist" aria-label="Instrument categories">
          @for (cat of categories(); track cat.id) {
            @if (cat.supported) {
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="selectedCategory() === cat.id"
                class="tab-btn"
                [class.active]="selectedCategory() === cat.id"
                (click)="selectCategory(cat.id)">
                {{ cat.label }}
              </button>
            }
          }
        </div>

        <!-- Search Results List -->
        <div class="results-list" #resultsContainer>
          @if (isLoading()) {
            <div class="status-msg">Searching instruments universe...</div>
          } @else if (errorMessage()) {
            <div class="status-msg error">
              <span>{{ errorMessage() }}</span>
              <button type="button" class="retry-btn" (click)="retrySearch()">Retry</button>
            </div>
          } @else if (instruments().length === 0) {
            <div class="status-msg">No instruments found matching "{{ searchQuery }}"</div>
          } @else {
            @for (inst of instruments(); track inst.id; let idx = $index) {
              <div
                class="result-item"
                [class.selected]="selectedIndex() === idx"
                (mouseenter)="selectedIndex.set(idx)"
                (click)="selectInstrument(inst)">
                <div class="left-meta">
                  <span class="monogram" [attr.data-type]="inst.assetType">
                    {{ inst.ticker.slice(0, 2) }}
                  </span>
                  <div class="title-stack">
                    <div class="ticker-row">
                      <span class="ticker">{{ inst.ticker }}</span>
                      @if (inst.expiry) {
                        <span class="meta-chip">{{ inst.expiry }}</span>
                      }
                      @if (inst.strike && inst.optionType) {
                        <span class="meta-chip">{{ inst.strike }} {{ inst.optionType }}</span>
                      }
                    </div>
                    <div class="name-row">
                      <span class="company-name">{{ inst.name }}</span>
                      <span class="type-pill" [attr.data-type]="inst.assetType">{{ inst.assetType | uppercase }}</span>
                    </div>
                  </div>
                </div>

                <div class="right-meta">
                  <button
                    type="button"
                    class="add-wl-btn"
                    (click)="addToWatchlist($event, inst.symbol)"
                    title="Add to active watchlist">
                    + Watchlist
                  </button>
                  <button
                    type="button"
                    class="star-btn"
                    [class.active]="searchService.isFavorite(inst.symbol)"
                    (click)="toggleFavorite($event, inst.symbol)"
                    aria-label="Toggle favorite">
                    <svg viewBox="0 0 24 24" [attr.fill]="searchService.isFavorite(inst.symbol) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                  </button>
                  <div class="exchange-col">
                    <span class="exchange-name">{{ inst.exchange }}</span>
                    <span class="market-sub">{{ inst.currency }}</span>
                  </div>
                </div>
              </div>
            }

            @if (hasMore()) {
              <button type="button" class="load-more-btn" (click)="loadMore()">
                Load more instruments ({{ instruments().length }} of {{ totalCount() }})
              </button>
            }
          }
        </div>

        <!-- Footer / Keyboard Hint & Recents -->
        <div class="modal-footer">
          <div class="hints">
            <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
            <span><kbd>Enter</kbd> Select</span>
            <span><kbd>Esc</kbd> Close</span>
          </div>
          @if (searchService.recentSearches().length > 0) {
            <div class="recent-pills">
              <span class="recent-lbl">Recent:</span>
              @for (sym of searchService.recentSearches().slice(0, 4); track sym) {
                <button type="button" class="recent-chip" (click)="selectRecent(sym)">{{ sym }}</button>
              }
            </div>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.58);
      backdrop-filter: blur(5px);
      z-index: 1100;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-top: 64px;
    }
    .search-panel {
      width: min(720px, 94vw);
      max-height: 580px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-glass-elevated);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: var(--text-primary);
    }
    .search-input-wrap {
      display: flex;
      align-items: center;
      padding: 12px 16px;
      gap: 10px;
      border-bottom: 1px solid var(--border-primary);
      background: var(--bg-primary);
      .search-svg { width: 16px; height: 16px; color: var(--text-muted); flex-shrink: 0; }
      input {
        flex: 1;
        min-width: 0;
        background: transparent;
        border: none;
        color: var(--text-primary);
        font-size: 14px;
        outline: none;
        &::placeholder { color: var(--text-muted); }
      }
      .clear-btn {
        color: var(--text-secondary);
        font-size: 12px;
        font-weight: 500;
        padding: 2px 6px;
        border-radius: var(--radius-xs);
        &:hover { color: var(--text-primary); background: var(--bg-tertiary); }
      }
      .exchange-select {
        background: var(--bg-secondary);
        color: var(--text-primary);
        border: 1px solid var(--border-primary);
        border-radius: var(--radius-xs);
        padding: 3px 6px;
        font-size: 11px;
        font-family: var(--font-mono);
        outline: none;
      }
      .esc-badge {
        font-size: 10px;
        font-family: var(--font-mono);
        background: var(--bg-tertiary);
        border: 1px solid var(--border-primary);
        border-radius: 4px;
        color: var(--text-secondary);
        padding: 2px 6px;
      }
    }
    .category-tabs {
      display: flex;
      flex-wrap: wrap;
      padding: 8px 14px;
      gap: 6px;
      background: var(--bg-secondary);
      border-bottom: 1px solid var(--border-subtle);
      .tab-btn {
        padding: 4px 11px;
        font-size: 12px;
        font-weight: 500;
        border-radius: var(--radius-pill);
        color: var(--text-secondary);
        border: 1px solid transparent;
        background: var(--glass-surface-pill);
        transition: all 0.12s ease;
        &:hover { color: var(--text-primary); background: var(--glass-surface-pill-hover); }
        &.active {
          background: var(--accent-primary);
          color: var(--accent-on-primary);
          font-weight: 600;
        }
      }
    }
    .results-list {
      flex: 1;
      overflow-y: auto;
      background: var(--bg-primary);
    }
    .status-msg {
      padding: 36px 20px;
      text-align: center;
      color: var(--text-secondary);
      font-size: 13px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      &.error { color: var(--color-bear); }
    }
    .retry-btn {
      padding: 5px 12px;
      border-radius: var(--radius-xs);
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      font-size: 12px;
      font-weight: 600;
    }
    .result-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 16px;
      gap: 12px;
      cursor: pointer;
      border-bottom: 1px solid var(--border-subtle);
      border-left: 2px solid transparent;
      transition: background 0.1s ease;
      &:hover, &.selected {
        background: var(--glass-surface-pill-hover);
        border-left-color: var(--accent-primary);
      }
    }
    .left-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .monogram {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--accent-container);
      color: var(--accent-on-container);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      border: 1px solid var(--border-primary);
      &[data-type="crypto"] { background: rgba(209, 164, 80, 0.22); }
      &[data-type="index"] { background: rgba(52, 168, 120, 0.18); color: var(--color-bull); }
    }
    .title-stack {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .ticker-row {
      display: flex;
      align-items: center;
      gap: 6px;
      .ticker {
        font-weight: 700;
        font-size: 13px;
        color: var(--text-primary);
        font-family: var(--font-mono);
      }
      .meta-chip {
        font-size: 10px;
        font-family: var(--font-mono);
        padding: 1px 5px;
        border-radius: 3px;
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
    }
    .name-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      .company-name {
        font-size: 12px;
        color: var(--text-secondary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .type-pill {
        font-size: 9px;
        font-weight: 700;
        padding: 1px 5px;
        border-radius: 3px;
        background: var(--bg-secondary);
        border: 1px solid var(--border-subtle);
        color: var(--text-muted);
        flex-shrink: 0;
        &[data-type="stock"] { color: var(--accent-primary); }
        &[data-type="index"] { color: var(--color-bull); }
        &[data-type="bear"] { color: var(--color-bear); }
      }
    }
    .right-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    .add-wl-btn {
      font-size: 11px;
      padding: 3px 8px;
      border-radius: var(--radius-xs);
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      color: var(--text-secondary);
      &:hover {
        border-color: var(--accent-primary);
        color: var(--accent-primary);
      }
    }
    .star-btn {
      width: 22px;
      height: 22px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--text-muted);
      svg { width: 14px; height: 14px; }
      &.active, &:hover { color: var(--accent-gold); }
    }
    .exchange-col {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      min-width: 58px;
      .exchange-name { font-size: 11px; font-weight: 600; color: var(--text-primary); font-family: var(--font-mono); }
      .market-sub { font-size: 10px; color: var(--text-muted); font-family: var(--font-mono); }
    }
    .load-more-btn {
      width: 100%;
      padding: 10px;
      font-size: 12px;
      font-weight: 600;
      color: var(--accent-primary);
      background: var(--bg-secondary);
      border-top: 1px solid var(--border-subtle);
      &:hover { background: var(--bg-tertiary); }
    }
    .modal-footer {
      padding: 8px 16px;
      border-top: 1px solid var(--border-primary);
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: var(--bg-secondary);
      font-size: 11px;
      color: var(--text-muted);
      gap: 12px;
      .hints {
        display: flex;
        gap: 12px;
        kbd {
          background: var(--bg-tertiary);
          border: 1px solid var(--border-primary);
          border-radius: 3px;
          padding: 1px 4px;
          font-family: var(--font-mono);
          font-size: 10px;
          color: var(--text-primary);
        }
      }
      .recent-pills {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
        .recent-lbl { font-size: 10px; }
        .recent-chip {
          background: var(--bg-tertiary);
          border: 1px solid var(--border-primary);
          color: var(--text-secondary);
          border-radius: 3px;
          font-size: 10px;
          padding: 2px 6px;
          &:hover { color: var(--text-primary); border-color: var(--accent-primary); }
        }
      }
    }
  `]
})
export class SymbolSearchModalComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;
  @ViewChild('resultsContainer') resultsContainer!: ElementRef<HTMLDivElement>;

  readonly searchService = inject(InstrumentSearchService);
  readonly watchlistState = inject(WatchlistStateService);
  readonly initialQuery = input<string>('');
  readonly close = output<void>();

  searchQuery = '';
  readonly selectedCategory = signal<string>('all');
  readonly selectedExchange = signal<string>('ALL');
  readonly selectedIndex = signal<number>(0);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly instruments = signal<INormalizedInstrument[]>([]);
  readonly totalCount = signal<number>(0);
  readonly hasMore = signal<boolean>(false);

  readonly categories = signal<CategorySummary[]>([
    { id: 'all', label: 'All', count: 0, supported: true },
    { id: 'stock', label: 'Stocks', count: 0, supported: true },
    { id: 'fund', label: 'Funds', count: 0, supported: true },
    { id: 'futures', label: 'Futures', count: 0, supported: true },
    { id: 'forex', label: 'Forex', count: 0, supported: true },
    { id: 'crypto', label: 'Crypto', count: 0, supported: true },
    { id: 'index', label: 'Indices', count: 0, supported: true },
    { id: 'bond', label: 'Bonds', count: 0, supported: true },
    { id: 'options', label: 'Options', count: 0, supported: true },
  ]);

  private readonly pageSize = 25;
  private currentOffset = 0;
  private readonly querySubject = new Subject<{ q: string; cat: string; ex: string }>();
  private searchSub?: Subscription;
  private catSub?: Subscription;

  ngOnInit(): void {
    this.catSub = this.searchService.getCategories().subscribe(cats => {
      if (cats.length > 0) this.categories.set(cats);
    });

    this.searchSub = this.querySubject.pipe(
      debounceTime(140),
      distinctUntilChanged((a, b) => a.q === b.q && a.cat === b.cat && a.ex === b.ex),
      switchMap(({ q, cat, ex }) => {
        this.isLoading.set(true);
        this.errorMessage.set(null);
        this.currentOffset = 0;
        const assetType = cat === 'all' ? undefined : cat;
        const exchange = ex === 'ALL' ? undefined : ex;
        return this.searchService.searchInstrumentsPage(q, exchange, assetType, this.pageSize, 0).pipe(
          catchError(() => {
            this.errorMessage.set('Failed to fetch instruments. Check server connection.');
            return of({ items: [], total: 0, limit: this.pageSize, offset: 0, hasMore: false });
          })
        );
      })
    ).subscribe(res => {
      this.instruments.set(res.items);
      this.totalCount.set(res.total);
      this.hasMore.set(res.hasMore);
      this.selectedIndex.set(0);
      this.isLoading.set(false);
    });

    const seed = (this.initialQuery() || '').trim();
    this.searchQuery = seed;
    this.querySubject.next({ q: seed, cat: 'all', ex: 'ALL' });
  }

  ngAfterViewInit(): void {
    const focusInput = () => {
      const el = this.searchInput?.nativeElement;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    };
    requestAnimationFrame(focusInput);
    setTimeout(focusInput, 30);
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
    this.catSub?.unsubscribe();
  }

  onQueryChange(q: string): void {
    this.querySubject.next({ q, cat: this.selectedCategory(), ex: this.selectedExchange() });
  }

  selectCategory(catId: string): void {
    this.selectedCategory.set(catId);
    this.querySubject.next({ q: this.searchQuery, cat: catId, ex: this.selectedExchange() });
  }

  selectExchange(exchange: string): void {
    this.selectedExchange.set(exchange);
    this.querySubject.next({ q: this.searchQuery, cat: this.selectedCategory(), ex: exchange });
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.onQueryChange('');
  }

  retrySearch(): void {
    this.querySubject.next({ q: this.searchQuery, cat: this.selectedCategory(), ex: this.selectedExchange() });
  }

  loadMore(): void {
    const nextOffset = this.instruments().length;
    const cat = this.selectedCategory() === 'all' ? undefined : this.selectedCategory();
    const ex = this.selectedExchange() === 'ALL' ? undefined : this.selectedExchange();
    this.searchService.searchInstrumentsPage(this.searchQuery, ex, cat, this.pageSize, nextOffset).subscribe({
      next: (res) => {
        const existingIds = new Set(this.instruments().map(i => i.id));
        const appended = res.items.filter(i => !existingIds.has(i.id));
        this.instruments.update(curr => [...curr, ...appended]);
        this.totalCount.set(res.total);
        this.hasMore.set(res.hasMore);
      }
    });
  }

  selectInstrument(inst: INormalizedInstrument): void {
    this.searchService.addRecentSearch(inst.symbol);
    this.watchlistState.selectSymbol(inst.symbol);
    this.closeModal();
  }

  selectRecent(symbol: string): void {
    this.watchlistState.selectSymbol(symbol);
    this.closeModal();
  }

  addToWatchlist(event: MouseEvent, symbol: string): void {
    event.stopPropagation();
    this.watchlistState.addSymbol(symbol);
  }

  toggleFavorite(event: MouseEvent, symbol: string): void {
    event.stopPropagation();
    this.searchService.toggleFavorite(symbol);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closeModal();
      return;
    }

    const list = this.instruments();
    if (list.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selectedIndex.set((this.selectedIndex() + 1) % list.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.selectedIndex.set((this.selectedIndex() - 1 + list.length) % list.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const selected = list[this.selectedIndex()];
      if (selected) this.selectInstrument(selected);
    }
  }

  closeModal(): void {
    this.close.emit();
  }
}
