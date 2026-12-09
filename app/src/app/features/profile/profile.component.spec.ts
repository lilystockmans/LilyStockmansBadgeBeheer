import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { AuthUser } from '../../core/models';
import { ProfileComponent } from './profile.component';

const BADGEOWNER_PROFILE: AuthUser = {
  id: 15,
  email: 'jan.peeters@cloudnova.be',
  first_name: 'Jan',
  last_name: 'Peeters',
  phone: '+32470112233',
  role: 'badgeowner',
  company_id: 1,
  company_name: 'CloudNova NV',
  badge: {
    id: 5,
    badge_code: 'BADGE-CN-001',
    badge_type: 'permanent',
    status: 'active',
    valid_from: '2026-01-01T08:00:00.000Z',
    valid_until: '2027-01-01T08:00:00.000Z',
    emergency_contact_name: 'Marie Peeters',
    emergency_contact_phone: '+32470998877',
    serverrooms: [
      {
        id: 10,
        name: 'Kooi A1',
        company_id: 1,
        hall_id: 2,
        hall_name: 'Zaal Noord',
        datacenter_id: 1,
        datacenter_name: 'DC Brussel 1',
      },
    ],
  },
};

const CLIENT_PROFILE: AuthUser = {
  id: 4,
  email: 'client@cloudnova.be',
  first_name: 'Claire',
  last_name: 'De Vries',
  phone: '+32475111222',
  role: 'client',
  company_id: 1,
  company_name: 'CloudNova NV',
};

const SUPERADMIN_PROFILE: AuthUser = {
  id: 1,
  email: 'superadmin@dcbadge.be',
  first_name: 'Super',
  last_name: 'Admin',
  phone: null,
  role: 'superadmin',
  company_id: null,
  company_name: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ProfileComponent', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders badge card, assigned serverrooms, and saves badgeowner profile via PATCH /profile', async () => {
    let currentProfile: AuthUser = structuredClone(BADGEOWNER_PROFILE);
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'badge-token');

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/profile' && method === 'GET') {
        return Promise.resolve(jsonResponse(currentProfile));
      }
      if (url === '/api/auth/me' && method === 'GET') {
        return Promise.resolve(jsonResponse(currentProfile));
      }
      if (url === '/api/profile' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as Record<string, string | null>;
        currentProfile = {
          ...currentProfile,
          first_name: body['first_name'] ?? currentProfile.first_name,
          last_name: body['last_name'] ?? currentProfile.last_name,
          email: body['email'] ?? currentProfile.email,
          phone: body['phone'] ?? null,
          badge: currentProfile.badge
            ? {
                ...currentProfile.badge,
                emergency_contact_name: body['emergency_contact_name'] ?? null,
                emergency_contact_phone: body['emergency_contact_phone'] ?? null,
              }
            : null,
        };
        return Promise.resolve(jsonResponse(currentProfile));
      }
      return Promise.resolve(jsonResponse({ error: 'Not found' }, 404));
    });
    globalThis.fetch = fetchMock as typeof fetch;

    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const auth = TestBed.inject(AuthService);
    const refreshSpy = vi.spyOn(auth, 'refreshMe');

    const fixture = TestBed.createComponent(ProfileComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('BADGE-CN-001');
    expect(el.textContent).toContain('Actief');
    expect(el.textContent).toContain('DC Brussel 1');
    expect(el.textContent).toContain('Zaal Noord');
    expect(el.textContent).toContain('Kooi A1');
    expect(el.textContent).toContain('Noodcontact (naam)');
    expect(el.textContent).toContain('Noodcontact (telefoon)');
    expect(el.querySelector('#profile-emergency-name')).not.toBeNull();
    expect(el.querySelector('#profile-emergency-phone')).not.toBeNull();

    const phoneInput = el.querySelector('#profile-phone') as HTMLInputElement;
    phoneInput.value = '+32470999888';
    phoneInput.dispatchEvent(new Event('input'));
    const emergencyPhoneInput = el.querySelector('#profile-emergency-phone') as HTMLInputElement;
    emergencyPhoneInput.value = '+32470123456';
    emergencyPhoneInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(refreshSpy).toHaveBeenCalled();
    expect(el.textContent).toContain('Uw profielgegevens zijn succesvol bijgewerkt.');
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/profile' && init?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    expect(JSON.parse(String(patchCall![1]?.body))).toEqual({
      first_name: 'Jan',
      last_name: 'Peeters',
      email: 'jan.peeters@cloudnova.be',
      phone: '+32470999888',
      emergency_contact_name: 'Marie Peeters',
      emergency_contact_phone: '+32470123456',
    });
  });

  it('hides badge card and emergency_contact for non-badgeowner roles while showing password card', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'client-token');

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/profile' && method === 'GET') {
        return Promise.resolve(jsonResponse(CLIENT_PROFILE));
      }
      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse(CLIENT_PROFILE));
      }
      if (url === '/api/profile' && method === 'PATCH') {
        return Promise.resolve(jsonResponse(CLIENT_PROFILE));
      }
      if (url === '/api/profile/password' && method === 'PATCH') {
        return Promise.resolve(jsonResponse({ message: 'Wachtwoord gewijzigd.' }));
      }
      return Promise.resolve(jsonResponse({ error: 'Not found' }, 404));
    });
    globalThis.fetch = fetchMock as typeof fetch;

    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(ProfileComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#profile-emergency-name')).toBeNull();
    expect(el.querySelector('#profile-emergency-phone')).toBeNull();
    expect(el.textContent).not.toContain('Datacenter Toegangsbadge');
    expect(el.textContent).toContain('Wachtwoord wijzigen');

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/profile' && init?.method === 'PATCH',
    );
    const body = JSON.parse(String(patchCall![1]?.body)) as Record<string, unknown>;
    expect('emergency_contact_name' in body).toBe(false);
    expect('emergency_contact_phone' in body).toBe(false);

    // Client can also change password via PATCH /profile/password.
    const setInput = (selector: string, value: string): void => {
      const input = el.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    setInput('#pwd-current', 'Client123!');
    setInput('#pwd-new', 'ClientNieuw123!');
    setInput('#pwd-confirm', 'ClientNieuw123!');
    fixture.detectChanges();

    const pwdForm = el.querySelector('[data-testid="password-change-form"]') as HTMLFormElement;
    pwdForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('Uw wachtwoord is succesvol gewijzigd.');
    const pwdPatchCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/profile/password' && init?.method === 'PATCH',
    );
    expect(pwdPatchCall).toBeDefined();
  });

  it('validates and submits password change for superadmin via PATCH /profile/password', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'superadmin-token');

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/profile' && method === 'GET') {
        return Promise.resolve(jsonResponse(SUPERADMIN_PROFILE));
      }
      if (url === '/api/profile/password' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as Record<string, string>;
        if (body['current_password'] !== 'Admin123!') {
          return Promise.resolve(jsonResponse({ error: 'Huidig wachtwoord is incorrect.' }, 400));
        }
        return Promise.resolve(jsonResponse({ message: 'Wachtwoord gewijzigd.' }));
      }
      return Promise.resolve(jsonResponse({ error: 'Not found' }, 404));
    });
    globalThis.fetch = fetchMock as typeof fetch;

    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(ProfileComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const setInput = (selector: string, value: string): void => {
      const input = el.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    // Immediate validation feedback for mismatch & same password.
    setInput('#pwd-current', 'Admin123!');
    setInput('#pwd-new', 'Admin123!');
    setInput('#pwd-confirm', 'Different123!');
    fixture.detectChanges();
    expect(el.textContent).toContain('Nieuw wachtwoord mag niet gelijk zijn aan het huidige wachtwoord.');
    expect(el.textContent).toContain('Wachtwoorden komen niet overeen.');

    // Wrong current password surfaces backend 400 error.
    setInput('#pwd-current', 'WrongPass1!');
    setInput('#pwd-new', 'NieuwPass123!');
    setInput('#pwd-confirm', 'NieuwPass123!');
    fixture.detectChanges();

    const pwdForm = el.querySelector('[data-testid="password-change-form"]') as HTMLFormElement;
    pwdForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Huidig wachtwoord is incorrect.');

    // Valid current password succeeds and resets inputs.
    setInput('#pwd-current', 'Admin123!');
    fixture.detectChanges();
    pwdForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('Uw wachtwoord is succesvol gewijzigd.');
    expect((el.querySelector('#pwd-current') as HTMLInputElement).value).toBe('');
    expect((el.querySelector('#pwd-new') as HTMLInputElement).value).toBe('');
    expect((el.querySelector('#pwd-confirm') as HTMLInputElement).value).toBe('');
  });

  it('updates badge card live when smart polling detects a server revocation', async () => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    let currentProfile: AuthUser = structuredClone(BADGEOWNER_PROFILE);
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'badge-token');

    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      if (String(input) === '/api/profile') {
        return Promise.resolve(jsonResponse(currentProfile));
      }
      return Promise.resolve(jsonResponse(currentProfile));
    }) as typeof fetch;

    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(ProfileComponent);
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Actief');

    // Simulate admin revoking badge in another tab.
    currentProfile = {
      ...currentProfile,
      badge: { ...currentProfile.badge!, status: 'revoked' },
    };

    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ingetrokken');
  });
});
