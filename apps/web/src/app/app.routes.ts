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
    path: '**',
    redirectTo: 'chart'
  }
];
