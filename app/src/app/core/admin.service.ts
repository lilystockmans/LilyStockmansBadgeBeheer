// Manages signal-based CRUD state for users, roles, companies, datacenter infrastructure, and access logs.
import { Service, signal } from '@angular/core';
import { ApiError, apiRequest } from './api';
import {
  AccessLevel,
  AccessLog,
  Company,
  Datacenter,
  Hall,
  RoleInfo,
  RoleName,
  Serverroom,
  UserAccount,
} from './models';

export interface LoadOptions {
  /** Suppresses the global loading spinner during background smart-polling refreshes. */
  quiet?: boolean;
}

export interface UserFilters {
  role?: RoleName | '';
  company_id?: number | null;
  search?: string;
}

export interface CreateUserPayload {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  phone?: string | null;
  role: RoleName;
  company_id?: number | null;
  is_active?: boolean;
}

export interface UpdateUserPayload {
  email?: string;
  password?: string;
  first_name?: string;
  last_name?: string;
  phone?: string | null;
  role?: RoleName;
  company_id?: number | null;
  is_active?: boolean;
}

export interface CompanyPayload {
  name: string;
  contact_email?: string | null;
}

export interface DatacenterPayload {
  name: string;
  street: string;
  house_number: string;
  postal_code: string;
  city: string;
  country: string;
}

export interface HallPayload {
  name: string;
  datacenter_id: number;
}

export interface ServerroomPayload {
  name: string;
  company_id: number;
  hall_id: number;
}

export interface AccessLogFilters {
  granted?: '0' | '1' | '';
  serverroom_id?: number | null;
  limit?: number;
}

interface RolesResponse {
  roles: RoleInfo[];
  access_levels: AccessLevel[];
}

/**
 * Central admin & security data service managing users, roles, datacenter
 * infrastructure, and access-log audit streams via signals without RxJS.
 */
@Service()
export class AdminService {
  private readonly _users = signal<UserAccount[]>([]);
  private readonly _roles = signal<RoleInfo[]>([]);
  private readonly _accessLevels = signal<AccessLevel[]>([]);
  private readonly _companies = signal<Company[]>([]);
  private readonly _datacenters = signal<Datacenter[]>([]);
  private readonly _halls = signal<Hall[]>([]);
  private readonly _serverrooms = signal<Serverroom[]>([]);
  private readonly _accessLogs = signal<AccessLog[]>([]);
  private readonly _loading = signal(false);
  private readonly _error = signal('');
  private readonly _lastUpdatedAt = signal<Date | null>(null);

  /** Tracks concurrent non-quiet requests so parallel loads keep the spinner active until all finish. */
  private activeLoads = 0;

  readonly users = this._users.asReadonly();
  readonly roles = this._roles.asReadonly();
  readonly accessLevels = this._accessLevels.asReadonly();
  readonly companies = this._companies.asReadonly();
  readonly datacenters = this._datacenters.asReadonly();
  readonly halls = this._halls.asReadonly();
  readonly serverrooms = this._serverrooms.asReadonly();
  readonly accessLogs = this._accessLogs.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly lastUpdatedAt = this._lastUpdatedAt.asReadonly();

  clearError(): void {
    this._error.set('');
  }

  // ---------- Roles ----------

  async loadRoles(options?: LoadOptions): Promise<RoleInfo[]> {
    return this.runLoad(async () => {
      const response = await apiRequest<RolesResponse>('/roles');
      this._roles.set(response.roles);
      this._accessLevels.set(response.access_levels);
      return response.roles;
    }, options);
  }

  // ---------- Users ----------

  async loadUsers(filters?: UserFilters, options?: LoadOptions): Promise<UserAccount[]> {
    return this.runLoad(async () => {
      const qs = buildQueryString({
        role: filters?.role,
        company_id: filters?.company_id,
        search: filters?.search?.trim(),
      });
      const rows = await apiRequest<UserAccount[]>(`/users${qs}`);
      this._users.set(rows);
      return rows;
    }, options);
  }

  async createUser(payload: CreateUserPayload): Promise<UserAccount> {
    return this.runMutation(async () => {
      const created = await apiRequest<UserAccount>('/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      this._users.update((list) => [created, ...list]);
      return created;
    });
  }

  async updateUser(id: number, payload: UpdateUserPayload): Promise<UserAccount> {
    return this.runMutation(async () => {
      const updated = await apiRequest<UserAccount>(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      this._users.update((list) => list.map((item) => (item.id === id ? updated : item)));
      return updated;
    });
  }

  async deleteUser(id: number): Promise<void> {
    await this.runMutation(async () => {
      await apiRequest<void>(`/users/${id}`, { method: 'DELETE' });
      this._users.update((list) => list.filter((item) => item.id !== id));
    });
  }

  // ---------- Companies ----------

  async loadCompanies(options?: LoadOptions): Promise<Company[]> {
    return this.runLoad(async () => {
      const rows = await apiRequest<Company[]>('/companies');
      this._companies.set(rows);
      return rows;
    }, options);
  }

  async createCompany(payload: CompanyPayload): Promise<Company> {
    return this.runMutation(async () => {
      const created = await apiRequest<Company>('/companies', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      this._companies.update((list) => sortByName([...list, created]));
      return created;
    });
  }

  async updateCompany(id: number, payload: Partial<CompanyPayload>): Promise<Company> {
    return this.runMutation(async () => {
      const updated = await apiRequest<Company>(`/companies/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      this._companies.update((list) =>
        sortByName(list.map((item) => (item.id === id ? updated : item))),
      );
      return updated;
    });
  }

  async deleteCompany(id: number): Promise<void> {
    await this.runMutation(async () => {
      await apiRequest<void>(`/companies/${id}`, { method: 'DELETE' });
      this._companies.update((list) => list.filter((item) => item.id !== id));
    });
  }

  // ---------- Datacenters ----------

  async loadDatacenters(options?: LoadOptions): Promise<Datacenter[]> {
    return this.runLoad(async () => {
      const rows = await apiRequest<Datacenter[]>('/datacenters');
      this._datacenters.set(rows);
      return rows;
    }, options);
  }

  async createDatacenter(payload: DatacenterPayload): Promise<Datacenter> {
    return this.runMutation(async () => {
      const created = await apiRequest<Datacenter>('/datacenters', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      this._datacenters.update((list) => sortByName([...list, created]));
      return created;
    });
  }

  async updateDatacenter(id: number, payload: Partial<DatacenterPayload>): Promise<Datacenter> {
    return this.runMutation(async () => {
      const updated = await apiRequest<Datacenter>(`/datacenters/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      this._datacenters.update((list) =>
        sortByName(list.map((item) => (item.id === id ? updated : item))),
      );
      return updated;
    });
  }

  async deleteDatacenter(id: number): Promise<void> {
    await this.runMutation(async () => {
      await apiRequest<void>(`/datacenters/${id}`, { method: 'DELETE' });
      this._datacenters.update((list) => list.filter((item) => item.id !== id));
    });
  }

  // ---------- Halls ----------

  async loadHalls(datacenterId?: number | null, options?: LoadOptions): Promise<Hall[]> {
    return this.runLoad(async () => {
      const qs = buildQueryString({ datacenter_id: datacenterId });
      const rows = await apiRequest<Hall[]>(`/halls${qs}`);
      this._halls.set(rows);
      return rows;
    }, options);
  }

  async createHall(payload: HallPayload): Promise<Hall> {
    return this.runMutation(async () => {
      const created = await apiRequest<Hall>('/halls', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      this._halls.update((list) => sortByName([...list, created]));
      return created;
    });
  }

  async updateHall(id: number, payload: Partial<HallPayload>): Promise<Hall> {
    return this.runMutation(async () => {
      const updated = await apiRequest<Hall>(`/halls/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      this._halls.update((list) =>
        sortByName(list.map((item) => (item.id === id ? updated : item))),
      );
      return updated;
    });
  }

  async deleteHall(id: number): Promise<void> {
    await this.runMutation(async () => {
      await apiRequest<void>(`/halls/${id}`, { method: 'DELETE' });
      this._halls.update((list) => list.filter((item) => item.id !== id));
    });
  }

  // ---------- Serverrooms ----------

  async loadServerrooms(
    filters?: { company_id?: number | null; hall_id?: number | null; datacenter_id?: number | null },
    options?: LoadOptions,
  ): Promise<Serverroom[]> {
    return this.runLoad(async () => {
      const qs = buildQueryString({
        company_id: filters?.company_id,
        hall_id: filters?.hall_id,
        datacenter_id: filters?.datacenter_id,
      });
      const rows = await apiRequest<Serverroom[]>(`/serverrooms${qs}`);
      this._serverrooms.set(rows);
      return rows;
    }, options);
  }

  async createServerroom(payload: ServerroomPayload): Promise<Serverroom> {
    return this.runMutation(async () => {
      const created = await apiRequest<Serverroom>('/serverrooms', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      this._serverrooms.update((list) => sortByName([...list, created]));
      return created;
    });
  }

  async updateServerroom(id: number, payload: Partial<ServerroomPayload>): Promise<Serverroom> {
    return this.runMutation(async () => {
      const updated = await apiRequest<Serverroom>(`/serverrooms/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      this._serverrooms.update((list) =>
        sortByName(list.map((item) => (item.id === id ? updated : item))),
      );
      return updated;
    });
  }

  async deleteServerroom(id: number): Promise<void> {
    await this.runMutation(async () => {
      await apiRequest<void>(`/serverrooms/${id}`, { method: 'DELETE' });
      this._serverrooms.update((list) => list.filter((item) => item.id !== id));
    });
  }

  // ---------- Access Logs ----------

  async loadAccessLogs(filters?: AccessLogFilters, options?: LoadOptions): Promise<AccessLog[]> {
    return this.runLoad(async () => {
      const qs = buildQueryString({
        granted: filters?.granted,
        serverroom_id: filters?.serverroom_id,
        limit: filters?.limit,
      });
      const rows = await apiRequest<AccessLog[]>(`/access-logs${qs}`);
      this._accessLogs.set(rows);
      return rows;
    }, options);
  }

  // Shared wrapper for read requests that coordinates the loading spinner and error state.
  private async runLoad<T>(task: () => Promise<T>, options?: LoadOptions): Promise<T> {
    const quiet = Boolean(options?.quiet);
    if (!quiet) {
      this.activeLoads += 1;
      this._loading.set(true);
    }

    try {
      const result = await task();
      this._error.set('');
      this._lastUpdatedAt.set(new Date());
      return result;
    } catch (error) {
      this._error.set(formatError(error, 'Gegevens laden is mislukt.'));
      throw error;
    } finally {
      if (!quiet) {
        this.activeLoads = Math.max(0, this.activeLoads - 1);
        if (this.activeLoads === 0) {
          this._loading.set(false);
        }
      }
    }
  }

  // Shared wrapper for write requests that clears stale errors and updates the sync timestamp.
  private async runMutation<T>(task: () => Promise<T>): Promise<T> {
    this._error.set('');
    try {
      const result = await task();
      this._lastUpdatedAt.set(new Date());
      return result;
    } catch (error) {
      this._error.set(formatError(error, 'Opslaan van wijziging is mislukt.'));
      throw error;
    }
  }
}

function buildQueryString(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

function sortByName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
}

function formatError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}
