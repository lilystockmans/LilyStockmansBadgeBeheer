// Tests ShellComponent role-based sidebar navigation filtering and responsive mobile drawer toggling.
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { AuthUser } from '../../core/models';
import { ShellComponent } from './shell.component';

describe('ShellComponent', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  async function renderWithRole(user: AuthUser) {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: 'jwt-shell', user }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const auth = TestBed.inject(AuthService);
    await auth.login(user.email, 'Password123!');

    const fixture = TestBed.createComponent(ShellComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, auth };
  }

  it('shows all admin navigation items for superadmin', async () => {
    const { fixture } = await renderWithRole({
      id: 1,
      email: 'admin@dcbadge.be',
      first_name: 'Admin',
      last_name: 'Beheer',
      phone: null,
      role: 'superadmin',
      company_id: null,
      company_name: null,
    });

    const el = fixture.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll('.dc-nav-link')).map((a) =>
      a.textContent?.trim(),
    );
    expect(links).toEqual([
      'Badgehouders',
      'Toegangslogs',
      'Clients & Gebruikers',
      'Infrastructuur',
      'Mijn Profiel',
    ]);
    expect(el.textContent).toContain('Superadmin');
    expect(el.textContent).toContain('Uitloggen');
    expect(el.textContent).toContain('Live synchronisatie');
  });

  it('restricts navigation items to Mijn Profiel for badgeowner', async () => {
    const { fixture } = await renderWithRole({
      id: 7,
      email: 'jan.peeters@cloudnova.be',
      first_name: 'Jan',
      last_name: 'Peeters',
      phone: null,
      role: 'badgeowner',
      company_id: 1,
      company_name: 'CloudNova NV',
    });

    const el = fixture.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll('.dc-nav-link')).map((a) =>
      a.textContent?.trim(),
    );
    expect(links).toEqual(['Mijn Profiel']);
    expect(el.textContent).toContain('Badgehouder');
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe('jwt-shell');
  });

  it('toggles mobile navigation drawer with backdrop and closes on Escape', async () => {
    const { fixture } = await renderWithRole({
      id: 1,
      email: 'admin@dcbadge.be',
      first_name: 'Admin',
      last_name: 'Beheer',
      phone: null,
      role: 'superadmin',
      company_id: null,
      company_name: null,
    });

    const el = fixture.nativeElement as HTMLElement;
    const shell = el.querySelector('.dc-shell') as HTMLElement;
    const menuBtn = el.querySelector('button[aria-controls="dc-sidebar-nav"]') as HTMLButtonElement;
    const nav = el.querySelector('#dc-sidebar-nav') as HTMLElement;

    expect(shell.style.getPropertyValue('--dc-topbar-height')).toBe('60px');
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(nav.classList.contains('dc-sidebar-open')).toBe(false);
    expect(el.querySelector('.dc-mobile-backdrop')).toBeNull();

    // Open mobile menu
    menuBtn.click();
    fixture.detectChanges();

    expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
    expect(nav.classList.contains('dc-sidebar-open')).toBe(true);
    const backdrop = el.querySelector('.dc-mobile-backdrop') as HTMLElement | null;
    expect(backdrop).not.toBeNull();

    // Close via Escape key
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(nav.classList.contains('dc-sidebar-open')).toBe(false);
    expect(el.querySelector('.dc-mobile-backdrop')).toBeNull();

    // Re-open and close via backdrop click
    menuBtn.click();
    fixture.detectChanges();
    expect(nav.classList.contains('dc-sidebar-open')).toBe(true);

    (el.querySelector('.dc-mobile-backdrop') as HTMLElement).click();
    fixture.detectChanges();
    expect(nav.classList.contains('dc-sidebar-open')).toBe(false);
  });
});
