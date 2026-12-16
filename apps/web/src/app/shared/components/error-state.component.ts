import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-error-state',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="error-state">
      <span class="icon">⚠️</span>
      <h3 class="title">{{ title }}</h3>
      <p class="description">{{ message }}</p>
      @if (retryable) {
        <button class="retry-btn" (click)="retry.emit()">Retry</button>
      }
    </div>
  `,
  styles: [`
    .error-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 32px 16px;
      text-align: center;
      color: var(--color-bear);
    }
    .icon { font-size: 28px; margin-bottom: 8px; }
    .title { font-size: 13px; font-weight: 600; color: var(--text-primary); margin-bottom: 4px; }
    .description { font-size: 11px; color: var(--text-secondary); max-width: 240px; margin-bottom: 12px; }
    .retry-btn {
      padding: 4px 12px;
      background: var(--bg-tertiary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      color: var(--text-primary);
      font-size: 11px;
      &:hover { background: var(--bg-active); border-color: var(--ascent-brand); }
    }
  `]
})
export class ErrorStateComponent {
  @Input() title: string = 'Connection Error';
  @Input() message: string = 'Unable to fetch data from the server.';
  @Input() retryable: boolean = true;
  @Output() retry = new EventEmitter<void>();
}
