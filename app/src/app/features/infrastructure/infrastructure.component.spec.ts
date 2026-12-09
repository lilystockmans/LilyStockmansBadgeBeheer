// Tests InfrastructureComponent read-only hierarchy mode and superadmin CRUD workflows for companies, datacenters, halls, and serverrooms.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { AuthUser, Company, Datacenter, Hall, RoleName, Serverroom } from '../../core/models';
import { InfrastructureComponent } from './infrastructure.component';

const COMPANIES: Company[] = [
  { id: 1, name: 'CloudNova NV', contact_email: 'beheer@cloudnova.be' },
];

const DATACENTERS: Datacenter[] = [
  {
    id: 1,
    name: 'DC Brussel Noord',
    street: 'Vilvoordelaan',
    house_number: '12',
    postal_code: '1000',
    city: 'Brussel',
    country: 'België',
  },
];

const HALLS: Hall[] = [
  { id: 2, name: 'Zaal A', datacenter_id: 1, datacenter_name: 'DC Brussel Noord' },
];

const SERVERROOMS: Serverroom[] = [
  {
    id: 3,
    name: 'Kooi A1',
    company_id: 1,
    hall_id: 2,
    company_name: 'CloudNova NV',
    hall_name: 'Zaal A',
    datacenter_id: 1,
    datacenter_name: 'DC Brussel Noord',
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('InfrastructureComponent', () => {
  const originalFetch = globalThis.fetch;
  let mockRole = signal<RoleName | null>('superadmin');
  let mockUser = signal<AuthUser | null>({
    id: 1,
    email: 'admin@dcbadge.be',
    first_name: 'Admin',
    last_name: 'Beheer',
    phone: null,
    role: 'superadmin',
    company_id: null,
    company_name: null,
  });

  beforeEach(async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'test-jwt');
    mockRole = signal<RoleName | null>('superadmin');
    mockUser = signal<AuthUser | null>({
      id: 1,
      email: 'admin@dcbadge.be',
      first_name: 'Admin',
      last_name: 'Beheer',
      phone: null,
      role: 'superadmin',
      company_id: null,
      company_name: null,
    });

    await TestBed.configureTestingModule({
      imports: [InfrastructureComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: mockUser.asReadonly(),
            role: mockRole.asReadonly(),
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

  function mockFetch(extraHandler?: (url: string, init?: RequestInit) => Response | null): void {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (extraHandler) {
        const custom = extraHandler(url, init);
        if (custom) {
          return custom;
        }
      }
      if (url === '/api/companies') {
        return jsonResponse(COMPANIES);
      }
      if (url === '/api/datacenters') {
        return jsonResponse(DATACENTERS);
      }
      if (url === '/api/halls') {
        return jsonResponse(HALLS);
      }
      if (url === '/api/serverrooms') {
        return jsonResponse(SERVERROOMS);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;
  }

  it('shows read-only hierarchy view without edit/delete controls for noc_admin and security', async () => {
    mockRole.set('security');
    mockFetch();

    const fixture = TestBed.createComponent(InfrastructureComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Alleen lezen');
    expect(el.textContent).toContain('DC Brussel Noord');
    expect(el.textContent).toContain('Vilvoordelaan 12, 1000 Brussel, België');
    expect(el.textContent).toContain('Zaal A');
    expect(el.textContent).toContain('Kooi A1');
    expect(el.textContent).toContain('CloudNova NV');
    expect(el.querySelectorAll('form')).toHaveLength(0);

    // Switch to Bedrijven tab: still read-only, no edit/delete buttons.
    const companiesTab = Array.from(el.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes('Bedrijven'),
    ) as HTMLButtonElement;
    companiesTab.click();
    fixture.detectChanges();

    expect(el.querySelectorAll('form')).toHaveLength(0);
    expect(el.textContent).not.toContain('Bewerken');
    expect(el.textContent).not.toContain('Verwijderen');
  });

  it('allows superadmin to create a company and delete a serverroom with confirmation', async () => {
    const newCompany: Company = {
      id: 2,
      name: 'EdgeCore BV',
      contact_email: 'noc@edgecore.be',
    };
    let deletedRoomId: string | null = null;

    mockFetch((url, init) => {
      if (url === '/api/companies' && init?.method === 'POST') {
        return jsonResponse(newCompany, 201);
      }
      if (url === '/api/serverrooms/3' && init?.method === 'DELETE') {
        deletedRoomId = '3';
        return new Response(null, { status: 204 });
      }
      return null;
    });

    const fixture = TestBed.createComponent(InfrastructureComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const nameInput = el.querySelector('#company-name') as HTMLInputElement;
    const emailInput = el.querySelector('#company-email') as HTMLInputElement;
    nameInput.value = 'EdgeCore BV';
    nameInput.dispatchEvent(new Event('input'));
    emailInput.value = 'noc@edgecore.be';
    emailInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('EdgeCore BV');

    // Switch to Serverruimtes tab and delete Kooi A1.
    const roomsTab = Array.from(el.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes('Serverruimtes'),
    ) as HTMLButtonElement;
    roomsTab.click();
    fixture.detectChanges();

    const deleteBtn = Array.from(el.querySelectorAll('tbody button')).find((btn) =>
      btn.textContent?.includes('Verwijderen'),
    ) as HTMLButtonElement;
    deleteBtn.click();
    fixture.detectChanges();

    const confirmBtn = Array.from(
      el.querySelectorAll('[role="alertdialog"] button'),
    ).find((btn) => btn.textContent?.includes('Definitief verwijderen')) as HTMLButtonElement;
    confirmBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deletedRoomId).toBe('3');
  });

  it('allows superadmin to add a datacenter and hall via Signal Forms', async () => {
    const createdDc: Datacenter = {
      id: 9,
      name: 'DC Antwerpen',
      street: 'Havenlaan',
      house_number: '45A',
      postal_code: '2000',
      city: 'Antwerpen',
      country: 'België',
    };
    const createdHall: Hall = {
      id: 12,
      name: 'Zaal B',
      datacenter_id: 1,
      datacenter_name: 'DC Brussel Noord',
    };
    let postedDcPayload: Record<string, unknown> | null = null;

    mockFetch((url, init) => {
      if (url === '/api/datacenters' && init?.method === 'POST') {
        postedDcPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse(createdDc, 201);
      }
      if (url === '/api/halls' && init?.method === 'POST') {
        return jsonResponse(createdHall, 201);
      }
      return null;
    });

    const fixture = TestBed.createComponent(InfrastructureComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const dcTab = Array.from(el.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes('Datacenters'),
    ) as HTMLButtonElement;
    dcTab.click();
    fixture.detectChanges();

    const setInput = (selector: string, value: string): void => {
      const input = el.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    // Typing digits in city shows immediate validation feedback via dirty().
    setInput('#dc-city', 'Antwerpen2');
    fixture.detectChanges();
    expect(el.textContent).toContain('Stad mag geen cijfers bevatten.');

    setInput('#dc-name', 'DC Antwerpen');
    setInput('#dc-street', 'Havenlaan');
    setInput('#dc-house-number', '45A');
    setInput('#dc-postal-code', '2000');
    setInput('#dc-city', 'Antwerpen');
    setInput('#dc-country', 'België');
    fixture.detectChanges();

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('DC Antwerpen');
    expect(el.textContent).toContain('Havenlaan 45A, 2000 Antwerpen, België');
    expect(postedDcPayload).toEqual({
      name: 'DC Antwerpen',
      street: 'Havenlaan',
      house_number: '45A',
      postal_code: '2000',
      city: 'Antwerpen',
      country: 'België',
    });

    const hallsTab = Array.from(el.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes('Zalen'),
    ) as HTMLButtonElement;
    hallsTab.click();
    fixture.detectChanges();

    const hallName = el.querySelector('#hall-name') as HTMLInputElement;
    const hallDc = el.querySelector('#hall-datacenter') as HTMLSelectElement;
    hallName.value = 'Zaal B';
    hallName.dispatchEvent(new Event('input'));
    hallDc.value = '1';
    hallDc.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Zaal B');
  });
});
