// Defines all lazy-loaded application routes along with authentication and role-based access guards.
import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { authGuard, roleGuard } from './core/auth.guard';
import { AuthService } from './core/auth.service';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  // Authenticated shell routes guarded by login status and per-feature role permissions.
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./layout/shell/shell.component').then((m) => m.ShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: () => inject(AuthService).defaultRouteForRole(),
      },
      {
        path: 'badgeowners',
        canActivate: [roleGuard(['superadmin', 'noc_admin', 'security', 'client'])],
        loadComponent: () =>
          import('./features/badgeowners/badgeowners.component').then(
            (m) => m.BadgeownersComponent,
          ),
      },
      {
        path: 'access-logs',
        canActivate: [roleGuard(['superadmin', 'noc_admin', 'security'])],
        loadComponent: () =>
          import('./features/access-logs/access-logs.component').then(
            (m) => m.AccessLogsComponent,
          ),
      },
      {
        path: 'clients',
        canActivate: [roleGuard(['superadmin', 'noc_admin'])],
        loadComponent: () =>
          import('./features/clients/clients.component').then((m) => m.ClientsComponent),
      },
      {
        path: 'infrastructure',
        canActivate: [roleGuard(['superadmin', 'noc_admin', 'security'])],
        loadComponent: () =>
          import('./features/infrastructure/infrastructure.component').then(
            (m) => m.InfrastructureComponent,
          ),
      },
      {
        path: 'profile',
        canActivate: [
          roleGuard(['superadmin', 'noc_admin', 'security', 'client', 'badgeowner']),
        ],
        loadComponent: () =>
          import('./features/profile/profile.component').then((m) => m.ProfileComponent),
      },
    ],
  },
  {
    path: '**',
    redirectTo: '',
  },
];
