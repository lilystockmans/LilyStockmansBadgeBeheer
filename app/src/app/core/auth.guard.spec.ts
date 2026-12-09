// Tests authGuard and roleGuard redirect behavior, session hydration, and role-based route protection.
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, RouterStateSnapshot, UrlTree } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from './api';
import { authGuard, roleGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { AuthUser } from './models';

describe('authGuard and roleGuard', () => {
  const originalFetch = globalThis.fetch;
  const dummyRoute = {} as ActivatedRouteSnapshot;
  const dummyState = { url: '/badgeowners' } as RouterStateSnapshot;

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

  it('redirects unauthenticated requests to /login', async () => {
    const result = await TestBed.runInInjectionContext(() => authGuard(dummyRoute, dummyState));

    expect(result).toBeInstanceOf(UrlTree);
    expect((result as UrlTree).toString()).toBe('/login');
  });

  it('hydrates /auth/me from stored token and enforces allowed roles', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'valid-token');
    const badgeownerUser: AuthUser = {
      id: 7,
      email: 'jan.peeters@cloudnova.be',
      first_name: 'Jan',
      last_name: 'Peeters',
      phone: null,
      role: 'badgeowner',
      company_id: 1,
      company_name: 'CloudNova NV',
    };

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(badgeownerUser), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    TestBed.inject(AuthService);

    const allowed = await TestBed.runInInjectionContext(() =>
      roleGuard(['badgeowner'])(dummyRoute, dummyState),
    );
    expect(allowed).toBe(true);

    const denied = await TestBed.runInInjectionContext(() =>
      roleGuard(['superadmin'])(dummyRoute, dummyState),
    );
    expect(denied).toBeInstanceOf(UrlTree);
    expect((denied as UrlTree).toString()).toBe('/profile');
  });
});
