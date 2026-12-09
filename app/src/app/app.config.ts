// Configures application-wide Angular providers including routing, global error listeners, and session restoration.
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { AuthService } from './core/auth.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    // Re-hydrate the active user profile on reload when a session token is already present.
    provideAppInitializer(() => inject(AuthService).refreshMe()),
  ],
};
