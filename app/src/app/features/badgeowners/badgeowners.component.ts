// Implements the role-aware badgeowner management screen with filters, Signal Forms CRUD, quick status toggles, and live polling.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  FormField,
  FormRoot,
  email,
  form,
  maxLength,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';
import { ApiError } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import {
  BadgeownerFilters,
  BadgeownerService,
  CreateBadgeownerPayload,
  UpdateBadgeownerPayload,
} from '../../core/badgeowner.service';
import { InputRestrictDirective } from '../../core/input-restrict.directive';
import { BadgeStatus, BadgeType, Badgeowner, Serverroom } from '../../core/models';
import { startSmartPolling } from '../../core/polling';
import {
  validateBadgeCode,
  validatePersonName,
  validatePhone,
} from '../../core/validators';

interface BadgeownerFormModel {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  password: string;
  company_id: string;
  badge_code: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  valid_from: string;
  valid_until: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
}

export interface HallRoomGroup {
  hallName: string;
  rooms: Serverroom[];
}

export interface DatacenterRoomGroup {
  datacenterName: string;
  halls: HallRoomGroup[];
}

const BADGE_STATUS_LABELS: Record<BadgeStatus, string> = {
  active: 'Actief',
  suspended: 'Geschorst',
  revoked: 'Ingetrokken',
  expired: 'Verlopen',
};

const BADGE_TYPE_LABELS: Record<BadgeType, string> = {
  permanent: 'Permanent',
  temporary: 'Tijdelijk',
};

function createEmptyFormModel(defaultCompanyId = ''): BadgeownerFormModel {
  return {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    company_id: defaultCompanyId,
    badge_code: '',
    badge_type: 'permanent',
    status: 'active',
    valid_from: toDatetimeLocal(new Date().toISOString()),
    valid_until: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
  };
}

/**
 * Role-aware badgeowner management & inspection screen.
 * Supports superadmin, noc_admin, client (tenant-scoped), and security (strictly read-only),
 * with Signal Forms and 4-second visibility-aware smart polling.
 */
@Component({
  selector: 'app-badgeowners',
  imports: [FormField, FormRoot, InputRestrictDirective],
  templateUrl: './badgeowners.component.html',
  styles: [
    `
      .dc-code-pill {
        background-color: var(--dc-surface-muted);
        border: 1px solid var(--dc-border-subtle);
        border-radius: 0.375rem;
        color: var(--dc-slate-900);
        padding: 0.15rem 0.45rem;
        font-size: 0.8125rem;
      }

      .dc-status-select {
        width: auto;
        min-width: 7.5rem;
      }
    `,
  ],
})
export class BadgeownersComponent implements OnInit {
  protected readonly service = inject(BadgeownerService);
  private readonly auth = inject(AuthService);

  protected readonly statusOptions: readonly BadgeStatus[] = [
    'active',
    'suspended',
    'revoked',
    'expired',
  ];
  protected readonly typeOptions: readonly BadgeType[] = ['permanent', 'temporary'];

  /** Filter signals mapped directly to `GET /badgeowners` query params. */
  protected readonly searchFilter = signal('');
  protected readonly statusFilter = signal<BadgeStatus | ''>('');
  protected readonly typeFilter = signal<BadgeType | ''>('');
  protected readonly companyFilter = signal('');

  /** Panel / modal visibility and action states. */
  protected readonly formMode = signal<'closed' | 'create' | 'edit'>('closed');
  protected readonly editingBadgeowner = signal<Badgeowner | null>(null);
  protected readonly inspectedBadgeowner = signal<Badgeowner | null>(null);
  protected readonly confirmDeleteId = signal<number | null>(null);

  protected readonly isSubmitting = signal(false);
  protected readonly statusUpdatingId = signal<number | null>(null);
  protected readonly deletingId = signal<number | null>(null);
  protected readonly feedbackSuccess = signal<string | null>(null);
  protected readonly feedbackError = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);

  /** Kept outside Signal Forms scalar tree so checkbox toggles stay clean and reliable. */
  protected readonly selectedRoomIds = signal<number[]>([]);

  protected readonly formModel = signal<BadgeownerFormModel>(createEmptyFormModel());

  protected readonly role = computed(() => this.auth.role());
  protected readonly isReadOnly = computed(() => this.role() === 'security');
  protected readonly canManage = computed(() => {
    const r = this.role();
    return r === 'superadmin' || r === 'noc_admin' || r === 'client';
  });
  protected readonly canSelectCompany = computed(() => {
    const r = this.role();
    return r === 'superadmin' || r === 'noc_admin';
  });

  protected readonly activeCompanyIdForForm = computed<number | null>(() => {
    if (!this.canSelectCompany()) {
      return this.auth.user()?.company_id ?? null;
    }
    const raw = this.formModel().company_id;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  });

  /** Filters available serverrooms to the target company and groups by Datacenter > Zaal. */
  protected readonly groupedServerrooms = computed<DatacenterRoomGroup[]>(() => {
    const targetCompanyId = this.activeCompanyIdForForm();
    const rooms = this.service.serverrooms().filter((room) => {
      if (targetCompanyId === null) {
        return false;
      }
      return room.company_id === targetCompanyId;
    });

    const dcMap = new Map<string, Map<string, Serverroom[]>>();

    for (const room of rooms) {
      const dcName = room.datacenter_name?.trim() || 'Onbekend datacenter';
      const hallName = room.hall_name?.trim() || 'Onbekende zaal';

      let hallMap = dcMap.get(dcName);
      if (!hallMap) {
        hallMap = new Map<string, Serverroom[]>();
        dcMap.set(dcName, hallMap);
      }

      const hallRooms = hallMap.get(hallName) ?? [];
      hallRooms.push(room);
      hallMap.set(hallName, hallRooms);
    }

    return Array.from(dcMap.entries()).map(([datacenterName, hallMap]) => ({
      datacenterName,
      halls: Array.from(hallMap.entries()).map(([hallName, hallRooms]) => ({
        hallName,
        rooms: hallRooms,
      })),
    }));
  });

  protected readonly badgeForm = form(
    this.formModel,
    (p) => {
      required(p.first_name, { message: 'Voornaam is verplicht.' });
      validate(p.first_name, ({ value }) => {
        const message = validatePersonName(value(), 'Voornaam');
        return message ? { kind: 'personName', message } : undefined;
      });
      required(p.last_name, { message: 'Achternaam is verplicht.' });
      validate(p.last_name, ({ value }) => {
        const message = validatePersonName(value(), 'Achternaam');
        return message ? { kind: 'personName', message } : undefined;
      });
      required(p.email, { message: 'E-mailadres is verplicht.' });
      email(p.email, { message: 'Voer een geldig e-mailadres in.' });
      validate(p.phone, ({ value }) => {
        const message = validatePhone(value());
        return message ? { kind: 'phone', message } : undefined;
      });

      // Password is required on create; optional on edit unless the user enters a new one.
      required(p.password, {
        when: () => this.formMode() === 'create',
        message: 'Wachtwoord is verplicht bij aanmaken.',
      });
      minLength(
        p.password,
        ({ value }) => (this.formMode() === 'create' || value().length > 0 ? 8 : undefined),
        { message: 'Wachtwoord moet minimaal 8 tekens bevatten.' },
      );

      required(p.company_id, {
        when: () => this.canSelectCompany(),
        message: 'Selecteer een bedrijf.',
      });

      required(p.badge_code, { message: 'Badgecode is verplicht.' });
      maxLength(p.badge_code, 64, { message: 'Badgecode mag maximaal 64 tekens bevatten.' });
      validate(p.badge_code, ({ value }) => {
        if (!value().trim()) {
          return undefined;
        }
        const message = validateBadgeCode(value());
        return message ? { kind: 'badgeCode', message } : undefined;
      });
      required(p.valid_from, { message: 'Begindatum is verplicht.' });

      required(p.valid_until, {
        message: 'Einddatum (geldig tot) is altijd verplicht.',
      });

      validate(p.emergency_contact_name, ({ value }) => {
        const message = validatePersonName(value(), 'Naam noodcontact');
        return message ? { kind: 'emergencyContactName', message } : undefined;
      });
      validate(p.emergency_contact_phone, ({ value }) => {
        const message = validatePhone(value());
        return message ? { kind: 'emergencyContactPhone', message } : undefined;
      });

      validate(p.valid_until, ({ value, valueOf }) => {
        const untilRaw = value();
        const fromRaw = valueOf(p.valid_from);
        if (!untilRaw || !fromRaw) {
          return undefined;
        }
        const untilMs = new Date(untilRaw).getTime();
        const fromMs = new Date(fromRaw).getTime();
        if (Number.isNaN(untilMs) || Number.isNaN(fromMs)) {
          return { kind: 'dateInvalid', message: 'Voer een geldige datum en tijd in.' };
        }
        if (untilMs <= fromMs) {
          return {
            kind: 'dateOrder',
            message: 'Einddatum moet na de begindatum liggen.',
          };
        }
        return undefined;
      });
    },
    {
      submission: {
        action: async () => this.submitForm(),
      },
    },
  );

  constructor() {
    // Keep badge status, validity, and room changes synced across tabs without hard refresh.
    startSmartPolling(() => this.refreshQuietly(), 4000);
  }

  ngOnInit(): void {
    void this.initializeData();
  }

  protected async initializeData(): Promise<void> {
    try {
      await Promise.all([
        this.service.loadReferenceData(),
        this.service.loadBadgeowners(this.currentFilters()),
      ]);
    } catch {
      // Errors are surfaced via `service.error()`.
    }
  }

  protected async refreshQuietly(): Promise<void> {
    try {
      await this.service.loadBadgeowners(this.currentFilters(), { quiet: true });
      const inspected = this.inspectedBadgeowner();
      if (inspected) {
        const latest = this.service.badgeowners().find((item) => item.id === inspected.id) ?? null;
        this.inspectedBadgeowner.set(latest);
      }
    } catch {
      // Keep quiet polling resilient when transient errors occur.
    }
  }

  protected async applyFilters(): Promise<void> {
    this.feedbackError.set(null);
    try {
      await this.service.loadBadgeowners(this.currentFilters());
    } catch {
      // `service.error()` displays the message.
    }
  }

  protected async resetFilters(): Promise<void> {
    this.searchFilter.set('');
    this.statusFilter.set('');
    this.typeFilter.set('');
    this.companyFilter.set('');
    await this.applyFilters();
  }

  protected openCreateForm(): void {
    if (!this.canManage()) {
      return;
    }

    const defaultCompany = this.canSelectCompany()
      ? (this.companyFilter() || String(this.service.companies()[0]?.id ?? ''))
      : String(this.auth.user()?.company_id ?? '');

    this.formError.set(null);
    this.feedbackSuccess.set(null);
    this.editingBadgeowner.set(null);
    this.selectedRoomIds.set([]);
    this.formMode.set('create');
    this.badgeForm().reset(createEmptyFormModel(defaultCompany));
  }

  protected openEditForm(badgeowner: Badgeowner): void {
    if (!this.canManage()) {
      return;
    }

    this.formError.set(null);
    this.feedbackSuccess.set(null);
    this.editingBadgeowner.set(badgeowner);
    this.selectedRoomIds.set([...(badgeowner.serverroom_ids ?? [])]);
    this.formMode.set('edit');

    this.badgeForm().reset({
      first_name: badgeowner.first_name,
      last_name: badgeowner.last_name,
      email: badgeowner.email,
      phone: badgeowner.phone ?? '',
      password: '',
      company_id: String(badgeowner.company_id),
      badge_code: badgeowner.badge_code,
      badge_type: badgeowner.badge_type,
      status: badgeowner.status,
      valid_from: toDatetimeLocal(badgeowner.valid_from),
      valid_until: toDatetimeLocal(badgeowner.valid_until),
      emergency_contact_name: badgeowner.emergency_contact_name ?? '',
      emergency_contact_phone: badgeowner.emergency_contact_phone ?? '',
    });
  }

  protected closeForm(): void {
    this.formMode.set('closed');
    this.editingBadgeowner.set(null);
    this.formError.set(null);
    this.selectedRoomIds.set([]);
  }

  protected onCompanySelectionChange(): void {
    // Clear selected rooms from a previous company so cross-tenant room IDs are never submitted.
    const allowedIds = new Set(
      this.service
        .serverrooms()
        .filter((room) => room.company_id === this.activeCompanyIdForForm())
        .map((room) => room.id),
    );
    this.selectedRoomIds.update((ids) => ids.filter((id) => allowedIds.has(id)));
  }

  protected toggleRoom(roomId: number): void {
    this.selectedRoomIds.update((ids) =>
      ids.includes(roomId) ? ids.filter((id) => id !== roomId) : [...ids, roomId],
    );
  }

  protected isRoomSelected(roomId: number): boolean {
    return this.selectedRoomIds().includes(roomId);
  }

  protected inspectBadgeowner(badgeowner: Badgeowner): void {
    this.inspectedBadgeowner.set(badgeowner);
  }

  protected closeInspector(): void {
    this.inspectedBadgeowner.set(null);
  }

  protected async onQuickStatusChange(badgeowner: Badgeowner, nextStatus: string): Promise<void> {
    if (!this.canManage() || !isBadgeStatus(nextStatus) || nextStatus === badgeowner.status) {
      return;
    }

    this.feedbackError.set(null);
    this.feedbackSuccess.set(null);
    this.statusUpdatingId.set(badgeowner.id);

    try {
      const updated = await this.service.updateBadgeowner(badgeowner.id, { status: nextStatus });
      if (this.inspectedBadgeowner()?.id === badgeowner.id) {
        this.inspectedBadgeowner.set(updated);
      }
      this.feedbackSuccess.set(
        `Status van ${badgeowner.first_name} ${badgeowner.last_name} gewijzigd naar "${this.statusLabel(nextStatus)}".`,
      );
    } catch (err) {
      this.feedbackError.set(extractActionError(err, 'Status bijwerken mislukt.'));
    } finally {
      this.statusUpdatingId.set(null);
    }
  }

  protected requestDelete(id: number): void {
    if (!this.canManage()) {
      return;
    }
    this.confirmDeleteId.set(id);
    this.feedbackError.set(null);
    this.feedbackSuccess.set(null);
  }

  protected cancelDelete(): void {
    this.confirmDeleteId.set(null);
  }

  protected async confirmDelete(badgeowner: Badgeowner): Promise<void> {
    if (!this.canManage()) {
      return;
    }

    this.deletingId.set(badgeowner.id);
    this.feedbackError.set(null);
    this.feedbackSuccess.set(null);

    try {
      await this.service.deleteBadgeowner(badgeowner.id);
      if (this.inspectedBadgeowner()?.id === badgeowner.id) {
        this.inspectedBadgeowner.set(null);
      }
      if (this.editingBadgeowner()?.id === badgeowner.id) {
        this.closeForm();
      }
      this.confirmDeleteId.set(null);
      this.feedbackSuccess.set(
        `Badgehouder ${badgeowner.first_name} ${badgeowner.last_name} is verwijderd.`,
      );
    } catch (err) {
      this.feedbackError.set(extractActionError(err, 'Verwijderen mislukt.'));
    } finally {
      this.deletingId.set(null);
    }
  }

  protected statusLabel(status: BadgeStatus): string {
    return BADGE_STATUS_LABELS[status];
  }

  protected typeLabel(badgeType: BadgeType): string {
    return BADGE_TYPE_LABELS[badgeType];
  }

  protected statusBadgeClass(status: BadgeStatus): string {
    return `dc-badge dc-badge-${status}`;
  }

  protected formatDateTime(value: string | null | undefined): string {
    if (!value) {
      return 'Niet ingesteld';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return new Intl.DateTimeFormat('nl-BE', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date);
  }

  protected formatSyncTime(date: Date | null): string {
    if (!date) {
      return 'Nog niet gesynchroniseerd';
    }
    return new Intl.DateTimeFormat('nl-BE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  }

  protected readTargetValue(event: Event): string {
    const target = event.target as HTMLInputElement | HTMLSelectElement | null;
    return target?.value ?? '';
  }

  protected onStatusFilterChange(event: Event): void {
    const value = this.readTargetValue(event);
    this.statusFilter.set(isBadgeStatus(value) ? value : '');
    void this.applyFilters();
  }

  protected onTypeFilterChange(event: Event): void {
    const value = this.readTargetValue(event);
    this.typeFilter.set(value === 'permanent' || value === 'temporary' ? value : '');
    void this.applyFilters();
  }

  private currentFilters(): BadgeownerFilters {
    return {
      company_id: this.canSelectCompany() ? this.companyFilter() || null : null,
      status: this.statusFilter() || null,
      badge_type: this.typeFilter() || null,
      search: this.searchFilter().trim() || null,
    };
  }

  private async submitForm(): Promise<void> {
    if (this.isSubmitting() || !this.canManage()) {
      return;
    }

    this.formError.set(null);
    this.feedbackSuccess.set(null);
    this.isSubmitting.set(true);

    try {
      const value = this.formModel();
      const validFromIso = fromDatetimeLocal(value.valid_from) ?? new Date().toISOString();
      const validUntilIso = fromDatetimeLocal(value.valid_until) ?? '';
      const selectedRooms = this.selectedRoomIds();

      if (this.formMode() === 'create') {
        const payload: CreateBadgeownerPayload = {
          first_name: value.first_name.trim(),
          last_name: value.last_name.trim(),
          email: value.email.trim().toLowerCase(),
          phone: value.phone.trim() || null,
          password: value.password,
          ...(this.canSelectCompany() ? { company_id: Number(value.company_id) } : {}),
          badge_code: value.badge_code.trim(),
          badge_type: value.badge_type,
          status: value.status,
          valid_from: validFromIso,
          valid_until: validUntilIso,
          emergency_contact_name: value.emergency_contact_name.trim() || null,
          emergency_contact_phone: value.emergency_contact_phone.trim() || null,
          serverroom_ids: selectedRooms,
        };

        const created = await this.service.createBadgeowner(payload);
        this.closeForm();
        this.feedbackSuccess.set(
          `Badgehouder ${created.first_name} ${created.last_name} (${created.badge_code}) aangemaakt.`,
        );
      } else if (this.formMode() === 'edit') {
        const target = this.editingBadgeowner();
        if (!target) {
          return;
        }

        const payload: UpdateBadgeownerPayload = {
          first_name: value.first_name.trim(),
          last_name: value.last_name.trim(),
          email: value.email.trim().toLowerCase(),
          phone: value.phone.trim() || null,
          ...(value.password ? { password: value.password } : {}),
          ...(this.canSelectCompany() ? { company_id: Number(value.company_id) } : {}),
          badge_code: value.badge_code.trim(),
          badge_type: value.badge_type,
          status: value.status,
          valid_from: validFromIso,
          valid_until: validUntilIso,
          emergency_contact_name: value.emergency_contact_name.trim() || null,
          emergency_contact_phone: value.emergency_contact_phone.trim() || null,
          serverroom_ids: selectedRooms,
        };

        const updated = await this.service.updateBadgeowner(target.id, payload);
        if (this.inspectedBadgeowner()?.id === updated.id) {
          this.inspectedBadgeowner.set(updated);
        }
        this.closeForm();
        this.feedbackSuccess.set(
          `Badgehouder ${updated.first_name} ${updated.last_name} bijgewerkt.`,
        );
      }
    } catch (err) {
      this.formError.set(extractActionError(err, 'Opslaan van badgehouder mislukt.'));
    } finally {
      this.isSubmitting.set(false);
    }
  }
}

function toDatetimeLocal(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDatetimeLocal(value: string): string | null {
  if (!value || !value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function isBadgeStatus(value: string): value is BadgeStatus {
  return value === 'active' || value === 'suspended' || value === 'revoked' || value === 'expired';
}

function extractActionError(err: unknown, fallback: string): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}
