// Tests AdminService signal state updates, quiet polling, and CRUD operations for users, roles, infrastructure, and access logs.
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminService } from './admin.service';
import { TOKEN_STORAGE_KEY } from './api';
import { AccessLog, Company, Datacenter, Hall, Serverroom, UserAccount } from './models';

const MOCK_USER: UserAccount = {
  id: 10,
  email: 'client@cloudnova.be',
  first_name: 'Claire',
  last_name: 'De Vries',
  phone: '+32 2 555 0100',
  role_id: 4,
  role: 'client',
  company_id: 1,
  company_name: 'CloudNova NV',
  is_active: 1,
};

const MOCK_COMPANY: Company = {
  id: 1,
  name: 'CloudNova NV',
  contact_email: 'beheer@cloudnova.be',
};

const MOCK_DATACENTER: Datacenter = {
  id: 1,
  name: 'DC Brussel Noord',
  street: 'Technologielaan',
  house_number: '45',
  postal_code: '1000',
  city: 'Brussel',
  country: 'België',
};

const MOCK_HALL: Hall = {
  id: 2,
  name: 'Zaal A',
  datacenter_id: 1,
  datacenter_name: 'DC Brussel Noord',
};

const MOCK_ROOM: Serverroom = {
  id: 3,
  name: 'Kooi A1',
  company_id: 1,
  hall_id: 2,
  company_name: 'CloudNova NV',
  hall_name: 'Zaal A',
  datacenter_id: 1,
  datacenter_name: 'DC Brussel Noord',
};

const MOCK_LOG: AccessLog = {
  id: 99,
  badgeowner_id: 5,
  badge_code_scanned: 'CNV-001',
  serverroom_id: 3,
  granted: 1,
  reason: 'Toegang verleend',
  scanned_at: '2026-12-09T09:00:00.000Z',
  badgeowner_first_name: 'Jan',
  badgeowner_last_name: 'Peeters',
  badgeowner_email: 'jan@cloudnova.be',
  serverroom_name: 'Kooi A1',
  hall_name: 'Zaal A',
  datacenter_name: 'DC Brussel Noord',
  company_name: 'CloudNova NV',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AdminService', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'test-jwt');
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('loads users and updates signal state and lastUpdatedAt', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse([MOCK_USER])) as typeof fetch;

    const service = TestBed.inject(AdminService);
    const result = await service.loadUsers({ role: 'client', search: 'claire' });

    expect(result).toEqual([MOCK_USER]);
    expect(service.users()).toEqual([MOCK_USER]);
    expect(service.loading()).toBe(false);
    expect(service.error()).toBe('');
    expect(service.lastUpdatedAt()).toBeInstanceOf(Date);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/users?role=client&search=claire',
      expect.any(Object),
    );
  });

  it('supports quiet polling loads without toggling loading flag', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse([MOCK_LOG])) as typeof fetch;

    const service = TestBed.inject(AdminService);
    await service.loadAccessLogs({ granted: '1', serverroom_id: 3 }, { quiet: true });

    expect(service.loading()).toBe(false);
    expect(service.accessLogs()).toEqual([MOCK_LOG]);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/access-logs?granted=1&serverroom_id=3',
      expect.any(Object),
    );
  });

  it('creates, updates, and deletes users cleanly', async () => {
    const updatedUser: UserAccount = { ...MOCK_USER, first_name: 'Clara', is_active: 0 };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(MOCK_USER, 201))
      .mockResolvedValueOnce(jsonResponse(updatedUser, 200))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(AdminService);
    await service.createUser({
      email: 'client@cloudnova.be',
      password: 'Password123!',
      first_name: 'Claire',
      last_name: 'De Vries',
      role: 'client',
      company_id: 1,
    });
    expect(service.users()).toEqual([MOCK_USER]);

    await service.updateUser(10, { first_name: 'Clara', is_active: false });
    expect(service.users()).toEqual([updatedUser]);

    await service.deleteUser(10);
    expect(service.users()).toEqual([]);
  });

  it('loads roles and infrastructure CRUD entities', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          roles: [{ id: 1, name: 'superadmin', access_levels: [] }],
          access_levels: [{ id: 1, code: 'users.manage', description: 'Gebruikers beheren' }],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(MOCK_COMPANY, 201))
      .mockResolvedValueOnce(jsonResponse(MOCK_DATACENTER, 201))
      .mockResolvedValueOnce(jsonResponse(MOCK_HALL, 201))
      .mockResolvedValueOnce(jsonResponse(MOCK_ROOM, 201));
    globalThis.fetch = fetchMock as typeof fetch;

    const service = TestBed.inject(AdminService);
    await service.loadRoles();
    await service.createCompany({ name: 'CloudNova NV', contact_email: 'beheer@cloudnova.be' });
    await service.createDatacenter({
      name: 'DC Brussel Noord',
      street: 'Technologielaan',
      house_number: '45',
      postal_code: '1000',
      city: 'Brussel',
      country: 'België',
    });
    await service.createHall({ name: 'Zaal A', datacenter_id: 1 });
    await service.createServerroom({ name: 'Kooi A1', company_id: 1, hall_id: 2 });

    expect(service.roles()).toHaveLength(1);
    expect(service.accessLevels()).toHaveLength(1);
    expect(service.companies()).toEqual([MOCK_COMPANY]);
    expect(service.datacenters()).toEqual([MOCK_DATACENTER]);
    expect(service.halls()).toEqual([MOCK_HALL]);
    expect(service.serverrooms()).toEqual([MOCK_ROOM]);
  });

  it('stores API error message in error signal and rethrows', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ error: 'Dit e-mailadres is al in gebruik' }, 409),
    ) as typeof fetch;

    const service = TestBed.inject(AdminService);
    await expect(
      service.createUser({
        email: 'dup@dcbadge.be',
        password: 'Password123!',
        first_name: 'Dup',
        last_name: 'User',
        role: 'client',
        company_id: 1,
      }),
    ).rejects.toThrow('Dit e-mailadres is al in gebruik');

    expect(service.error()).toBe('Dit e-mailadres is al in gebruik');
  });
});
