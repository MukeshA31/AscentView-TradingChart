import { aiEnabled } from '../core/ai-availability';
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';

export interface WorkspaceNavItem {
  label: string;
  route: string;
}

export const WORKSPACE_NAV_ITEMS: WorkspaceNavItem[] = [
  { label: 'Chart', route: '/' },
  { label: 'Strategy Lab', route: '/strategy' },
  { label: 'AI Intelligence', route: '/ai' },
  { label: 'Paper Trading', route: '/paper' },
  { label: 'ML Lab', route: '/ml' },
  { label: 'Execution', route: '/execution' },
  { label: 'SaaS Portal', route: '/saas' }
];

@Component({
  selector: 'app-workspace-nav',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  template: `
    <nav class="ws-nav" aria-label="Primary Workspace Navigation">
      <div class="ws-nav-brand">AscentView</div>
      <div class="ws-nav-links">
        @for (item of items; track item.route) {
          <a
            [routerLink]="item.route"
            routerLinkActive="active"
            [routerLinkActiveOptions]="{ exact: item.route === '/' }"
            class="ws-nav-link">
            {{ item.label }}
          </a>
        }
      </div>
    </nav>
  `,
  styles: [`
    .ws-nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 16px;
      padding: 10px 24px;
      background: #131722;
      border-bottom: 1px solid #1e293b;
    }
    .ws-nav-brand {
      font-weight: 700;
      font-size: 14px;
      color: #f59e0b;
      letter-spacing: 0.02em;
    }
    .ws-nav-links {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .ws-nav-link {
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      color: #94a3b8;
      text-decoration: none;
      transition: background 0.15s, color 0.15s;
    }
    .ws-nav-link:hover {
      background: #1e293b;
      color: #f8fafc;
    }
    .ws-nav-link.active {
      background: #f59e0b;
      color: #0f172a;
      font-weight: 600;
    }
  `]
})
export class WorkspaceNavComponent {
  readonly aiEnabled = aiEnabled;
  get items() {
    return this.aiEnabled() ? WORKSPACE_NAV_ITEMS :
      WORKSPACE_NAV_ITEMS.filter(item => item.route !== '/ml' && item.route !== '/ai');
  }
}
