import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';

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
    redirectTo: 'chart',
    pathMatch: 'prefix'
  },
  { path: 'ml', redirectTo: 'chart', pathMatch: 'full' },
  { path: 'ai-agent', redirectTo: 'chart', pathMatch: 'prefix' },
  { path: 'ai', redirectTo: 'chart', pathMatch: 'full' },
  {
    path: 'alerts',
    canActivate: [authGuard],
    loadComponent: () => import('./features/alerts/alerts.component').then(m => m.AlertsPageComponent)
  },
  {
    path: 'settings',
    canActivate: [authGuard],
    loadComponent: () => import('./features/settings/settings.component').then(m => m.SettingsPageComponent)
  },
  {
    path: '**',
    redirectTo: 'chart'
  }
];
