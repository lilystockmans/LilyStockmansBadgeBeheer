// Tests LoginComponent form validation messages, successful login routing, and 401 error alerts.
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthUser } from '../../core/models';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows Dutch validation errors when submitting an empty form', async () => {
    const fixture = TestBed.createComponent(LoginComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const formEl = (fixture.nativeElement as HTMLElement).querySelector('form')!;
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('E-mailadres is verplicht.');
    expect(text).toContain('Wachtwoord is verplicht.');
  });

  it('logs in valid credentials and navigates to the role default route', async () => {
    const mockUser: AuthUser = {
      id: 4,
      email: 'client@cloudnova.be',
      first_name: 'Claire',
      last_name: 'De Vries',
      phone: null,
      role: 'client',
      company_id: 1,
      company_name: 'CloudNova NV',
    };

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: 'jwt-client', user: mockUser }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(LoginComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const emailInput = el.querySelector('#login-email') as HTMLInputElement;
    const passwordInput = el.querySelector('#login-password') as HTMLInputElement;

    emailInput.value = 'client@cloudnova.be';
    emailInput.dispatchEvent(new Event('input'));
    passwordInput.value = 'Client123!';
    passwordInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const formEl = el.querySelector('form')!;
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(navigateSpy).toHaveBeenCalledWith('/badgeowners');
  });

  it('renders an alert when login fails with 401', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Invalid credentials' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    const fixture = TestBed.createComponent(LoginComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const emailInput = el.querySelector('#login-email') as HTMLInputElement;
    const passwordInput = el.querySelector('#login-password') as HTMLInputElement;

    emailInput.value = 'admin@dcbadge.be';
    emailInput.dispatchEvent(new Event('input'));
    passwordInput.value = 'wrongpass';
    passwordInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Ongeldig e-mailadres of wachtwoord.',
    );
  });
});
