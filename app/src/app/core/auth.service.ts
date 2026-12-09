// Manages user authentication state, sessionStorage JWT persistence, login/logout flows, and role landing routes.
import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  TOKEN_STORAGE_KEY,
  apiRequest,
  registerUnauthorizedHandler,
} from './api';
import { AuthUser, LoginResponse, RoleName } from './models';

/**
 * Central authentication state and session lifecycle service.
 * Stores the JWT solely in `sessionStorage` and exposes signal-based state.
 */
@Service()
export class AuthService {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _token = signal<string | null>(readInitialToken());
  private readonly _user = signal<AuthUser | null>(null);

  /** Deduplicates concurrent `/auth/me` calls during app startup and route guards. */
  private pendingRefresh: Promise<AuthUser | null> | null = null;

  readonly user = this._user.asReadonly();
  readonly token = this._token.asReadonly();
  readonly isAuthenticated = computed(() => Boolean(this._token()) && this._user() !== null);
  readonly role = computed<RoleName | null>(() => this._user()?.role ?? null);

  constructor() {
    // Keep signal state synchronized whenever any API call gets a 401 response.
    registerUnauthorizedHandler(() => {
      this.clearSession();
      void this.router.navigateByUrl('/login');
    });

    this.destroyRef.onDestroy(() => {
      registerUnauthorizedHandler(null);
    });
  }

  /** Authenticates with email + password and stores the returned JWT in `sessionStorage`. */
  async login(email: string, password: string): Promise<AuthUser> {
    const response = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    sessionStorage.setItem(TOKEN_STORAGE_KEY, response.token);
    this._token.set(response.token);
    this._user.set(response.user);
    return response.user;
  }

  /**
   * Re-fetches the active user profile from `/auth/me` using the stored token.
   * Returns `null` and clears session state if no token exists or validation fails.
   */
  async refreshMe(): Promise<AuthUser | null> {
    if (!this._token()) {
      this._user.set(null);
      return null;
    }

    if (this.pendingRefresh) {
      return this.pendingRefresh;
    }

    this.pendingRefresh = apiRequest<AuthUser>('/auth/me')
      .then((me) => {
        this._user.set(me);
        return me;
      })
      .catch(() => {
        this.clearSession();
        return null;
      })
      .finally(() => {
        this.pendingRefresh = null;
      });

    return this.pendingRefresh;
  }

  /** Ends the current session and redirects the user back to `/login`. */
  async logout(): Promise<boolean> {
    this.clearSession();
    return this.router.navigateByUrl('/login');
  }

  /** Resolves the primary landing route appropriate for the given role. */
  defaultRouteForRole(role: RoleName | null = this.role()): string {
    switch (role) {
      case 'badgeowner':
        return '/profile';
      case 'superadmin':
      case 'noc_admin':
      case 'security':
      case 'client':
        return '/badgeowners';
      default:
        return '/login';
    }
  }

  private clearSession(): void {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    this._token.set(null);
    this._user.set(null);
  }
}

function readInitialToken(): string | null {
  return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(TOKEN_STORAGE_KEY) : null;
}
