// Tests BadgeownersComponent role-based UI controls, Signal Forms validation, CRUD submission, and tenant room scoping.
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { AuthUser, Badgeowner, Company, RoleName, Serverroom } from '../../core/models';
import { BadgeownersComponent } from './badgeowners.component';

const COMPANIES: Company[] = [
  { id: 1, name: 'CloudNova NV', contact_email: 'noc@cloudnova.be' },
  { id: 2, name: 'DataVault BV', contact_email: 'beheer@datavault.be' },
];

const SERVERROOMS: Serverroom[] = [
  {
    id: 10,
    name: 'Kooi A1',
    company_id: 1,
    hall_id: 100,
    company_name: 'CloudNova NV',
    hall_name: 'Zaal Noord',
    datacenter_id: 1,
    datacenter_name: 'DC Brussel 1',
  },
  {
    id: 11,
    name: 'Kooi B2',
    company_id: 2,
    hall_id: 200,
    company_name: 'DataVault BV',
    hall_name: 'Zaal Zuid',
    datacenter_id: 2,
    datacenter_name: 'DC Antwerpen 1',
  },
];

const BADGEOWNERS: Badgeowner[] = [
  {
    id: 5,
    user_id: 15,
    email: 'jan.peeters@cloudnova.be',
    first_name: 'Jan',
    last_name: 'Peeters',
    phone: '+32470112233',
    company_id: 1,
    company_name: 'CloudNova NV',
    is_active: 1,
    badge_code: 'BADGE-CN-001',
    badge_type: 'permanent',
    status: 'active',
    valid_from: '2026-01-01T08:00:00.000Z',
    valid_until: '2027-01-01T08:00:00.000Z',
    emergency_contact_name: 'Marie Peeters',
    emergency_contact_phone: '+32470998877',
    serverroom_ids: [10],
    serverrooms: [SERVERROOMS[0]],
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAuthUser(role: RoleName, companyId: number | null = null): AuthUser {
  return {
    id: 99,
    email: `${role}@dcbadge.be`,
    first_name: 'Test',
    last_name: 'Gebruiker',
    phone: null,
    role,
    company_id: companyId,
    company_name: companyId === 1 ? 'CloudNova NV' : null,
  };
}

describe('BadgeownersComponent', () => {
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

  function mockApiForRole(user: AuthUser, list = BADGEOWNERS) {
    let currentList = [...list];
    return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/me') {
        return Promise.resolve(jsonResponse(user));
      }
      if (url === '/api/companies') {
        const visibleCompanies =
          user.role === 'client' ? COMPANIES.filter((c) => c.id === user.company_id) : COMPANIES;
        return Promise.resolve(jsonResponse(visibleCompanies));
      }
      if (url === '/api/serverrooms') {
        const visibleRooms =
          user.role === 'client' ? SERVERROOMS.filter((r) => r.company_id === user.company_id) : SERVERROOMS;
        return Promise.resolve(jsonResponse(visibleRooms));
      }
      if (url.startsWith('/api/badgeowners') && method === 'GET') {
        return Promise.resolve(jsonResponse(currentList));
      }
      if (url === '/api/badgeowners' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const created: Badgeowner = {
          id: 99,
          user_id: 199,
          email: String(body['email']),
          first_name: String(body['first_name']),
          last_name: String(body['last_name']),
          phone: (body['phone'] as string | null) ?? null,
          company_id: Number(body['company_id'] ?? user.company_id ?? 1),
          company_name: 'CloudNova NV',
          is_active: 1,
          badge_code: String(body['badge_code']),
          badge_type: body['badge_type'] as 'permanent' | 'temporary',
          status: body['status'] as 'active' | 'suspended' | 'revoked' | 'expired',
          valid_from: String(body['valid_from']),
          valid_until: String(body['valid_until']),
          emergency_contact_name: (body['emergency_contact_name'] as string | null) ?? null,
          emergency_contact_phone: (body['emergency_contact_phone'] as string | null) ?? null,
          serverroom_ids: (body['serverroom_ids'] as number[]) ?? [],
          serverrooms: SERVERROOMS.filter((r) =>
            ((body['serverroom_ids'] as number[]) ?? []).includes(r.id),
          ),
        };
        currentList = [created, ...currentList];
        return Promise.resolve(jsonResponse(created, 201));
      }
      if (url.startsWith('/api/badgeowners/') && method === 'PATCH') {
        const id = Number(url.split('/').pop());
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        currentList = currentList.map((item) =>
          item.id === id ? ({ ...item, ...body } as Badgeowner) : item,
        );
        return Promise.resolve(jsonResponse(currentList.find((item) => item.id === id)));
      }
      return Promise.resolve(jsonResponse({ error: 'Not found' }, 404));
    });
  }

  async function setupComponentForRole(role: RoleName, companyId: number | null = null) {
    const user = makeAuthUser(role, companyId);
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'test-token');
    const fetchMock = mockApiForRole(user);
    globalThis.fetch = fetchMock as typeof fetch;

    await TestBed.configureTestingModule({
      imports: [BadgeownersComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const auth = TestBed.inject(AuthService);
    await auth.refreshMe();

    const fixture = TestBed.createComponent(BadgeownersComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    return { fixture, fetchMock };
  }

  it('renders full controls for superadmin and submits new badgeowner via Signal Forms', async () => {
    const { fixture, fetchMock } = await setupComponentForRole('superadmin');
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain('Jan Peeters');
    expect(el.textContent).toContain('BADGE-CN-001');
    expect(el.querySelector('#filter-company')).not.toBeNull();

    const createBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Nieuwe badgehouder'),
    )!;
    createBtn.click();
    fixture.detectChanges();

    // Empty submit triggers Dutch validation errors, including required valid_until on permanent badges.
    const formEl = el.querySelector('form')!;
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Voornaam is verplicht.');
    expect(el.textContent).toContain('Einddatum (geldig tot) is altijd verplicht.');

    // Fill valid fields and pick a grouped serverroom checkbox.
    const setInput = (selector: string, value: string) => {
      const input = el.querySelector(selector) as HTMLInputElement | HTMLSelectElement;
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    };

    setInput('#bo-first-name', 'Sofie');
    setInput('#bo-last-name', 'Maes');
    setInput('#bo-email', 'sofie.maes@cloudnova.be');
    setInput('#bo-phone', '+32475112233');
    setInput('#bo-password', 'Geheim123!');
    setInput('#bo-company', '1');
    setInput('#bo-badge-code', 'BADGE-CN-099');
    setInput('#bo-valid-until', '2027-12-31T18:00');
    setInput('#bo-emergency-name', 'Karel Maes');
    setInput('#bo-emergency-phone', '+32475998877');
    fixture.detectChanges();

    // Serverroom grouped under DC Brussel 1 > Zaal Noord > Kooi A1 should be visible.
    expect(el.textContent).toContain('DC Brussel 1');
    expect(el.textContent).toContain('Zaal Noord');
    const roomCheckbox = el.querySelector('#room-check-10') as HTMLInputElement;
    expect(roomCheckbox).not.toBeNull();
    roomCheckbox.click();
    fixture.detectChanges();

    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/badgeowners' && init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    const sentPayload = JSON.parse(String(postCall![1]?.body)) as Record<string, unknown>;
    expect(sentPayload['badge_code']).toBe('BADGE-CN-099');
    expect(sentPayload['emergency_contact_name']).toBe('Karel Maes');
    expect(sentPayload['emergency_contact_phone']).toBe('+32475998877');
    expect(sentPayload['serverroom_ids']).toEqual([10]);
  });

  it('shows immediate actionable errors for invalid badge_code, names, and phone numbers', async () => {
    const { fixture } = await setupComponentForRole('superadmin');
    const el = fixture.nativeElement as HTMLElement;

    const createBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Nieuwe badgehouder'),
    )!;
    createBtn.click();
    fixture.detectChanges();

    const setInput = (selector: string, value: string) => {
      const input = el.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    setInput('#bo-badge-code', 'badge-12-9');
    setInput('#bo-first-name', 'Sofie2');
    setInput('#bo-phone', 'abc');
    setInput('#bo-emergency-name', 'Marie9');
    setInput('#bo-emergency-phone', 'bel-mij');
    fixture.detectChanges();

    expect(el.textContent).toContain('Badgecode moet beginnen met hoofdletters "BADGE-"');
    expect(el.textContent).toContain('Voornaam mag geen cijfers bevatten.');
    expect(el.textContent).toContain('Telefoonnummer mag geen letters bevatten.');
    expect(el.textContent).toContain('Naam noodcontact mag geen cijfers bevatten.');
  });

  it('hides company selector and scopes rooms for client role', async () => {
    const { fixture } = await setupComponentForRole('client', 1);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('#filter-company')).toBeNull();

    const createBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Nieuwe badgehouder'),
    )!;
    createBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('#bo-company')).toBeNull();
    expect(el.querySelector('#room-check-10')).not.toBeNull();
    expect(el.querySelector('#room-check-11')).toBeNull();
  });

  it('enforces strictly read-only UI for security role while allowing inspection', async () => {
    const { fixture } = await setupComponentForRole('security');
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).not.toContain('Nieuwe badgehouder');
    expect(el.textContent).not.toContain('Bewerken');
    expect(el.textContent).not.toContain('Verwijderen');
    expect(el.querySelector('.dc-status-select')).toBeNull();

    const detailsBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Details'),
    )!;
    detailsBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Toegewezen serverruimtes (1)');
    expect(el.textContent).toContain('Kooi A1');
    expect(el.textContent).toContain('Noodcontact (naam)');
    expect(el.textContent).toContain('Marie Peeters');
    expect(el.textContent).toContain('Noodcontact (telefoon)');
    expect(el.textContent).toContain('+32470998877');
  });
});
