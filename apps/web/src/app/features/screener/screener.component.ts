import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-screener-page',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="feature-page">
      <h2>Market Screener</h2>
      <p>Filter instruments by technical metrics (RSI, Moving Averages, Volume surges).</p>
    </div>
  `,
  styles: [`
    .feature-page { padding: 32px; color: var(--text-primary); }
    h2 { font-size: 20px; margin-bottom: 8px; }
    p { color: var(--text-secondary); }
  `]
})
export class ScreenerPageComponent {}
