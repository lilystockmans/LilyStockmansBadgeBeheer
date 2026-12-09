// Tests ClientsComponent search/role filtering, NOC admin role restrictions, user creation, and delete confirmation.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { AuthUser, Company, RoleName, UserAccount } from '../../core/models';
import { ClientsComponent } from './clients.component';

const SUPERADMIN: AuthUser = {
  id: 1,
  email: 'admin@dcbadge.be',
  first_name: 'Admin',
  last_name: 'Beheer',
  phone: null,
  role: 'superadmin',
  company_id: null,
  company_name: null,
};

const NOC_ADMIN: AuthUser = {
  id: 2,
  email: 'noc@dcbadge.be',
  first_name: 'Niels',
  last_name: 'NOC',
  phone: null,
  role: 'noc_admin',
  company_id: null,
  company_name: null,
};

const COMPANIES: Company[] = [
  { id: 1, name: 'CloudNova NV', contact_email: 'beheer@cloudnova.be' },
  { id: 2, name: 'DataVault BV', contact_email: 'info@datavault.be' },
];

const USERS: UserAccount[] = [
  {
    id: 1,
    email: 'admin@dcbadge.be',
    first_name: 'Admin',
    last_name: 'Beheer',
    phone: null,
    role_id: 1,
    role: 'superadmin',
    company_id: null,
    company_name: null,
    is_active: 1,
  },
  {
    id: 4,
    email: 'client@cloudnova.be',
    first_name: 'Claire',
    last_name: 'De Vries',
    phone: '+32 2 555 0100',
    role_id: 4,
    role: 'client',
    company_id: 1,
    company_name: 'CloudNova NV',
    is_active: 1,
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ClientsComponent', () => {
  const originalFetch = globalThis.fetch;
  let mockUserSignal = signal<AuthUser | null>(SUPERADMIN);
  let mockRoleSignal = signal<RoleName | null>('superadmin');

  beforeEach(async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'test-jwt');
    mockUserSignal = signal<AuthUser | null>(SUPERADMIN);
    mockRoleSignal = signal<RoleName | null>('superadmin');

    await TestBed.configureTestingModule({
      imports: [ClientsComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: mockUserSignal.asReadonly(),
            role: mockRoleSignal.asReadonly(),
          },
        },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  function mockInitialFetch(extraHandler?: (url: string, init?: RequestInit) => Response | null): void {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (extraHandler) {
        const custom = extraHandler(url, init);
        if (custom) {
          return custom;
        }
      }
      if (url === '/api/users') {
        return jsonResponse(USERS);
      }
      if (url === '/api/companies') {
        return jsonResponse(COMPANIES);
      }
      if (url === '/api/roles') {
        return jsonResponse({
          roles: [
            { id: 1, name: 'superadmin' },
            { id: 2, name: 'noc_admin' },
            { id: 3, name: 'security' },
            { id: 4, name: 'client' },
            { id: 5, name: 'badgeowner' },
          ],
          access_levels: [],
        });
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;
  }

  it('renders users table and supports search and role filtering for superadmin', async () => {
    mockInitialFetch();

    const fixture = TestBed.createComponent(ClientsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Claire De Vries');
    expect(el.textContent).toContain('CloudNova NV');
    expect(el.querySelector('#clients-role-filter')).not.toBeNull();

    const searchInput = el.querySelector('#clients-search') as HTMLInputElement;
    searchInput.value = 'claire';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.textContent).toContain('Claire De Vries');
    expect(el.textContent).not.toContain('admin@dcbadge.be');
  });

  it('hides role filter and locks role to client for noc_admin', async () => {
    mockUserSignal.set(NOC_ADMIN);
    mockRoleSignal.set('noc_admin');
    mockInitialFetch();

    const fixture = TestBed.createComponent(ClientsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#clients-role-filter')).toBeNull();

    const createBtn = Array.from(el.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Nieuwe gebruiker'),
    )!;
    createBtn.click();
    fixture.detectChanges();

    const roleSelect = el.querySelector('#user-role') as HTMLSelectElement;
    expect(roleSelect.disabled).toBe(true);
    expect(roleSelect.value).toBe('client');
  });

  it('validates and creates a new client user via Signal Forms', async () => {
    const createdUser: UserAccount = {
      id: 12,
      email: 'sofie@datavault.be',
      first_name: 'Sofie',
      last_name: 'Vermeulen',
      phone: null,
      role_id: 4,
      role: 'client',
      company_id: 2,
      company_name: 'DataVault BV',
      is_active: 1,
    };

    mockInitialFetch((url, init) => {
      if (url === '/api/users' && init?.method === 'POST') {
        return jsonResponse(createdUser, 201);
      }
      return null;
    });

    const fixture = TestBed.createComponent(ClientsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const createBtn = Array.from(el.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Nieuwe gebruiker'),
    )!;
    createBtn.click();
    fixture.detectChanges();

    // Empty submit triggers Dutch validation feedback.
    const formEl = el.querySelector('form')!;
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Voornaam is verplicht.');

    // Fill valid fields and submit.
    const setInput = (selector: string, value: string): void => {
      const input = el.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    // Immediate name & phone validation feedback via dirty().
    setInput('#user-first-name', 'Sofie3');
    setInput('#user-last-name', 'Vermeulen9');
    setInput('#user-phone', 'bel-000');
    fixture.detectChanges();
    expect(el.textContent).toContain('Voornaam mag geen cijfers bevatten.');
    expect(el.textContent).toContain('Achternaam mag geen cijfers bevatten.');
    expect(el.textContent).toContain('Telefoonnummer mag geen letters bevatten.');

    setInput('#user-first-name', 'Sofie');
    setInput('#user-last-name', 'Vermeulen');
    setInput('#user-email', 'sofie@datavault.be');
    setInput('#user-phone', '');
    setInput('#user-password', 'Geheim123!');

    const roleSelect = el.querySelector('#user-role') as HTMLSelectElement;
    roleSelect.value = 'client';
    roleSelect.dispatchEvent(new Event('input'));
    roleSelect.dispatchEvent(new Event('change'));

    const companySelect = el.querySelector('#user-company') as HTMLSelectElement;
    companySelect.value = '2';
    companySelect.dispatchEvent(new Event('input'));
    companySelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('Sofie Vermeulen');
    expect(el.textContent).toContain('DataVault BV');
  });

  it('requires confirmation before deleting a user', async () => {
    let deleteCalled = false;
    mockInitialFetch((url, init) => {
      if (url === '/api/users/4' && init?.method === 'DELETE') {
        deleteCalled = true;
        return new Response(null, { status: 204 });
      }
      return null;
    });

    const fixture = TestBed.createComponent(ClientsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const deleteButtons = Array.from(el.querySelectorAll('tbody button')).filter((btn) =>
      btn.textContent?.includes('Verwijderen'),
    ) as HTMLButtonElement[];

    // Own account (row 0) cannot be deleted; row 1 (Claire) can.
    expect(deleteButtons[0].disabled).toBe(true);
    deleteButtons[1].click();
    fixture.detectChanges();

    expect(el.querySelector('[role="alertdialog"]')?.textContent).toContain('Claire De Vries');

    const confirmBtn = Array.from(
      el.querySelectorAll('[role="alertdialog"] button'),
    ).find((btn) => btn.textContent?.includes('Definitief verwijderen')) as HTMLButtonElement;
    confirmBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deleteCalled).toBe(true);
    expect(el.textContent).not.toContain('client@cloudnova.be');
  });

  it('edits an existing user without requiring a new password', async () => {
    let patchedBody: Record<string, unknown> | null = null;
    const updatedUser: UserAccount = {
      ...USERS[1],
      first_name: 'Clara',
      is_active: 0,
    };

    mockInitialFetch((url, init) => {
      if (url === '/api/users/4' && init?.method === 'PATCH') {
        patchedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse(updatedUser, 200);
      }
      return null;
    });

    const fixture = TestBed.createComponent(ClientsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const editButtons = Array.from(el.querySelectorAll('tbody button')).filter((btn) =>
      btn.textContent?.includes('Bewerken'),
    ) as HTMLButtonElement[];
    editButtons[1].click();
    fixture.detectChanges();

    const firstNameInput = el.querySelector('#user-first-name') as HTMLInputElement;
    firstNameInput.value = 'Clara';
    firstNameInput.dispatchEvent(new Event('input'));

    const activeCheckbox = el.querySelector('#user-is-active') as HTMLInputElement;
    activeCheckbox.checked = false;
    activeCheckbox.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(patchedBody).not.toBeNull();
    expect(patchedBody!['first_name']).toBe('Clara');
    expect(patchedBody!['password']).toBeUndefined();
    expect(patchedBody!['is_active']).toBe(false);
    expect(el.textContent).toContain('Clara De Vries');
    expect(el.textContent).toContain('Inactief');
  });
});
