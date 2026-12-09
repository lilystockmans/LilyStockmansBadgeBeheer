// Renders the authenticated application shell with a sticky topbar, role-filtered sidebar, and main router outlet.
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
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
  host: {
    '(document:keydown.escape)': 'closeNav()',
  },
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);

  private readonly topbarEl = viewChild<ElementRef<HTMLElement>>('topbar');

  /** Tracks rendered topbar height so the fixed mobile drawer anchors directly beneath it. */
  protected readonly topbarHeight = signal(60);

  /** Controls the collapsible navigation drawer on narrow viewports. */
  protected readonly isNavOpen = signal(false);

  constructor() {
    // Keep the CSS topbar height variable in sync so the mobile drawer aligns right underneath.
    afterRenderEffect((onCleanup) => {
      const header = this.topbarEl()?.nativeElement;
      if (!header) {
        return;
      }

      const updateHeight = () => {
        const height = header.getBoundingClientRect().height;
        if (height > 0) {
          this.topbarHeight.set(Math.round(height));
        }
      };

      updateHeight();

      if (typeof ResizeObserver === 'undefined') {
        return;
      }

      const observer = new ResizeObserver(() => updateHeight());
      observer.observe(header);
      onCleanup(() => observer.disconnect());
    });
  }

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

  protected async logout(): Promise<void> {
    await this.auth.logout();
  }
}
