// Tests AccessLogsComponent summary counters, status/serverroom filter reloads, and 3-second live polling.
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../../core/api';
import { AccessLog, Serverroom } from '../../core/models';
import { AccessLogsComponent } from './access-logs.component';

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

const INITIAL_LOGS: AccessLog[] = [
  {
    id: 101,
    badgeowner_id: 5,
    badge_code_scanned: 'CNV-001',
    serverroom_id: 3,
    granted: 1,
    reason: 'Toegang verleend',
    scanned_at: '2026-12-09T09:10:00.000Z',
    badgeowner_first_name: 'Jan',
    badgeowner_last_name: 'Peeters',
    badgeowner_email: 'jan.peeters@cloudnova.be',
    serverroom_name: 'Kooi A1',
    hall_name: 'Zaal A',
    datacenter_name: 'DC Brussel Noord',
    company_name: 'CloudNova NV',
  },
  {
    id: 102,
    badgeowner_id: null,
    badge_code_scanned: 'UNKNOWN-999',
    serverroom_id: 3,
    granted: 0,
    reason: 'Onbekende badgecode',
    scanned_at: '2026-12-09T09:11:00.000Z',
    badgeowner_first_name: null,
    badgeowner_last_name: null,
    badgeowner_email: null,
    serverroom_name: 'Kooi A1',
    hall_name: 'Zaal A',
    datacenter_name: 'DC Brussel Noord',
    company_name: null,
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AccessLogsComponent', () => {
  const originalFetch = globalThis.fetch;
  const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

  beforeEach(async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'test-jwt');

    await TestBed.configureTestingModule({
      imports: [AccessLogsComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalVisibility) {
      Object.defineProperty(document, 'visibilityState', originalVisibility);
    }
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders access logs and live summary counts', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/serverrooms') {
        return jsonResponse(SERVERROOMS);
      }
      if (url.startsWith('/api/access-logs')) {
        return jsonResponse(INITIAL_LOGS);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const fixture = TestBed.createComponent(AccessLogsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="logs-total-count"]')?.textContent?.trim()).toBe('2');
    expect(el.querySelector('[data-testid="logs-granted-count"]')?.textContent?.trim()).toBe('1');
    expect(el.querySelector('[data-testid="logs-denied-count"]')?.textContent?.trim()).toBe('1');
    expect(el.textContent).toContain('Jan Peeters');
    expect(el.textContent).toContain('Onbekende badge');
    expect(el.textContent).toContain('CNV-001');
  });

  it('reloads logs when status or serverroom filters change', async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url === '/api/serverrooms') {
        return jsonResponse(SERVERROOMS);
      }
      if (url.includes('granted=0')) {
        return jsonResponse([INITIAL_LOGS[1]]);
      }
      return jsonResponse(INITIAL_LOGS);
    }) as typeof fetch;

    const fixture = TestBed.createComponent(AccessLogsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const statusSelect = el.querySelector('#logs-status-filter') as HTMLSelectElement;
    statusSelect.value = '0';
    statusSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();

    const roomSelect = el.querySelector('#logs-serverroom-filter') as HTMLSelectElement;
    roomSelect.value = '3';
    roomSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(requestedUrls).toContain('/api/access-logs?granted=0');
    expect(requestedUrls).toContain('/api/access-logs?granted=0&serverroom_id=3');
    expect(el.querySelector('[data-testid="logs-denied-count"]')?.textContent?.trim()).toBe('1');
    expect(el.textContent).toContain('UNKNOWN-999');
  });

  it('polls every 3 seconds when tab is visible so new scans appear automatically', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let callCount = 0;
    const newScan: AccessLog = {
      ...INITIAL_LOGS[0],
      id: 103,
      badge_code_scanned: 'CNV-NEW',
    };

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/serverrooms') {
        return jsonResponse(SERVERROOMS);
      }
      if (url.startsWith('/api/access-logs')) {
        callCount += 1;
        return jsonResponse(callCount > 1 ? [newScan, ...INITIAL_LOGS] : INITIAL_LOGS);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const fixture = TestBed.createComponent(AccessLogsComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('CNV-NEW');

    await vi.advanceTimersByTimeAsync(3100);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('CNV-NEW');
  });
});
