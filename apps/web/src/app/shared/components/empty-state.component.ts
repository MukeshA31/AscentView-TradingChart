import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="empty-state">
      <div class="icon">{{ icon }}</div>
      <h3 class="title">{{ title }}</h3>
      <p class="description">{{ message }}</p>
    </div>
  `,
  styles: [`
    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 32px 16px;
      text-align: center;
      color: var(--text-muted);
    }
    .icon {
      font-size: 32px;
      margin-bottom: 8px;
    }
    .title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-secondary);
      margin-bottom: 4px;
    }
    .description {
      font-size: 12px;
      max-width: 240px;
      line-height: 1.4;
    }
  `]
})
export class EmptyStateComponent {
  @Input() icon = '📂';
  @Input() title = 'No Data';
  @Input() message = 'Nothing to display at this moment.';
}
