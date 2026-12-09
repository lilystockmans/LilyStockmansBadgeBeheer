// Implements the self-service profile page with contact editing, password changing, and live-synced badge/serverroom details.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  FormField,
  FormRoot,
  email,
  form,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';
import { ApiError } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import {
  BadgeownerService,
  ChangePasswordPayload,
  UpdateProfilePayload,
} from '../../core/badgeowner.service';
import { InputRestrictDirective } from '../../core/input-restrict.directive';
import { AuthUser, BadgeStatus, BadgeType, RoleName } from '../../core/models';
import { startSmartPolling } from '../../core/polling';
import { validatePersonName, validatePhone } from '../../core/validators';

interface ProfileFormModel {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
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
  imports: [FormField, FormRoot, InputRestrictDirective],
  templateUrl: './profile.component.html',
  styles: [
    `
      .dc-badge-card-banner {
        background: linear-gradient(135deg, var(--dc-slate-900) 0%, #1e3a8a 100%);
      }
    `,
  ],
})
export class ProfileComponent implements OnInit {
  protected readonly service = inject(BadgeownerService);
  protected readonly auth = inject(AuthService);

  protected readonly profile = this.service.profile;
  protected readonly isSaving = signal(false);
  protected readonly successMessage = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isChangingPassword = signal(false);
  protected readonly passwordSuccess = signal<string | null>(null);
  protected readonly passwordError = signal<string | null>(null);

  protected readonly formModel = signal<ProfileFormModel>({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
  });

  protected readonly passwordModel = signal<ChangePasswordPayload>({
    current_password: '',
    new_password: '',
    confirm_password: '',
  });

  protected readonly isBadgeowner = computed(() => this.profile()?.role === 'badgeowner');
  protected readonly badge = computed(() => this.profile()?.badge ?? null);
  protected readonly assignedRooms = computed(() => this.badge()?.serverrooms ?? []);

  protected readonly profileForm = form(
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
      validate(p.emergency_contact_name, ({ value }) => {
        const message = validatePersonName(value(), 'Naam noodcontact');
        return message ? { kind: 'emergencyContactName', message } : undefined;
      });
      validate(p.emergency_contact_phone, ({ value }) => {
        const message = validatePhone(value());
        return message ? { kind: 'emergencyContactPhone', message } : undefined;
      });
    },
    {
      submission: {
        action: async () => this.saveProfile(),
      },
    },
  );

  protected readonly passwordForm = form(
    this.passwordModel,
    (p) => {
      required(p.current_password, { message: 'Huidig wachtwoord is verplicht.' });
      required(p.new_password, { message: 'Nieuw wachtwoord is verplicht.' });
      minLength(p.new_password, 8, {
        message: 'Nieuw wachtwoord moet minimaal 8 tekens bevatten.',
      });
      validate(p.new_password, ({ value, valueOf }) => {
        const next = value();
        const current = valueOf(p.current_password);
        if (!next || !current) {
          return undefined;
        }
        return next === current
          ? {
            kind: 'samePassword',
            message: 'Nieuw wachtwoord mag niet gelijk zijn aan het huidige wachtwoord.',
          }
          : undefined;
      });
      required(p.confirm_password, { message: 'Bevestig uw nieuwe wachtwoord.' });
      validate(p.confirm_password, ({ value, valueOf }) => {
        const confirm = value();
        const next = valueOf(p.new_password);
        if (!confirm) {
          return undefined;
        }
        return confirm !== next
          ? { kind: 'passwordMismatch', message: 'Wachtwoorden komen niet overeen.' }
          : undefined;
      });
    },
    {
      submission: {
        action: async () => this.changePassword(),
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
      return 'Niet ingesteld';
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
    if (syncForm) {
      this.profileForm().reset({
        first_name: data.first_name,
        last_name: data.last_name,
        email: data.email,
        phone: data.phone ?? '',
        emergency_contact_name: data.badge?.emergency_contact_name ?? '',
        emergency_contact_phone: data.badge?.emergency_contact_phone ?? '',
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
          ? {
            emergency_contact_name: value.emergency_contact_name.trim() || null,
            emergency_contact_phone: value.emergency_contact_phone.trim() || null,
          }
          : {}),
      };

      let updated: AuthUser;

      try {
        updated = await this.service.updateMyProfile(payload);
      } catch (err) {
        this.errorMessage.set(
          extractReadableError(err, 'Opslaan van profielgegevens mislukt.'),
        );
        return;
      }

      this.applyProfileData(updated, true);
      this.successMessage.set(
        'Uw profielgegevens zijn succesvol bijgewerkt.',
      );

      try {
        await this.auth.refreshMe();
      } catch {
        // Profile saved, but the top-bar refresh can be retried later.
      }
    } finally {
      this.isSaving.set(false);
    }
  }

  private async changePassword(): Promise<void> {
    if (this.isChangingPassword()) {
      return;
    }

    this.passwordSuccess.set(null);
    this.passwordError.set(null);
    this.isChangingPassword.set(true);

    try {
      const { current_password, new_password, confirm_password } = this.passwordModel();
      await this.service.changeMyPassword({
        current_password,
        new_password,
        confirm_password,
      });
      this.passwordForm().reset({
        current_password: '',
        new_password: '',
        confirm_password: '',
      });
      this.passwordSuccess.set('Uw wachtwoord is succesvol gewijzigd.');
    } catch (err) {
      this.passwordError.set(extractReadableError(err, 'Wachtwoord wijzigen mislukt.'));
    } finally {
      this.isChangingPassword.set(false);
    }
  }
}

function extractReadableError(err: unknown, fallback: string): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}
