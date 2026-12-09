// Tests AuthService login token persistence, logout navigation, and default landing routes per role.
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from './api';
import { AuthService } from './auth.service';
import { AuthUser } from './models';

const MOCK_USER: AuthUser = {
  id: 1,
  email: 'admin@dcbadge.be',
  first_name: 'Admin',
  last_name: 'Beheer',
  phone: null,
  role: 'superadmin',
  company_id: null,
  company_name: null,
};

describe('AuthService', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([])],
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('logs in, stores token in sessionStorage, and updates signals', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: 'jwt-abc', user: MOCK_USER }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    const auth = TestBed.inject(AuthService);
    const user = await auth.login('admin@dcbadge.be', 'Admin123!');

    expect(user).toEqual(MOCK_USER);
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe('jwt-abc');
    expect(auth.token()).toBe('jwt-abc');
    expect(auth.user()).toEqual(MOCK_USER);
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.role()).toBe('superadmin');
  });

  it('clears session and navigates to /login on logout', () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'jwt-abc');
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const auth = TestBed.inject(AuthService);

    auth.logout();

    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(auth.token()).toBeNull();
    expect(auth.user()).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigateSpy).toHaveBeenCalledWith('/login');
  });

  it('resolves expected default routes for each role', () => {
    const auth = TestBed.inject(AuthService);

    expect(auth.defaultRouteForRole('superadmin')).toBe('/badgeowners');
    expect(auth.defaultRouteForRole('noc_admin')).toBe('/badgeowners');
    expect(auth.defaultRouteForRole('security')).toBe('/badgeowners');
    expect(auth.defaultRouteForRole('client')).toBe('/badgeowners');
    expect(auth.defaultRouteForRole('badgeowner')).toBe('/profile');
    expect(auth.defaultRouteForRole(null)).toBe('/login');
  });
});
