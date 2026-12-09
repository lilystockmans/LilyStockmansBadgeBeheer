// Tests BadgeownerService filtered loading, reference data fetching, CRUD syncing, and profile API calls.
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadgeownerService } from './badgeowner.service';
import { AuthUser, Badgeowner, Company, Serverroom } from './models';

const MOCK_COMPANY: Company = {
  id: 1,
  name: 'CloudNova NV',
  contact_email: 'noc@cloudnova.be',
};

const MOCK_ROOM: Serverroom = {
  id: 10,
  name: 'Kooi A1',
  company_id: 1,
  hall_id: 2,
  company_name: 'CloudNova NV',
  hall_name: 'Zaal Noord',
  datacenter_id: 1,
  datacenter_name: 'DC Brussel 1',
};

const MOCK_BADGEOWNER: Badgeowner = {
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
  serverrooms: [MOCK_ROOM],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('BadgeownerService', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('loads badgeowners with query filters and updates signals', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([MOCK_BADGEOWNER]));
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(BadgeownerService);
    const result = await service.loadBadgeowners({
      company_id: 1,
      status: 'active',
      badge_type: 'permanent',
      search: 'Peeters',
    });

    expect(result).toEqual([MOCK_BADGEOWNER]);
    expect(service.badgeowners()).toEqual([MOCK_BADGEOWNER]);
    expect(service.loading()).toBe(false);
    expect(service.error()).toBeNull();
    expect(service.lastUpdatedAt()).toBeInstanceOf(Date);

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      '/api/badgeowners?company_id=1&status=active&badge_type=permanent&search=Peeters',
    );
  });

  it('loads reference companies and serverrooms in parallel', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/companies') {
        return Promise.resolve(jsonResponse([MOCK_COMPANY]));
      }
      if (url === '/api/serverrooms') {
        return Promise.resolve(jsonResponse([MOCK_ROOM]));
      }
      return Promise.resolve(jsonResponse({ error: 'Not found' }, 404));
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(BadgeownerService);
    await service.loadReferenceData();

    expect(service.companies()).toEqual([MOCK_COMPANY]);
    expect(service.serverrooms()).toEqual([MOCK_ROOM]);
    expect(service.error()).toBeNull();
  });

  it('creates, updates, and deletes badgeowners while syncing state with server', async () => {
    let serverList: Badgeowner[] = [];

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/badgeowners') && method === 'GET') {
        return Promise.resolve(jsonResponse(serverList));
      }
      if (url === '/api/badgeowners' && method === 'POST') {
        serverList = [MOCK_BADGEOWNER];
        return Promise.resolve(jsonResponse(MOCK_BADGEOWNER, 201));
      }
      if (url === '/api/badgeowners/5' && method === 'PATCH') {
        const updated: Badgeowner = { ...MOCK_BADGEOWNER, status: 'suspended' };
        serverList = [updated];
        return Promise.resolve(jsonResponse(updated));
      }
      if (url === '/api/badgeowners/5' && method === 'DELETE') {
        serverList = [];
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(jsonResponse({ error: 'Unexpected call' }, 500));
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(BadgeownerService);

    await service.createBadgeowner({
      email: 'jan.peeters@cloudnova.be',
      password: 'Password123!',
      first_name: 'Jan',
      last_name: 'Peeters',
      phone: '+32470112233',
      company_id: 1,
      badge_code: 'BADGE-CN-001',
      badge_type: 'permanent',
      status: 'active',
      valid_from: '2026-01-01T08:00:00.000Z',
      valid_until: '2027-01-01T08:00:00.000Z',
      emergency_contact_name: 'Marie Peeters',
      emergency_contact_phone: '+32470998877',
      serverroom_ids: [10],
    });
    expect(service.badgeowners()).toEqual([MOCK_BADGEOWNER]);

    await service.updateBadgeowner(5, { status: 'suspended' });
    expect(service.badgeowners()[0].status).toBe('suspended');

    await service.deleteBadgeowner(5);
    expect(service.badgeowners()).toEqual([]);
  });

  it('loads and updates authenticated user profile via /profile', async () => {
    const profile: AuthUser = {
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
        serverrooms: [MOCK_ROOM],
      },
    };
    const updatedProfile: AuthUser = { ...profile, phone: '+32470000000' };

    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PATCH') {
        return Promise.resolve(jsonResponse(updatedProfile));
      }
      return Promise.resolve(jsonResponse(profile));
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(BadgeownerService);
    const loaded = await service.loadMyProfile();
    expect(loaded).toEqual(profile);
    expect(service.profile()).toEqual(profile);

    const updated = await service.updateMyProfile({
      first_name: 'Jan',
      last_name: 'Peeters',
      email: 'jan.peeters@cloudnova.be',
      phone: '+32470000000',
      emergency_contact_name: 'Marie Peeters',
      emergency_contact_phone: '+32470998877',
    });
    expect(updated.phone).toBe('+32470000000');
    expect(service.profile()?.phone).toBe('+32470000000');
  });

  it('changes authenticated user password via PATCH /profile/password', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ message: 'Wachtwoord succesvol gewijzigd' }));
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(BadgeownerService);
    const result = await service.changeMyPassword({
      current_password: 'OldPassword123!',
      new_password: 'NewPassword123!',
      confirm_password: 'NewPassword123!',
    });

    expect(result).toEqual({ message: 'Wachtwoord succesvol gewijzigd' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/profile/password');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({
      current_password: 'OldPassword123!',
      new_password: 'NewPassword123!',
      confirm_password: 'NewPassword123!',
    });
  });

  it('captures readable error messages when loading fails', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: 'Geen toegang tot badgehouders' }, 403)) as typeof fetch;

    const service = TestBed.inject(BadgeownerService);
    await expect(service.loadBadgeowners()).rejects.toThrow('Geen toegang tot badgehouders');
    expect(service.error()).toBe('Geen toegang tot badgehouders');
    expect(service.loading()).toBe(false);
  });
});
