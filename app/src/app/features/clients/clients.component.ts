// Implements user and client account management for superadmins and NOC admins with search, role filtering, and Signal Forms CRUD.
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  FormField,
  FormRoot,
  disabled,
  email,
  form,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';
import { AdminService } from '../../core/admin.service';
import { ApiError } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { InputRestrictDirective } from '../../core/input-restrict.directive';
import { RoleName, UserAccount } from '../../core/models';
import { startSmartPolling } from '../../core/polling';
import { validatePersonName, validatePhone } from '../../core/validators';

interface UserFormModel {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  password: string;
  role: RoleName;
  company_id: string;
  is_active: boolean;
}

const ROLE_LABELS: Record<RoleName, string> = {
  superadmin: 'Superadmin',
  noc_admin: 'NOC Beheerder',
  security: 'Beveiliging',
  client: 'Klantbeheerder',
  badgeowner: 'Badgehouder',
};

const ALL_ROLES: readonly RoleName[] = [
  'superadmin',
  'noc_admin',
  'security',
  'client',
  'badgeowner',
];

function createEmptyUserModel(defaultRole: RoleName): UserFormModel {
  return {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    role: defaultRole,
    company_id: '',
    is_active: true,
  };
}

/**
 * User & client account management screen for `superadmin` and `noc_admin`.
 * Polls every 5 seconds when the tab is visible so account changes stay live.
 */
@Component({
  selector: 'app-clients',
  imports: [DatePipe, FormField, FormRoot, InputRestrictDirective],
  templateUrl: './clients.component.html',
  styles: [
    `
      .dc-search-input {
        min-width: 15rem;
      }

      .dc-role-select {
        width: auto;
        min-width: 10.5rem;
      }

      @media (max-width: 575.98px) {
        .dc-filter-bar,
        .dc-search-input,
        .dc-role-select {
          width: 100%;
        }
      }
    `,
  ],
})
export class ClientsComponent implements OnInit {
  protected readonly admin = inject(AdminService);
  protected readonly auth = inject(AuthService);

  protected readonly isSuperadmin = computed(() => this.auth.role() === 'superadmin');
  protected readonly currentUserId = computed(() => this.auth.user()?.id ?? null);

  protected readonly searchQuery = signal('');
  protected readonly roleFilter = signal<RoleName | ''>('');

  protected readonly isFormOpen = signal(false);
  protected readonly editingUserId = signal<number | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly formError = signal('');
  protected readonly feedbackMessage = signal('');
  protected readonly pendingDeleteUser = signal<UserAccount | null>(null);
  protected readonly isDeleting = signal(false);

  protected readonly userModel = signal<UserFormModel>(createEmptyUserModel('client'));

  protected readonly userForm = form(
    this.userModel,
    (schemaPath) => {
      required(schemaPath.first_name, { message: 'Voornaam is verplicht.' });
      validate(schemaPath.first_name, ({ value }) => {
        const message = validatePersonName(value(), 'Voornaam');
        return message ? { kind: 'personName', message } : undefined;
      });
      required(schemaPath.last_name, { message: 'Achternaam is verplicht.' });
      validate(schemaPath.last_name, ({ value }) => {
        const message = validatePersonName(value(), 'Achternaam');
        return message ? { kind: 'personName', message } : undefined;
      });
      required(schemaPath.email, { message: 'E-mailadres is verplicht.' });
      email(schemaPath.email, { message: 'Voer een geldig e-mailadres in.' });
      validate(schemaPath.phone, ({ value }) => {
        const message = validatePhone(value());
        return message ? { kind: 'phone', message } : undefined;
      });

      // Password is required on create, and optional on edit unless the user enters a new one.
      required(schemaPath.password, {
        message: 'Wachtwoord is verplicht bij een nieuw account.',
        when: () => this.editingUserId() === null,
      });
      minLength(schemaPath.password, 8, {
        message: 'Wachtwoord moet minimaal 8 tekens bevatten.',
        when: ({ value }) => this.editingUserId() === null || value().length > 0,
      });

      required(schemaPath.role, { message: 'Selecteer een rol.' });
      // NOC admins are restricted by the backend to creating/editing client accounts only.
      disabled(schemaPath.role, { when: () => !this.isSuperadmin() });

      // Client and badgeowner accounts must always belong to a tenant company.
      required(schemaPath.company_id, {
        message: 'Selecteer een bedrijf voor klant- en badgehoudersaccounts.',
        when: ({ valueOf }) => {
          const selectedRole = valueOf(schemaPath.role);
          return selectedRole === 'client' || selectedRole === 'badgeowner';
        },
      });
    },
    {
      submission: {
        action: async () => this.saveUser(),
      },
    },
  );

  protected readonly availableRoles = computed<RoleName[]>(() => {
    if (!this.isSuperadmin()) {
      return ['client'];
    }
    const loaded = this.admin.roles().map((item) => item.name);
    return loaded.length > 0 ? loaded : [...ALL_ROLES];
  });

  protected readonly filteredUsers = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const role = this.isSuperadmin() ? this.roleFilter() : '';

    return this.admin.users().filter((user) => {
      if (role && user.role !== role) {
        return false;
      }
      if (!query) {
        return true;
      }
      const fullName = `${user.first_name} ${user.last_name}`.toLowerCase();
      const company = (user.company_name ?? '').toLowerCase();
      return (
        fullName.includes(query) ||
        user.email.toLowerCase().includes(query) ||
        company.includes(query)
      );
    });
  });

  protected readonly activeCount = computed(
    () => this.filteredUsers().filter((user) => Boolean(user.is_active)).length,
  );

  protected readonly selectedRoleRequiresCompany = computed(() => {
    const role = this.userModel().role;
    return role === 'client' || role === 'badgeowner';
  });

  constructor() {
    // Keep the accounts list synchronized in the background without triggering loading spinners.
    startSmartPolling(() => this.refreshQuietly(), 5000);
  }

  ngOnInit(): void {
    void this.loadInitialData();
  }

  protected roleLabel(role: RoleName): string {
    return ROLE_LABELS[role] ?? role;
  }

  protected isUserActive(user: UserAccount): boolean {
    return Boolean(user.is_active);
  }

  protected updateSearch(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.searchQuery.set(target.value);
  }

  protected updateRoleFilter(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.roleFilter.set(target.value as RoleName | '');
  }

  protected openCreateForm(): void {
    this.editingUserId.set(null);
    this.formError.set('');
    this.feedbackMessage.set('');
    this.userForm().reset(createEmptyUserModel('client'));
    this.isFormOpen.set(true);
  }

  protected openEditForm(user: UserAccount): void {
    this.editingUserId.set(user.id);
    this.formError.set('');
    this.feedbackMessage.set('');
    this.userForm().reset({
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      phone: user.phone ?? '',
      password: '',
      role: this.isSuperadmin() ? user.role : 'client',
      company_id: user.company_id !== null ? String(user.company_id) : '',
      is_active: Boolean(user.is_active),
    });
    this.isFormOpen.set(true);
  }

  protected closeForm(): void {
    this.isFormOpen.set(false);
    this.editingUserId.set(null);
    this.formError.set('');
    this.userForm().reset(createEmptyUserModel('client'));
  }

  protected requestDelete(user: UserAccount): void {
    this.feedbackMessage.set('');
    this.pendingDeleteUser.set(user);
  }

  protected cancelDelete(): void {
    this.pendingDeleteUser.set(null);
  }

  protected async confirmDelete(): Promise<void> {
    const target = this.pendingDeleteUser();
    if (!target || this.isDeleting()) {
      return;
    }

    this.isDeleting.set(true);
    this.formError.set('');

    try {
      await this.admin.deleteUser(target.id);
      if (this.editingUserId() === target.id) {
        this.closeForm();
      }
      this.pendingDeleteUser.set(null);
      this.feedbackMessage.set(
        `Account ${target.first_name} ${target.last_name} is verwijderd.`,
      );
    } catch (error) {
      this.formError.set(
        error instanceof ApiError
          ? error.message
          : 'Verwijderen van gebruiker is mislukt.',
      );
    } finally {
      this.isDeleting.set(false);
    }
  }

  private async loadInitialData(): Promise<void> {
    try {
      await Promise.all([
        this.admin.loadUsers(),
        this.admin.loadCompanies(),
        this.admin.loadRoles(),
      ]);
    } catch {
      // Error state is exposed via `admin.error()`.
    }
  }

  private async refreshQuietly(): Promise<void> {
    try {
      await Promise.all([
        this.admin.loadUsers(undefined, { quiet: true }),
        this.admin.loadCompanies({ quiet: true }),
      ]);
    } catch {
      // Errors during background polling surface through `admin.error()`.
    }
  }

  private async saveUser(): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    this.isSaving.set(true);
    this.formError.set('');
    this.feedbackMessage.set('');

    const model = this.userModel();
    const effectiveRole: RoleName = this.isSuperadmin() ? model.role : 'client';
    const companyId = model.company_id ? Number(model.company_id) : null;
    const phone = model.phone.trim() || null;

    try {
      const editId = this.editingUserId();
      if (editId === null) {
        const created = await this.admin.createUser({
          first_name: model.first_name.trim(),
          last_name: model.last_name.trim(),
          email: model.email.trim(),
          phone,
          password: model.password,
          role: effectiveRole,
          company_id: companyId,
          is_active: model.is_active,
        });
        this.feedbackMessage.set(
          `Gebruiker ${created.first_name} ${created.last_name} is aangemaakt.`,
        );
      } else {
        const payload = {
          first_name: model.first_name.trim(),
          last_name: model.last_name.trim(),
          email: model.email.trim(),
          phone,
          role: effectiveRole,
          company_id: companyId,
          is_active: model.is_active,
          ...(model.password ? { password: model.password } : {}),
        };
        const updated = await this.admin.updateUser(editId, payload);
        this.feedbackMessage.set(
          `Gebruiker ${updated.first_name} ${updated.last_name} is bijgewerkt.`,
        );
      }
      this.isFormOpen.set(false);
      this.editingUserId.set(null);
      this.userForm().reset(createEmptyUserModel('client'));
    } catch (error) {
      this.formError.set(
        error instanceof ApiError
          ? error.message
          : 'Opslaan van gebruiker is mislukt. Controleer uw invoer.',
      );
    } finally {
      this.isSaving.set(false);
    }
  }
}
