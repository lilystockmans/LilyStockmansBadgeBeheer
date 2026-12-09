// Provides Angular route guards that enforce authentication and role-based access control before route activation.
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { RoleName } from './models';

/**
 * Ensures an authenticated session exists before activating protected routes.
 * Hydrates `/auth/me` first when a token is already present in `sessionStorage`.
 */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated() && auth.token()) {
    await auth.refreshMe();
  }

  return auth.isAuthenticated() ? true : router.createUrlTree(['/login']);
};

/**
 * Restricts route activation to users holding one of `allowedRoles`.
 * Redirects unauthorized authenticated users to their role's default landing route.
 */
export function roleGuard(allowedRoles: readonly RoleName[]): CanActivateFn {
  return async () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    if (!auth.isAuthenticated() && auth.token()) {
      await auth.refreshMe();
    }

    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login']);
    }

    const currentRole = auth.role();
    if (currentRole && allowedRoles.includes(currentRole)) {
      return true;
    }

    return router.createUrlTree([auth.defaultRouteForRole(currentRole)]);
  };
}
