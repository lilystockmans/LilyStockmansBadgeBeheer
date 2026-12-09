// Wraps browser fetch calls to the /api proxy with automatic JWT injection, JSON parsing, and 401 session cleanup.

/**
 * Shared key used to store the session JWT exclusively in `sessionStorage`
 * so credentials never persist across browser restarts.
 */
export const TOKEN_STORAGE_KEY = 'dc_badge_token';

/** Typed HTTP error thrown when the backend responds with a non-2xx status. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Callback hook registered by `AuthService` so any 401 response clears reactive
 * auth signals in addition to clearing `sessionStorage`, avoiding circular imports.
 */
let unauthorizedHandler: (() => void) | null = null;

/** Register a handler invoked whenever a protected endpoint returns HTTP 401. */
export function registerUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * Executes a `fetch` call against the `/api` proxy, attaching the JWT from
 * `sessionStorage` and normalizing JSON parsing, 204 responses, and 401 cleanups.
 */
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  // Ensure callers can pass either '/auth/me' or 'auth/me' consistently.
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(options.headers);

  // Only default to JSON when the caller is not sending multipart FormData.
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Attach the short-lived session JWT when available.
  const token = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`/api${normalizedPath}`, {
    ...options,
    headers,
  });

  // Auto-clear expired/invalid sessions on 401, except during login attempts where 401 means bad credentials.
  const isLoginEndpoint = normalizedPath === '/auth/login' || normalizedPath.startsWith('/auth/login?');
  if (response.status === 401 && !isLoginEndpoint) {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    const errorMessage = await extractErrorMessage(response);
    throw new ApiError(response.status, errorMessage);
  }

  // 204 No Content has no response body to parse.
  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: string; message?: string };
    if (typeof payload.error === 'string' && payload.error.trim().length > 0) {
      return payload.error;
    }
    if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
      return payload.message;
    }
  } catch {
    // Non-JSON error bodies fall back to HTTP status text below.
  }
  return response.statusText || `HTTP-fout ${response.status}`;
}
