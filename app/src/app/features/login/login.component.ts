// Implements the login page with Signal Forms validation, authentication submission, and collapsible demo account hints.
import { Component, inject, signal } from '@angular/core';
import { FormField, FormRoot, email, form, minLength, required } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { ApiError } from '../../core/api';
import { AuthService } from '../../core/auth.service';

interface DemoAccountHint {
  role: string;
  email: string;
}

const DEMO_ACCOUNT_HINTS: readonly DemoAccountHint[] = [
  { role: 'Superadmin', email: 'admin@dcbadge.be' },
  { role: 'NOC Beheerder', email: 'noc@dcbadge.be' },
  { role: 'Beveiliging', email: 'security@dcbadge.be' },
  { role: 'Klantbeheerder (CloudNova NV)', email: 'client@cloudnova.be' },
  { role: 'Badgehouder', email: 'jan.peeters@cloudnova.be' },
];

/**
 * Dutch login screen built on Angular 22 Signal Forms (`form()`, `FormField`, `FormRoot`).
 */
@Component({
  selector: 'app-login',
  imports: [FormField, FormRoot],
  templateUrl: './login.component.html',
  styles: [
    `
      .dc-login-page {
        min-height: 100vh;
        background: radial-gradient(circle at top right, #dbeafe 0%, var(--dc-bg) 52%);
      }

      .dc-login-wrapper {
        max-width: 28rem;
      }

      .dc-login-emblem {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 2.5rem;
        height: 2.5rem;
        border-radius: 0.625rem;
        background-color: var(--dc-slate-900);
        color: #ffffff;
        font-weight: 700;
        font-size: 0.875rem;
        letter-spacing: 0.05em;
      }
    `,
  ],
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly demoAccounts = DEMO_ACCOUNT_HINTS;
  protected readonly isSubmitting = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly showDemoAccounts = signal(false);

  /** Non-nullable form model required by Signal Forms native input bindings. */
  protected readonly loginModel = signal({
    email: '',
    password: '',
  });

  protected readonly loginForm = form(
    this.loginModel,
    (schemaPath) => {
      required(schemaPath.email, { message: 'E-mailadres is verplicht.' });
      email(schemaPath.email, { message: 'Voer een geldig e-mailadres in.' });
      required(schemaPath.password, { message: 'Wachtwoord is verplicht.' });
      minLength(schemaPath.password, 6, {
        message: 'Wachtwoord moet minimaal 6 tekens bevatten.',
      });
    },
    {
      submission: {
        action: async () => this.performLogin(),
      },
    },
  );

  protected toggleDemoAccounts(): void {
    this.showDemoAccounts.update((visible) => !visible);
  }

  private async performLogin(): Promise<void> {
    if (this.isSubmitting()) {
      return;
    }

    this.errorMessage.set('');
    this.isSubmitting.set(true);

    try {
      const { email: userEmail, password } = this.loginModel();
      const user = await this.auth.login(userEmail.trim(), password);
      await this.router.navigateByUrl(this.auth.defaultRouteForRole(user.role));
    } catch (error) {
      if (error instanceof ApiError) {
        this.errorMessage.set(
          error.status === 401
            ? 'Ongeldig e-mailadres of wachtwoord.'
            : error.message,
        );
      } else {
        this.errorMessage.set('Kan geen verbinding maken met de server. Probeer het opnieuw.');
      }
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
