import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { adminGuard } from './features/admin/admin.guard';

export const routes: Routes = [
  {
    path: '',
    redirectTo: 'chart',
    pathMatch: 'full'
  },
  {
    path: 'chart',
    children: []
  },
  {
    path: 'overview',
    loadComponent: () => import('./features/overview/overview-shell.component').then(m => m.OverviewShellComponent),
    children: [
      {
        path: '',
        loadComponent: () => import('./features/overview/market-overview.component').then(m => m.MarketOverviewComponent)
      },
      {
        path: 'orderflow',
        loadComponent: () => import('./features/orderflow/orderblock-scanner.component').then(m => m.OrderBlockScannerComponent)
      },
      {
        path: 'breakouts',
        loadComponent: () => import('./features/breakout/breakout-terminal.component').then(m => m.BreakoutTerminalComponent)
      },
      {
        path: 'strategy',
        canActivate: [authGuard],
        loadComponent: () => import('./features/strategy-lab/strategy-lab.component').then(m => m.StrategyLabPageComponent)
      },
      {
        path: 'paper',
        canActivate: [authGuard],
        loadComponent: () => import('./features/paper-trading/paper-trading.component').then(m => m.PaperTradingPageComponent)
      },
      {
        path: 'ml',
        canActivate: [authGuard],
        loadComponent: () => import('./features/ml-lab/ml-lab.component').then(m => m.MlLabPageComponent)
      },
      {
        path: 'execution',
        canActivate: [authGuard],
        loadComponent: () => import('./features/execution-center/execution-center.component').then(m => m.ExecutionCenterPageComponent)
      },
      {
        path: 'settings',
        canActivate: [authGuard],
        loadComponent: () => import('./features/settings/settings.component').then(m => m.SettingsPageComponent)
      }
    ]
  },
  { path: 'screener', redirectTo: 'overview', pathMatch: 'full' },
  { path: 'orderflow', redirectTo: 'overview/orderflow', pathMatch: 'full' },
  { path: 'order-block', redirectTo: 'overview/orderflow', pathMatch: 'full' },
  { path: 'breakouts', redirectTo: 'overview/breakouts', pathMatch: 'full' },
  { path: 'breakout', redirectTo: 'overview/breakouts', pathMatch: 'full' },
  { path: 'strategy', redirectTo: 'overview/strategy', pathMatch: 'full' },
  { path: 'paper', redirectTo: 'overview/paper', pathMatch: 'full' },
  { path: 'ml', redirectTo: 'overview/ml', pathMatch: 'full' },
  { path: 'execution', redirectTo: 'overview/execution', pathMatch: 'full' },
  {
    path: 'ai-agent',
    loadComponent: () => import('./features/overview/overview-shell.component').then(m => m.OverviewShellComponent),
    children: [
      {
        path: '',
        canActivate: [authGuard],
        loadComponent: () => import('./features/ascent-ai/ascent-ai-workspace.component').then(m => m.AscentAiWorkspaceComponent)
      }
    ]
  },
  { path: 'ai', redirectTo: 'ai-agent', pathMatch: 'full' },
  {
    path: 'alerts',
    canActivate: [authGuard],
    loadComponent: () => import('./features/alerts/alerts.component').then(m => m.AlertsPageComponent)
  },
  {
    path: 'saas',
    canActivate: [authGuard],
    loadComponent: () => import('./features/saas-portal/saas-portal.component').then(m => m.SaasPortalPageComponent)
  },
  {
    path: 'settings',
    canActivate: [authGuard],
    loadComponent: () => import('./features/settings/settings.component').then(m => m.SettingsPageComponent)
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./features/admin/admin-dashboard.component').then(m => m.AdminDashboardComponent)
  }
];
