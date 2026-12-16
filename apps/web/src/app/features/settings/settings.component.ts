import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="feature-page">
      <h2>Workspace Settings & Preferences</h2>
      <p>Configure scales, default symbols, themes, and broker connections.</p>
    </div>
  `,
  styles: [`
    .feature-page { padding: 32px; color: var(--text-primary); }
    h2 { font-size: 20px; margin-bottom: 8px; }
    p { color: var(--text-secondary); }
  `]
})
export class SettingsPageComponent {}
