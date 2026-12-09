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
    badge_code: 'CN-2026-001',
    badge_type: 'permanent',
    status: 'active',
    valid_from: '2026-01-01T08:00:00.000Z',
    valid_until: null,
    emergency_contact: 'Marie Peeters',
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
            ? { ...currentProfile.badge, emergency_contact: body['emergency_contact'] ?? null }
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
    expect(el.textContent).toContain('CN-2026-001');
    expect(el.textContent).toContain('Actief');
    expect(el.textContent).toContain('DC Brussel 1');
    expect(el.textContent).toContain('Zaal Noord');
    expect(el.textContent).toContain('Kooi A1');
    expect(el.querySelector('#profile-emergency')).not.toBeNull();

    const phoneInput = el.querySelector('#profile-phone') as HTMLInputElement;
    phoneInput.value = '+32470999888';
    phoneInput.dispatchEvent(new Event('input'));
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
      emergency_contact: 'Marie Peeters',
    });
  });

  it('hides badge card and emergency_contact for non-badgeowner roles', async () => {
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
    expect(el.querySelector('#profile-emergency')).toBeNull();
    expect(el.textContent).not.toContain('Datacenter Toegangsbadge');

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/profile' && init?.method === 'PATCH',
    );
    const body = JSON.parse(String(patchCall![1]?.body)) as Record<string, unknown>;
    expect('emergency_contact' in body).toBe(false);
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
