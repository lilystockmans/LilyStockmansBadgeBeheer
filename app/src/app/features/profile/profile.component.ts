import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormField, FormRoot, email, form, required } from '@angular/forms/signals';
import { ApiError } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { BadgeownerService, UpdateProfilePayload } from '../../core/badgeowner.service';
import { AuthUser, BadgeStatus, BadgeType, RoleName } from '../../core/models';
import { startSmartPolling } from '../../core/polling';

interface ProfileFormModel {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  emergency_contact: string;
}

const ROLE_LABELS: Record<RoleName, string> = {
  superadmin: 'Superadmin',
  noc_admin: 'NOC Beheerder',
  security: 'Beveiliging',
  client: 'Klantbeheerder',
  badgeowner: 'Badgehouder',
};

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

/**
 * Self-service profile page with live 5-second smart polling for badge status
 * and room assignments, plus a Signal Form for updating personal contact details.
 */
@Component({
  selector: 'app-profile',
  imports: [FormField, FormRoot],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.css',
})
export class ProfileComponent implements OnInit {
  protected readonly service = inject(BadgeownerService);
  protected readonly auth = inject(AuthService);

  protected readonly profile = signal<AuthUser | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly successMessage = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly formModel = signal<ProfileFormModel>({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    emergency_contact: '',
  });

  protected readonly isBadgeowner = computed(() => this.profile()?.role === 'badgeowner');
  protected readonly badge = computed(() => this.profile()?.badge ?? null);
  protected readonly assignedRooms = computed(() => this.badge()?.serverrooms ?? []);

  protected readonly profileForm = form(
    this.formModel,
    (p) => {
      required(p.first_name, { message: 'Voornaam is verplicht.' });
      required(p.last_name, { message: 'Achternaam is verplicht.' });
      required(p.email, { message: 'E-mailadres is verplicht.' });
      email(p.email, { message: 'Voer een geldig e-mailadres in.' });
    },
    {
      submission: {
        action: async () => this.saveProfile(),
      },
    },
  );

  constructor() {
    // Poll every 5s so admin revocations, status changes, or room updates appear live.
    startSmartPolling(() => this.refreshQuietly(), 5000);
  }

  ngOnInit(): void {
    void this.loadInitialProfile();
  }

  protected async loadInitialProfile(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const data = await this.service.loadMyProfile();
      this.applyProfileData(data, true);
    } catch (err) {
      this.errorMessage.set(extractReadableError(err, 'Kan profielgegevens niet ophalen.'));
    }
  }

  protected async refreshQuietly(): Promise<void> {
    try {
      const data = await this.service.loadMyProfile({ quiet: true });
      // Do not overwrite form fields while the user has unsaved edits in progress.
      this.applyProfileData(data, !this.profileForm().dirty());
    } catch {
      // Keep background polling silent on transient errors.
    }
  }

  protected roleLabel(role: RoleName | undefined): string {
    return role ? ROLE_LABELS[role] : 'Onbekend';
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
      return 'Onbeperkt';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return new Intl.DateTimeFormat('nl-BE', {
      dateStyle: 'medium',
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

  private applyProfileData(data: AuthUser, syncForm: boolean): void {
    this.profile.set(data);
    if (syncForm) {
      this.profileForm().reset({
        first_name: data.first_name,
        last_name: data.last_name,
        email: data.email,
        phone: data.phone ?? '',
        emergency_contact: data.badge?.emergency_contact ?? '',
      });
    }
  }

  private async saveProfile(): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    this.successMessage.set(null);
    this.errorMessage.set(null);
    this.isSaving.set(true);

    try {
      const value = this.formModel();
      const payload: UpdateProfilePayload = {
        first_name: value.first_name.trim(),
        last_name: value.last_name.trim(),
        email: value.email.trim().toLowerCase(),
        phone: value.phone.trim() || null,
        ...(this.isBadgeowner()
          ? { emergency_contact: value.emergency_contact.trim() || null }
          : {}),
      };

      const updated = await this.service.updateMyProfile(payload);
      this.applyProfileData(updated, true);

      // Immediately refresh AuthService so the top bar reflects updated name/email.
      await this.auth.refreshMe();
      this.successMessage.set('Uw profielgegevens zijn succesvol bijgewerkt.');
    } catch (err) {
      this.errorMessage.set(extractReadableError(err, 'Opslaan van profielgegevens mislukt.'));
    } finally {
      this.isSaving.set(false);
    }
  }
}

function extractReadableError(err: unknown, fallback: string): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}
