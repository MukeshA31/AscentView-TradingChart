import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdvancedMarketToolsService, IEconomicCalendarEvent } from '../services/advanced-market-tools.service';

@Component({
  selector: 'app-economic-calendar-dock',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="calendar-dock-container">
      <div class="cal-filter">
        <label class="filter-lbl">Country:</label>
        <select 
          class="country-select" 
          [ngModel]="selectedCountry()" 
          (ngModelChange)="onCountryChange($event)">
          <option value="ALL">All Countries</option>
          <option value="IN">India (IN)</option>
          <option value="US">United States (US)</option>
        </select>
      </div>

      @if (loading()) {
        <div class="loader">Loading Economic Events...</div>
      } @else {
        <div class="events-list">
          @for (evt of events(); track evt.id) {
            <div class="event-card">
              <div class="card-header">
                <span class="flag-badge">{{ evt.country }}</span>
                <span class="date-time">{{ evt.date }} · {{ evt.time }}</span>
                <span class="impact-badge" [class]="evt.importance">{{ evt.importance | uppercase }}</span>
              </div>
              <div class="event-title">{{ evt.event }}</div>
              <div class="event-values">
                <div class="val-box">
                  <span class="lbl">Actual:</span>
                  <span class="val strong">{{ evt.actual || '—' }}</span>
                </div>
                <div class="val-box">
                  <span class="lbl">Forecast:</span>
                  <span class="val">{{ evt.forecast || '—' }}</span>
                </div>
                <div class="val-box">
                  <span class="lbl">Previous:</span>
                  <span class="val">{{ evt.previous }}</span>
                </div>
              </div>
              <div class="event-source">Source: {{ evt.source }}</div>
            </div>
          }
          @if (events().length === 0) {
            <div class="empty">No events found for the selected country filter.</div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    :host {
      display: block;
      height: 100%;
      overflow-y: auto;
    }
    .calendar-dock-container {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 10px;
      background: var(--bg-secondary);
      font-size: 11px;
    }
    .cal-filter {
      display: flex;
      align-items: center;
      gap: 6px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border-primary);
    }
    .filter-lbl { color: var(--text-secondary); font-size: 10px; font-weight: 600; }
    .country-select {
      flex: 1;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      color: var(--text-primary);
      border-radius: var(--radius-sm);
      padding: 3px 6px;
      font-size: 10px;
      outline: none;
    }
    .events-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .event-card {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 9px;
      color: var(--text-muted);
      font-family: var(--font-mono);
    }
    .flag-badge {
      background: var(--bg-tertiary);
      border-radius: 2px;
      padding: 1px 4px;
      font-weight: 700;
      color: var(--text-primary);
    }
    .impact-badge {
      padding: 1px 4px;
      border-radius: 2px;
      font-size: 8px;
      font-weight: 700;
      &.high { background: rgba(242, 54, 69, 0.2); color: var(--color-bear); }
      &.medium { background: rgba(245, 166, 35, 0.2); color: #f5a623; }
      &.low { background: rgba(8, 153, 129, 0.2); color: var(--color-bull); }
    }
    .event-title {
      font-weight: 600;
      color: var(--text-primary);
      font-size: 11px;
    }
    .event-values {
      display: flex;
      justify-content: space-between;
      background: var(--bg-secondary);
      border-radius: 2px;
      padding: 4px 6px;
      font-family: var(--font-mono);
      font-size: 10px;
      .val-box { display: flex; gap: 3px; align-items: baseline; }
      .lbl { color: var(--text-muted); font-size: 9px; }
      .val { color: var(--text-secondary); }
      .val.strong { color: var(--text-primary); font-weight: 700; }
    }
    .event-source {
      font-size: 8px;
      color: var(--text-muted);
    }
    .loader, .empty {
      text-align: center;
      padding: 20px;
      color: var(--text-muted);
    }
  `]
})
export class EconomicCalendarDockComponent implements OnInit {
  private readonly marketService = inject(AdvancedMarketToolsService);

  readonly events = signal<IEconomicCalendarEvent[]>([]);
  readonly selectedCountry = signal<string>('ALL');
  readonly loading = signal<boolean>(true);

  ngOnInit(): void {
    this.fetchEvents();
  }

  onCountryChange(country: string): void {
    this.selectedCountry.set(country);
    this.fetchEvents();
  }

  fetchEvents(): void {
    this.loading.set(true);
    this.marketService.getEconomicCalendar(this.selectedCountry()).subscribe({
      next: (res) => {
        this.events.set(res);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }
}
