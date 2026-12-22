import { Component, EventEmitter, Output, inject, signal, computed, AfterViewInit, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IndicatorRegistry } from '../engine/indicator-registry';
import {
  ICustomIndicatorDefinition,
  IIndicatorTemplate,
  IndicatorCategory,
  IndicatorType,
} from '../models/indicator-models';
import { IndicatorStateService } from '../services/indicator-state.service';
import { CustomIndicatorBuilderComponent } from './custom-indicator-builder.component';
import { SubscriptionStateService } from '../../../subscription/services/subscription-state.service';
import { AuthStateService } from '../../../../core/auth/auth-state.service';

type LibrarySection = 'all' | 'trend' | 'momentum' | 'volatility' | 'volume' | 'favorites' | 'recent' | 'my-scripts' | 'templates';

@Component({
  selector: 'app-indicator-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomIndicatorBuilderComponent],
  template: `
    <div class="modal-backdrop" (click)="close.emit()">
      <div class="modal-card" (click)="$event.stopPropagation()" role="dialog" aria-label="Indicators, Metrics and Strategies">
        @if (showBuilder()) {
          <app-custom-indicator-builder
            [editDefinition]="editingCustomDef()"
            (cancel)="closeBuilder()"
            (saved)="onBuilderSaved($event)">
          </app-custom-indicator-builder>
        } @else {
          <!-- Header -->
          <div class="modal-header">
            <div class="title-group">
              <span class="icon">fx</span>
              <h3>Indicators, Metrics & Strategies</h3>
            </div>
            <div class="header-actions">
              <button type="button" class="create-custom-btn" (click)="openNewBuilder()">+ Create Custom</button>
              <button type="button" class="close-btn" (click)="close.emit()" aria-label="Close">✕</button>
            </div>
          </div>

          <!-- Search Omnibar -->
          <div class="search-bar">
            <svg class="search-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              #searchInput
              type="text"
              [(ngModel)]="searchQuery"
              (ngModelChange)="querySignal.set($event)"
              placeholder="Search indicators, scripts, or templates (e.g. EMA, RSI, Supertrend, OBV)..."
              autofocus />
            @if (searchQuery) {
              <button type="button" class="clear-btn" (click)="searchQuery = ''; querySignal.set('')">Clear</button>
            }
          </div>

          <!-- Body: Left Sidebar + Main List -->
          <div class="modal-body">
            <nav class="sidebar" aria-label="Indicator categories">
              <div class="sidebar-group">PERSONAL</div>
              <button type="button" [class.active]="selectedSection() === 'my-scripts'" (click)="selectedSection.set('my-scripts')">
                My Scripts <span class="cnt">{{ indicatorState.customDefinitions().length }}</span>
              </button>
              <button type="button" [class.active]="selectedSection() === 'templates'" (click)="selectedSection.set('templates')">
                Templates <span class="cnt">{{ indicatorState.savedTemplates().length }}</span>
              </button>
              <button type="button" [class.active]="selectedSection() === 'favorites'" (click)="selectedSection.set('favorites')">
                Favorites <span class="cnt">{{ indicatorState.favoriteIndicatorTypes().length }}</span>
              </button>
              <button type="button" [class.active]="selectedSection() === 'recent'" (click)="selectedSection.set('recent')">
                Recently Used
              </button>

              <div class="sidebar-group">BUILT-IN</div>
              <button type="button" [class.active]="selectedSection() === 'all'" (click)="selectedSection.set('all')">
                All Technicals <span class="cnt">{{ allIndicators.length }}</span>
              </button>
              <button type="button" [class.active]="selectedSection() === 'trend'" (click)="selectedSection.set('trend')">Trend</button>
              <button type="button" [class.active]="selectedSection() === 'momentum'" (click)="selectedSection.set('momentum')">Momentum</button>
              <button type="button" [class.active]="selectedSection() === 'volatility'" (click)="selectedSection.set('volatility')">Volatility</button>
              <button type="button" [class.active]="selectedSection() === 'volume'" (click)="selectedSection.set('volume')">Volume</button>
            </nav>

            <div class="indicator-list">
              @if (selectedSection() === 'my-scripts') {
                @if (filteredCustom().length === 0) {
                  <div class="empty-state">
                    <p>No custom indicators saved yet.</p>
                    <button type="button" class="create-custom-btn" (click)="openNewBuilder()">+ Create Your First Formula Indicator</button>
                  </div>
                } @else {
                  @for (def of filteredCustom(); track def.id) {
                    <div class="indicator-row" (click)="addCustom(def)">
                      <div class="row-left">
                        <span class="badge custom">{{ def.shortName }}</span>
                        <div class="name-stack">
                          <span class="ind-name">{{ def.name }}</span>
                          <span class="ind-sub">{{ def.plots[0].formula }}</span>
                        </div>
                      </div>
                      <div class="row-right" (click)="$event.stopPropagation()">
                        <span class="type-pill">{{ def.isOverlay ? 'Overlay' : 'Sub-Pane' }}</span>
                        <button type="button" class="mini-action" (click)="openEditBuilder(def)">Edit</button>
                        <button type="button" class="mini-action" (click)="indicatorState.duplicateCustomIndicator(def.id)">Duplicate</button>
                        <button type="button" class="mini-action danger" (click)="indicatorState.deleteCustomIndicator(def.id)">Delete</button>
                        <button type="button" class="add-btn" (click)="addCustom(def)">+ Add</button>
                      </div>
                    </div>
                  }
                }
              } @else if (selectedSection() === 'templates') {
                @if (filteredTemplates().length === 0) {
                  <div class="empty-state">
                    <p>No saved templates yet. Open Settings on any chart indicator and click "Save Template".</p>
                  </div>
                } @else {
                  @for (tpl of filteredTemplates(); track tpl.id) {
                    <div class="indicator-row" (click)="applyTemplate(tpl)">
                      <div class="row-left">
                        <span class="badge">{{ tpl.type | uppercase }}</span>
                        <span class="ind-name">{{ tpl.name }}</span>
                      </div>
                      <div class="row-right" (click)="$event.stopPropagation()">
                        <button type="button" class="mini-action danger" (click)="indicatorState.deleteTemplate(tpl.id)">Delete</button>
                        <button type="button" class="add-btn" (click)="applyTemplate(tpl)">+ Apply</button>
                      </div>
                    </div>
                  }
                }
              } @else {
                @if (filteredIndicators().length === 0) {
                  <div class="empty-state">
                    <p>No indicators match "{{ querySignal() }}".</p>
                  </div>
                } @else {
                  @for (ind of filteredIndicators(); track ind.type) {
                    <div class="indicator-row" (click)="addIndicator(ind.type)">
                      <div class="row-left">
                        <button
                          type="button"
                          class="fav-btn"
                          [class.active]="indicatorState.isFavoriteIndicator(ind.type)"
                          (click)="toggleFavorite($event, ind.type)"
                          aria-label="Favorite indicator">
                          {{ indicatorState.isFavoriteIndicator(ind.type) ? '★' : '☆' }}
                        </button>
                        <span class="badge">{{ ind.shortName }}</span>
                        <span class="ind-name">{{ ind.name }}</span>
                      </div>
                      <div class="row-right">
                        @if (indicatorState.getTypeCountInPane(ind.type); as cnt) {
                          <span class="count-pill" [class.maxed]="cnt >= 10">{{ cnt }}/10</span>
                        }
                        <span class="cat-pill">{{ ind.category }}</span>
                        <span class="type-pill">{{ ind.isOverlay ? 'Overlay' : 'Sub-Pane' }}</span>
                        <button
                          type="button"
                          class="add-btn"
                          [disabled]="indicatorState.getTypeCountInPane(ind.type) >= 10"
                          (click)="addAnother($event, ind.type)"
                          [title]="indicatorState.getTypeCountInPane(ind.type) >= 10 ? 'Maximum 10 instances reached' : 'Add instance (stays open to add more)'">
                          {{ indicatorState.getTypeCountInPane(ind.type) >= 10 ? 'Max 10' : '+ Add' }}
                        </button>
                      </div>
                    </div>
                  }
                }
              }
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.60);
      z-index: 10005;
      display: flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(4px);
    }
    .modal-card {
      width: min(760px, 95vw);
      height: min(560px, 86vh);
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-glass-elevated);
      display: flex;
      flex-direction: column;
      color: var(--text-primary);
      overflow: hidden;
    }
    .modal-header {
      padding: 12px 18px;
      border-bottom: 1px solid var(--border-primary);
      display: flex;
      justify-content: space-between;
      align-items: center;
      .title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        .icon { font-weight: 700; color: var(--accent-primary); font-family: var(--font-mono); font-size: 14px; }
        h3 { font-size: 14px; font-weight: 600; margin: 0; }
      }
      .header-actions { display: flex; align-items: center; gap: 10px; }
      .close-btn { color: var(--text-muted); font-size: 14px; &:hover { color: var(--text-primary); } }
    }
    .create-custom-btn {
      padding: 5px 11px;
      border-radius: var(--radius-xs);
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      font-size: 11px;
      font-weight: 600;
    }
    .search-bar {
      padding: 9px 16px;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      gap: 8px;
      background: var(--bg-primary);
      .search-svg { width: 14px; height: 14px; color: var(--text-muted); flex-shrink: 0; }
      input {
        flex: 1;
        background: transparent;
        border: none;
        color: var(--text-primary);
        font-size: 13px;
        outline: none;
        &::placeholder { color: var(--text-muted); }
      }
      .clear-btn { font-size: 11px; color: var(--text-secondary); }
    }
    .modal-body {
      flex: 1;
      display: flex;
      min-height: 0;
    }
    .sidebar {
      width: 176px;
      flex-shrink: 0;
      border-right: 1px solid var(--border-primary);
      background: var(--bg-secondary);
      padding: 10px 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-y: auto;
      .sidebar-group {
        font-size: 10px;
        font-weight: 700;
        color: var(--text-muted);
        letter-spacing: 0.06em;
        padding: 8px 8px 4px;
      }
      button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 6px 10px;
        border-radius: var(--radius-xs);
        font-size: 12px;
        color: var(--text-secondary);
        text-align: left;
        &:hover { color: var(--text-primary); background: var(--glass-surface-pill-hover); }
        &.active {
          background: var(--accent-container);
          color: var(--accent-on-container);
          font-weight: 600;
        }
        .cnt { font-size: 10px; font-family: var(--font-mono); opacity: 0.8; }
      }
    }
    .indicator-list {
      flex: 1;
      overflow-y: auto;
      padding: 8px 10px;
      background: var(--bg-primary);
    }
    .empty-state {
      padding: 36px 20px;
      text-align: center;
      color: var(--text-secondary);
      font-size: 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .indicator-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 10px;
      border-radius: var(--radius-xs);
      cursor: pointer;
      gap: 8px;
      border-bottom: 1px solid var(--border-subtle);
      &:hover {
        background: var(--glass-surface-pill-hover);
        .add-btn { background: var(--accent-primary); color: var(--accent-on-primary); border-color: var(--accent-primary); }
      }
      .row-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
        .fav-btn {
          font-size: 13px;
          color: var(--text-muted);
          &.active, &:hover { color: var(--accent-gold); }
        }
        .badge {
          font-family: var(--font-mono);
          font-size: 10px;
          font-weight: 700;
          padding: 2px 6px;
          border-radius: 3px;
          background: var(--bg-secondary);
          border: 1px solid var(--border-primary);
          color: var(--accent-primary);
          flex-shrink: 0;
          &.custom { background: var(--accent-container); color: var(--accent-on-container); }
        }
        .name-stack { display: flex; flex-direction: column; min-width: 0; }
        .ind-name { font-size: 12px; font-weight: 500; color: var(--text-primary); }
        .ind-sub { font-size: 10px; font-family: var(--font-mono); color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      }
      .row-right {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
        .cat-pill, .type-pill {
          font-size: 10px;
          padding: 2px 6px;
          border-radius: 3px;
          background: var(--bg-secondary);
          color: var(--text-muted);
          text-transform: capitalize;
        }
        .count-pill {
          font-size: 10px;
          font-weight: 700;
          font-family: var(--font-mono);
          padding: 2px 6px;
          border-radius: 3px;
          background: var(--accent-container);
          color: var(--accent-on-container);
          &.maxed {
            background: var(--color-bear-surface);
            color: var(--color-bear);
          }
        }
        .mini-action {
          font-size: 11px;
          padding: 3px 6px;
          border-radius: 3px;
          border: 1px solid var(--border-primary);
          color: var(--text-secondary);
          &:hover { color: var(--text-primary); }
          &.danger:hover { color: var(--color-bear); border-color: var(--color-bear); }
        }
        .add-btn {
          background: var(--bg-secondary);
          color: var(--text-primary);
          border: 1px solid var(--border-primary);
          border-radius: 3px;
          font-size: 11px;
          font-weight: 600;
          padding: 3px 8px;
          transition: all 0.12s ease;
        }
      }
    }
  `]
})
export class IndicatorModalComponent implements AfterViewInit {
  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;
  readonly indicatorState = inject(IndicatorStateService);
  private readonly subService = inject(SubscriptionStateService);
  private readonly authState = inject(AuthStateService);
  @Output() close = new EventEmitter<void>();

  ngAfterViewInit(): void {
    const focusInput = () => this.searchInput?.nativeElement?.focus();
    requestAnimationFrame(focusInput);
    setTimeout(focusInput, 30);
  }

  searchQuery = '';
  readonly querySignal = signal<string>('');
  readonly selectedSection = signal<LibrarySection>('all');
  readonly showBuilder = signal<boolean>(false);
  readonly editingCustomDef = signal<ICustomIndicatorDefinition | null>(null);

  readonly allIndicators = IndicatorRegistry.getAll();

  readonly filteredIndicators = computed(() => {
    const q = this.querySignal().toLowerCase().trim();
    const sec = this.selectedSection();
    const favs = new Set(this.indicatorState.favoriteIndicatorTypes());
    const recents = this.indicatorState.recentIndicatorTypes();

    let list = this.allIndicators;
    if (sec === 'favorites') {
      list = list.filter(i => favs.has(i.type));
    } else if (sec === 'recent') {
      list = recents
        .map(t => this.allIndicators.find(i => i.type === t))
        .filter((i): i is NonNullable<typeof i> => Boolean(i));
    } else if (sec !== 'all' && sec !== 'my-scripts' && sec !== 'templates') {
      list = list.filter(i => i.category === (sec as IndicatorCategory));
    }

    if (q) {
      list = list.filter(i =>
        i.name.toLowerCase().includes(q) ||
        i.shortName.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
      );
    }
    return list;
  });

  readonly filteredCustom = computed(() => {
    const q = this.querySignal().toLowerCase().trim();
    const list = this.indicatorState.customDefinitions();
    if (!q) return list;
    return list.filter(d => d.name.toLowerCase().includes(q) || d.shortName.toLowerCase().includes(q));
  });

  readonly filteredTemplates = computed(() => {
    const q = this.querySignal().toLowerCase().trim();
    const list = this.indicatorState.savedTemplates();
    if (!q) return list;
    return list.filter(t => t.name.toLowerCase().includes(q) || t.type.toLowerCase().includes(q));
  });

  private canAddIndicatorOrPrompt(): boolean {
    if (!this.authState.isAuthenticated()) {
      this.close.emit();
      this.authState.openAuthModal('login', 'Sign in required to add indicators.');
      return false;
    }
    const count = this.indicatorState.activeIndicators().length;
    if (!this.subService.canAccess('maxActiveIndicatorsPerChart', count)) {
      const limit = this.subService.currentLimits().maxActiveIndicatorsPerChart;
      this.close.emit();
      this.subService.openUpgradeModal(
        `Your current plan allows up to ${limit} indicators per chart. Upgrade to add more.`
      );
      return false;
    }
    return true;
  }

  addIndicator(type: IndicatorType): void {
    if (!this.canAddIndicatorOrPrompt()) return;
    this.indicatorState.addIndicator(type);
    this.close.emit();
  }

  addAnother(event: Event, type: IndicatorType): void {
    event.stopPropagation();
    if (!this.canAddIndicatorOrPrompt()) return;
    this.indicatorState.addIndicator(type);
  }

  addCustom(def: ICustomIndicatorDefinition): void {
    this.indicatorState.addCustomIndicatorToChart(def);
    this.close.emit();
  }

  applyTemplate(tpl: IIndicatorTemplate): void {
    this.indicatorState.applyTemplate(tpl);
    this.close.emit();
  }

  toggleFavorite(event: Event, type: IndicatorType): void {
    event.stopPropagation();
    this.indicatorState.toggleFavoriteIndicator(type);
  }

  openNewBuilder(): void {
    this.editingCustomDef.set(null);
    this.showBuilder.set(true);
  }

  openEditBuilder(def: ICustomIndicatorDefinition): void {
    this.editingCustomDef.set(def);
    this.showBuilder.set(true);
  }

  closeBuilder(): void {
    this.showBuilder.set(false);
    this.editingCustomDef.set(null);
  }

  onBuilderSaved(evt: { definition: ICustomIndicatorDefinition; addedToChart: boolean }): void {
    this.showBuilder.set(false);
    this.editingCustomDef.set(null);
    this.selectedSection.set('my-scripts');
    if (evt.addedToChart) {
      this.indicatorState.addCustomIndicatorToChart(evt.definition);
      this.close.emit();
    }
  }
}
