import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { RoleName } from '../../core/models';

interface NavItem {
  label: string;
  path: string;
  roles: readonly RoleName[];
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Badgehouders',
    path: '/badgeowners',
    roles: ['superadmin', 'noc_admin', 'security', 'client'],
  },
  {
    label: 'Toegangslogs',
    path: '/access-logs',
    roles: ['superadmin', 'noc_admin', 'security'],
  },
  {
    label: 'Clients & Gebruikers',
    path: '/clients',
    roles: ['superadmin', 'noc_admin'],
  },
  {
    label: 'Infrastructuur',
    path: '/infrastructure',
    roles: ['superadmin', 'noc_admin', 'security'],
  },
  {
    label: 'Mijn Profiel',
    path: '/profile',
    roles: ['superadmin', 'noc_admin', 'security', 'client', 'badgeowner'],
  },
];

const ROLE_LABELS: Record<RoleName, string> = {
  superadmin: 'Superadmin',
  noc_admin: 'NOC Beheerder',
  security: 'Beveiliging',
  client: 'Klantbeheerder',
  badgeowner: 'Badgehouder',
};

/**
 * Authenticated application shell providing the top navbar, role-filtered
 * sidebar navigation, live-sync status indicator, and logout action.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);

  /** Controls the collapsible navigation drawer on narrow viewports. */
  protected readonly isNavOpen = signal(false);

  /** Filters navigation items strictly to routes permitted for the active role. */
  protected readonly visibleNavItems = computed(() => {
    const role = this.auth.role();
    if (!role) {
      return [];
    }
    return NAV_ITEMS.filter((item) => item.roles.includes(role));
  });

  protected readonly roleLabel = computed(() => {
    const role = this.auth.role();
    return role ? ROLE_LABELS[role] : 'Onbekend';
  });

  protected readonly fullName = computed(() => {
    const currentUser = this.auth.user();
    if (!currentUser) {
      return '';
    }
    return `${currentUser.first_name} ${currentUser.last_name}`.trim();
  });

  protected toggleNav(): void {
    this.isNavOpen.update((open) => !open);
  }

  protected closeNav(): void {
    this.isNavOpen.set(false);
  }

  protected logout(): void {
    this.auth.logout();
  }
}
