import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

export interface TradingNote {
  id?: string;
  title: string;
  content: string;
  category: string;
  symbol: string;
  timeframe: string;
  price?: number | null;
  tags: string[];
  favorite: boolean;
  archived: boolean;
  tradeId?: string | null;
  strategyId?: string | null;
  createdAt?: number;
  updatedAt?: number;
}

const NOTE_CATEGORIES = [
  'Market Analysis',
  'Trade Setup',
  'Entry Plan',
  'Exit Analysis',
  'Risk Management',
  'Strategy Research',
  'Daily Review',
  'Trading Psychology'
];

@Component({
  selector: 'app-trading-notes',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="tn-shell" role="region" aria-label="Trading Notes Journal">
      <!-- Top Analytics & Actions Bar -->
      <header class="tn-header">
        <div class="tn-title-group">
          <h2 class="tn-title">Trading Notes &amp; Journal</h2>
          <span class="tn-stat">Total: {{ notes().length }}</span>
          <span class="tn-stat">Favorites: {{ favoriteCount() }}</span>
          <span class="tn-stat">Top Symbol: {{ topSymbol() }}</span>
        </div>
        <div class="tn-actions">
          <button type="button" class="tn-btn tn-btn-primary" (click)="createNewNote()">+ New Note</button>
          <button type="button" class="tn-btn tn-btn-ghost" (click)="showArchived.set(!showArchived()); loadNotes()">
            {{ showArchived() ? 'Show Active' : 'Show Archived' }}
          </button>
        </div>
      </header>

      <div class="tn-workspace">
        <!-- Sidebar: Search, Filters & Notes List -->
        <aside class="tn-sidebar" aria-label="Notes List">
          <div class="tn-filters">
            <input
              [(ngModel)]="searchQuery"
              (ngModelChange)="loadNotes()"
              placeholder="Search notes or tags..."
              aria-label="Search notes" />
            <select [(ngModel)]="filterCategory" (ngModelChange)="loadNotes()" aria-label="Filter by category">
              <option value="">All Categories</option>
              @for (cat of categories; track cat) {
                <option [value]="cat">{{ cat }}</option>
              }
            </select>
          </div>

          @if (loading()) {
            <div class="tn-empty">Loading notes...</div>
          } @else if (notes().length === 0) {
            <div class="tn-empty">No notes found. Create one to start your trading journal.</div>
          } @else {
            <div class="tn-list">
              @for (n of notes(); track n.id) {
                <button
                  type="button"
                  class="tn-list-item"
                  [class.active]="selectedNote()?.id === n.id"
                  (click)="selectNote(n)">
                  <div class="tn-item-top">
                    <span class="tn-item-title">{{ n.title }}</span>
                    @if (n.favorite) {
                      <span class="tn-star" aria-label="Favorite">★</span>
                    }
                  </div>
                  <div class="tn-item-meta">
                    <span>{{ n.symbol || 'General' }} · {{ n.timeframe }}</span>
                    <span>{{ n.category }}</span>
                  </div>
                </button>
              }
            </div>
          }
        </aside>

        <!-- Main Editor -->
        <main class="tn-editor" aria-label="Note Editor">
          @if (draft(); as d) {
            <div class="tn-editor-bar">
              <input
                class="tn-title-input"
                [(ngModel)]="d.title"
                (ngModelChange)="scheduleAutosave()"
                placeholder="Note title..."
                aria-label="Note title" />
              <div class="tn-editor-controls">
                <span class="tn-save-status" [class.tn-err]="saveStatus() === 'Save failed'">{{ saveStatus() }}</span>
                <button type="button" class="tn-btn tn-btn-ghost" (click)="captureChartContext()">Sync Chart</button>
                <button type="button" class="tn-btn tn-btn-ghost" (click)="toggleFavorite()">
                  {{ d.favorite ? '★ Favorited' : '☆ Favorite' }}
                </button>
                <button type="button" class="tn-btn tn-btn-ghost" (click)="toggleArchive()">
                  {{ d.archived ? 'Restore' : 'Archive' }}
                </button>
                <button type="button" class="tn-btn tn-btn-primary" (click)="saveNow()">Save</button>
              </div>
            </div>

            <div class="tn-meta-grid">
              <label class="tn-field">
                <span>Category</span>
                <select [(ngModel)]="d.category" (ngModelChange)="scheduleAutosave()" aria-label="Category">
                  @for (cat of categories; track cat) {
                    <option [value]="cat">{{ cat }}</option>
                  }
                </select>
              </label>
              <label class="tn-field">
                <span>Symbol</span>
                <input [(ngModel)]="d.symbol" (ngModelChange)="scheduleAutosave()" placeholder="e.g. XAUUSD" aria-label="Symbol" />
              </label>
              <label class="tn-field">
                <span>Timeframe</span>
                <input [(ngModel)]="d.timeframe" (ngModelChange)="scheduleAutosave()" placeholder="15m" aria-label="Timeframe" />
              </label>
              <label class="tn-field">
                <span>Tags (comma separated)</span>
                <input
                  [ngModel]="d.tags.join(', ')"
                  (ngModelChange)="updateTags($event)"
                  placeholder="breakout, london-session"
                  aria-label="Tags" />
              </label>
            </div>

            <textarea
              class="tn-textarea"
              [(ngModel)]="d.content"
              (ngModelChange)="scheduleAutosave()"
              rows="8"
              placeholder="Document market structure, entry plan, risk rules, or post-trade review..."
              aria-label="Note content"></textarea>
          } @else {
            <div class="tn-empty">Select a note from the sidebar or click "+ New Note" to begin.</div>
          }
        </main>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; color: var(--text-primary, #e2e8f0); font-size: 12px; }
    .tn-shell { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; }
    .tn-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 1px solid var(--border-primary, rgba(255,255,255,0.08)); padding-bottom: 8px; }
    .tn-title-group { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .tn-title { margin: 0; font-size: 14px; font-weight: 600; }
    .tn-stat { font-size: 11px; color: var(--text-muted, #94a3b8); background: rgba(255,255,255,0.05); padding: 2px 7px; border-radius: 3px; }
    .tn-actions { display: flex; gap: 6px; }
    .tn-btn { padding: 4px 10px; border-radius: 4px; font-size: 11px; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
    .tn-btn-primary { background: var(--accent-brand, #d1a450); color: #0c0e14; }
    .tn-btn-ghost { background: transparent; border-color: var(--border-primary, rgba(255,255,255,0.14)); color: var(--text-secondary, #cbd5e1); }
    .tn-workspace { display: grid; grid-template-columns: 260px 1fr; gap: 10px; min-height: 240px; }
    @media (max-width: 768px) { .tn-workspace { grid-template-columns: 1fr; } }
    .tn-sidebar { display: flex; flex-direction: column; gap: 6px; border-right: 1px solid var(--border-primary, rgba(255,255,255,0.08)); padding-right: 8px; }
    .tn-filters { display: flex; flex-direction: column; gap: 5px; }
    .tn-filters input, .tn-filters select, .tn-field input, .tn-field select, .tn-title-input, .tn-textarea {
      background: rgba(0,0,0,0.25); border: 1px solid var(--border-primary, rgba(255,255,255,0.14)); border-radius: 4px; padding: 5px 7px; font-size: 12px; color: var(--text-primary, #f8fafc);
    }
    .tn-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow-y: auto; }
    .tn-list-item { text-align: left; background: rgba(255,255,255,0.03); border: 1px solid transparent; border-radius: 4px; padding: 6px 8px; cursor: pointer; color: inherit; }
    .tn-list-item.active { border-color: var(--accent-brand, #d1a450); background: rgba(209, 164, 80, 0.12); }
    .tn-item-top { display: flex; justify-content: space-between; font-weight: 600; font-size: 12px; }
    .tn-item-meta { display: flex; justify-content: space-between; font-size: 10px; color: var(--text-muted, #94a3b8); margin-top: 2px; }
    .tn-star { color: #f59e0b; }
    .tn-editor { display: flex; flex-direction: column; gap: 8px; }
    .tn-editor-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; }
    .tn-title-input { flex: 1; min-width: 180px; font-weight: 600; }
    .tn-editor-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .tn-save-status { font-size: 11px; color: var(--text-muted, #94a3b8); }
    .tn-err { color: #ef4444; }
    .tn-meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px; }
    .tn-field { display: flex; flex-direction: column; gap: 2px; font-size: 10px; color: var(--text-muted, #94a3b8); }
    .tn-textarea { width: 100%; resize: vertical; font-family: inherit; line-height: 1.5; }
    .tn-empty { padding: 14px; text-align: center; color: var(--text-muted, #94a3b8); font-size: 12px; }
  `]
})
export class TradingNotesComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  activeSymbol = input<string | null>(null);
  activeTimeframe = input<string | null>(null);

  readonly categories = NOTE_CATEGORIES;
  notes = signal<TradingNote[]>([]);
  selectedNote = signal<TradingNote | null>(null);
  draft = signal<TradingNote | null>(null);
  loading = signal<boolean>(true);
  showArchived = signal<boolean>(false);
  saveStatus = signal<string>('Saved');

  searchQuery = '';
  filterCategory = '';
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;

  favoriteCount = computed(() => this.notes().filter(n => n.favorite).length);
  topSymbol = computed(() => {
    const counts = new Map<string, number>();
    for (const n of this.notes()) {
      if (!n.symbol) continue;
      counts.set(n.symbol, (counts.get(n.symbol) ?? 0) + 1);
    }
    let best = '—';
    let max = 0;
    for (const [sym, c] of counts.entries()) {
      if (c > max) { max = c; best = sym; }
    }
    return best;
  });

  ngOnInit(): void {
    this.loadNotes();
  }

  ngOnDestroy(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
  }

  loadNotes(): void {
    this.loading.set(true);
    const params = new URLSearchParams();
    params.set('archived', String(this.showArchived()));
    if (this.searchQuery.trim()) params.set('search', this.searchQuery.trim());
    if (this.filterCategory) params.set('category', this.filterCategory);

    this.http.get<any>(`/api/v1/notes?${params.toString()}`).subscribe({
      next: res => {
        const list: TradingNote[] = Array.isArray(res?.notes) ? res.notes : [];
        this.notes.set(list);
        if (!this.draft() && list.length > 0) {
          this.selectNote(list[0]);
        }
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  createNewNote(): void {
    const note: TradingNote = {
      title: 'New Trade Note',
      content: '',
      category: 'Trade Setup',
      symbol: (this.activeSymbol() ?? 'XAUUSD').replace(/^[^:]+:/, ''),
      timeframe: this.activeTimeframe() ?? '15m',
      tags: [],
      favorite: false,
      archived: false
    };
    this.selectedNote.set(null);
    this.draft.set(note);
    this.saveStatus.set('Unsaved changes');
    this.saveNow();
  }

  selectNote(note: TradingNote): void {
    this.selectedNote.set(note);
    this.draft.set({ ...note, tags: [...(note.tags ?? [])] });
    this.saveStatus.set('Saved');
  }

  captureChartContext(): void {
    const d = this.draft();
    if (!d) return;
    d.symbol = (this.activeSymbol() ?? d.symbol ?? 'XAUUSD').replace(/^[^:]+:/, '');
    d.timeframe = this.activeTimeframe() ?? d.timeframe ?? '15m';
    this.scheduleAutosave();
  }

  updateTags(raw: string): void {
    const d = this.draft();
    if (!d) return;
    d.tags = raw.split(',').map(t => t.trim()).filter(Boolean);
    this.scheduleAutosave();
  }

  toggleFavorite(): void {
    const d = this.draft();
    if (!d) return;
    d.favorite = !d.favorite;
    this.saveNow();
  }

  toggleArchive(): void {
    const d = this.draft();
    if (!d) return;
    d.archived = !d.archived;
    this.saveNow();
  }

  scheduleAutosave(): void {
    this.saveStatus.set('Unsaved changes');
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => this.saveNow(), 900);
  }

  saveNow(): void {
    const d = this.draft();
    if (!d) return;
    this.saveStatus.set('Saving...');
    const req$ = d.id
      ? this.http.put<any>(`/api/v1/notes/${d.id}`, d)
      : this.http.post<any>('/api/v1/notes', d);

    req$.subscribe({
      next: res => {
        if (res?.note) {
          this.draft.set({ ...res.note, tags: [...(res.note.tags ?? [])] });
          this.selectedNote.set(res.note);
        }
        this.saveStatus.set('Saved');
        this.loadNotes();
      },
      error: () => {
        this.saveStatus.set('Save failed');
      }
    });
  }
}
