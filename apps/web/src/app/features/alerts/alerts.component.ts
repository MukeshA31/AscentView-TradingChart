import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-alerts-page',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="feature-page">
      <h2>Alerts & Notifications</h2>
      <p>Manage real-time price alerts and technical trigger conditions.</p>
    </div>
  `,
  styles: [`
    .feature-page { padding: 32px; color: var(--text-primary); }
    h2 { font-size: 20px; margin-bottom: 8px; }
    p { color: var(--text-secondary); }
  `]
})
export class AlertsPageComponent {}
