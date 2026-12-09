// Manages signal-based state and API calls for badgeowners, reference companies/rooms, and self-service profile updates.
import { Service, signal } from '@angular/core';
import { ApiError, apiRequest } from './api';
import {
  AuthUser,
  BadgeStatus,
  BadgeType,
  Badgeowner,
  Company,
  Serverroom,
} from './models';

/** Query filters supported by `GET /badgeowners`. */
export interface BadgeownerFilters {
  company_id?: number | string | null;
  status?: BadgeStatus | '' | null;
  badge_type?: BadgeType | '' | null;
  search?: string | null;
}

/** Request body for `POST /badgeowners`. */
export interface CreateBadgeownerPayload {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  company_id?: number;
  badge_code: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  valid_from: string;
  valid_until: string;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  serverroom_ids: number[];
}

/** Request body for `PATCH /badgeowners/:id`. */
export interface UpdateBadgeownerPayload {
  email?: string;
  password?: string;
  first_name?: string;
  last_name?: string;
  phone?: string | null;
  company_id?: number;
  is_active?: boolean | number;
  badge_code?: string;
  badge_type?: BadgeType;
  status?: BadgeStatus;
  valid_from?: string;
  valid_until?: string;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  serverroom_ids?: number[];
}

/** Request body for `PATCH /profile`. */
export interface UpdateProfilePayload {
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
}

/** Request body for `PATCH /profile/password`. */
export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

/** Optional behavior flags for background polling refreshes. */
export interface LoadOptions {
  /** Skip flipping `loading` to true so background polling does not flicker UI spinners. */
  quiet?: boolean;
}

/**
 * Signal-based domain service managing badgeowners, tenant reference data,
 * and self-service profile updates without RxJS or HttpClient.
 */
@Service()
export class BadgeownerService {
  private readonly _badgeowners = signal<Badgeowner[]>([]);
  private readonly _companies = signal<Company[]>([]);
  private readonly _serverrooms = signal<Serverroom[]>([]);
  private readonly _profile = signal<AuthUser | null>(null);
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);
  private readonly _lastUpdatedAt = signal<Date | null>(null);

  /** Remember active filters so mutations and quiet refreshes preserve the current view. */
  private lastFilters: BadgeownerFilters = {};

  readonly badgeowners = this._badgeowners.asReadonly();
  readonly companies = this._companies.asReadonly();
  readonly serverrooms = this._serverrooms.asReadonly();
  readonly profile = this._profile.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly lastUpdatedAt = this._lastUpdatedAt.asReadonly();

  /** Fetches badgeowners matching optional role-scoped query filters. */
  async loadBadgeowners(
    filters: BadgeownerFilters = this.lastFilters,
    options: LoadOptions = {},
  ): Promise<Badgeowner[]> {
    this.lastFilters = { ...filters };

    if (!options.quiet) {
      this._loading.set(true);
    }
    this._error.set(null);

    try {
      const query = buildBadgeownerQuery(filters);
      const data = await apiRequest<Badgeowner[]>(`/badgeowners${query}`);
      this._badgeowners.set(data);
      this._lastUpdatedAt.set(new Date());
      return data;
    } catch (err) {
      this._error.set(extractReadableError(err, 'Kan badgehouders niet ophalen.'));
      throw err;
    } finally {
      if (!options.quiet) {
        this._loading.set(false);
      }
    }
  }

  /** Fetches accessible companies and serverrooms used for filters and room assignment. */
  async loadReferenceData(options: LoadOptions = {}): Promise<void> {
    if (!options.quiet) {
      this._error.set(null);
    }

    try {
      const [companies, serverrooms] = await Promise.all([
        apiRequest<Company[]>('/companies'),
        apiRequest<Serverroom[]>('/serverrooms'),
      ]);
      this._companies.set(companies);
      this._serverrooms.set(serverrooms);
      this._lastUpdatedAt.set(new Date());
    } catch (err) {
      this._error.set(extractReadableError(err, 'Kan referentiegegevens niet ophalen.'));
      throw err;
    }
  }

  /** Creates a badgeowner and immediately syncs local signal state + server list. */
  async createBadgeowner(payload: CreateBadgeownerPayload): Promise<Badgeowner> {
    this._error.set(null);
    const created = await apiRequest<Badgeowner>('/badgeowners', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    // Update immediately for instant UI responsiveness, then refresh against active filters.
    this._badgeowners.update((items) => [created, ...items]);
    this._lastUpdatedAt.set(new Date());
    await this.loadBadgeowners(this.lastFilters, { quiet: true });
    return created;
  }

  /** Updates a badgeowner (including status toggles or room assignments) and refreshes state. */
  async updateBadgeowner(id: number, payload: UpdateBadgeownerPayload): Promise<Badgeowner> {
    this._error.set(null);
    const updated = await apiRequest<Badgeowner>(`/badgeowners/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });

    this._badgeowners.update((items) => items.map((item) => (item.id === id ? updated : item)));
    this._lastUpdatedAt.set(new Date());
    await this.loadBadgeowners(this.lastFilters, { quiet: true });
    return updated;
  }

  /** Deletes a badgeowner account and refreshes the list from the server. */
  async deleteBadgeowner(id: number): Promise<void> {
    this._error.set(null);
    await apiRequest<void>(`/badgeowners/${id}`, {
      method: 'DELETE',
    });

    this._badgeowners.update((items) => items.filter((item) => item.id !== id));
    this._lastUpdatedAt.set(new Date());
    await this.loadBadgeowners(this.lastFilters, { quiet: true });
  }

  /** Fetches the authenticated user's profile and live badge/room details via `GET /profile`. */
  async loadMyProfile(options: LoadOptions = {}): Promise<AuthUser> {
    if (!options.quiet) {
      this._loading.set(true);
    }
    this._error.set(null);

    try {
      const profile = await apiRequest<AuthUser>('/profile');
      this._profile.set(profile);
      this._lastUpdatedAt.set(new Date());
      return profile;
    } catch (err) {
      this._error.set(extractReadableError(err, 'Kan profielgegevens niet ophalen.'));
      throw err;
    } finally {
      if (!options.quiet) {
        this._loading.set(false);
      }
    }
  }

  /** Updates the authenticated user's own contact fields via `PATCH /profile`. */
  async updateMyProfile(payload: UpdateProfilePayload): Promise<AuthUser> {
    this._error.set(null);
    const updated = await apiRequest<AuthUser>('/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });

    this._profile.set(updated);
    this._lastUpdatedAt.set(new Date());
    return updated;
  }

  /** Updates the authenticated user's password via `PATCH /profile/password`. */
  async changeMyPassword(payload: ChangePasswordPayload): Promise<{ message: string }> {
    this._error.set(null);
    return apiRequest<{ message: string }>('/profile/password', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }
}

function buildBadgeownerQuery(filters: BadgeownerFilters): string {
  const params = new URLSearchParams();

  if (filters.company_id !== undefined && filters.company_id !== null && `${filters.company_id}` !== '') {
    params.set('company_id', String(filters.company_id));
  }
  if (filters.status) {
    params.set('status', filters.status);
  }
  if (filters.badge_type) {
    params.set('badge_type', filters.badge_type);
  }
  if (filters.search && filters.search.trim().length > 0) {
    params.set('search', filters.search.trim());
  }

  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

function extractReadableError(err: unknown, fallback: string): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}
