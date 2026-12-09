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
          import('./layout/placeholder/feature-placeholder.component').then(
            (m) => m.FeaturePlaceholderComponent,
          ),
        data: {
          title: 'Badgehouders',
          description: 'Beheer en inspecteer badgehouders en toegewezen serverruimtes.',
        },
      },
      {
        path: 'access-logs',
        canActivate: [roleGuard(['superadmin', 'noc_admin', 'security'])],
        loadComponent: () =>
          import('./layout/placeholder/feature-placeholder.component').then(
            (m) => m.FeaturePlaceholderComponent,
          ),
        data: {
          title: 'Toegangslogs',
          description: 'Overzicht van recente badge-scans en toegangscontroles.',
        },
      },
      {
        path: 'clients',
        canActivate: [roleGuard(['superadmin', 'noc_admin'])],
        loadComponent: () =>
          import('./layout/placeholder/feature-placeholder.component').then(
            (m) => m.FeaturePlaceholderComponent,
          ),
        data: {
          title: 'Clients & Gebruikers',
          description: 'Beheer klantorganisaties en gebruikersaccounts.',
        },
      },
      {
        path: 'infrastructure',
        canActivate: [roleGuard(['superadmin', 'noc_admin', 'security'])],
        loadComponent: () =>
          import('./layout/placeholder/feature-placeholder.component').then(
            (m) => m.FeaturePlaceholderComponent,
          ),
        data: {
          title: 'Infrastructuur',
          description: 'Overzicht van datacenters, hallen en serverruimtes.',
        },
      },
      {
        path: 'profile',
        canActivate: [
          roleGuard(['superadmin', 'noc_admin', 'security', 'client', 'badgeowner']),
        ],
        loadComponent: () =>
          import('./layout/placeholder/feature-placeholder.component').then(
            (m) => m.FeaturePlaceholderComponent,
          ),
        data: {
          title: 'Mijn Profiel',
          description: 'Bekijk en bewerk uw persoonlijke contactgegevens en badge-status.',
        },
      },
    ],
  },
  {
    path: '**',
    redirectTo: '',
  },
];
