import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-loading-state',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="loading-state">
      <div class="spinner"></div>
      <span class="label">{{ label }}</span>
    </div>
  `,
  styles: [`
    .loading-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      gap: 12px;
      color: var(--text-secondary);
      font-size: 12px;
    }
    .spinner {
      width: 24px;
      height: 24px;
      border: 2px solid var(--border-primary);
      border-top-color: var(--ascent-brand);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
  `]
})
export class LoadingStateComponent {
  @Input() label: string = 'Loading market data...';
}
