// Tests apiRequest URL normalization, JWT header attachment, 204 handling, and 401 session cleanup behavior.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  TOKEN_STORAGE_KEY,
  apiRequest,
  registerUnauthorizedHandler,
} from './api';

describe('apiRequest', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.clear();
    registerUnauthorizedHandler(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sessionStorage.clear();
    registerUnauthorizedHandler(null);
    vi.restoreAllMocks();
  });

  it('prepends /api, sets JSON headers, and attaches Bearer token from sessionStorage', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'jwt-123');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await apiRequest<{ ok: boolean }>('/health');

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/health');
    const headers = init.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer jwt-123');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('returns undefined on 204 No Content', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 })) as typeof fetch;

    const result = await apiRequest<void>('/badgeowners/1', { method: 'DELETE' });

    expect(result).toBeUndefined();
  });

  it('throws ApiError and clears session on 401 for protected endpoints', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'expired-jwt');
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Sessie verlopen' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Sessie verlopen',
    });
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not invoke unauthorized handler on 401 from /auth/login', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, 'existing-jwt');
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Ongeldige inloggegevens' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    await expect(
      apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.be', password: 'wrong' }),
      }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe('existing-jwt');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
