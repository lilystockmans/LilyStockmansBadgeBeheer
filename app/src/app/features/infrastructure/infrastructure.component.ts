// Manages the datacenter infrastructure view with tabbed CRUD for companies, datacenters, halls, serverrooms, and a read-only hierarchy.
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  FormField,
  FormRoot,
  email,
  form,
  maxLength,
  required,
  validate,
} from '@angular/forms/signals';
import { AdminService } from '../../core/admin.service';
import { ApiError } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { InputRestrictDirective } from '../../core/input-restrict.directive';
import { Company, Datacenter, Hall, Serverroom } from '../../core/models';
import { startSmartPolling } from '../../core/polling';
import {
  formatDatacenterAddress,
  validateCityOrCountry,
  validateHouseNumber,
  validatePostalCode,
} from '../../core/validators';

type EntityKind = 'companies' | 'datacenters' | 'halls' | 'serverrooms';
type InfraTab = 'hierarchy' | EntityKind;

interface PendingDeleteTarget {
  kind: EntityKind;
  id: number;
  label: string;
}

interface HierarchyHallNode {
  hall: Hall;
  serverrooms: Serverroom[];
}

interface HierarchyDatacenterNode {
  datacenter: Datacenter;
  halls: HierarchyHallNode[];
}

/**
 * Datacenter infrastructure overview & CRUD screen.
 * `superadmin` gets full CRUD across companies, datacenters, halls, and serverrooms;
 * `noc_admin` and `security` see a crisp read-only hierarchy and resource tables.
 */
@Component({
  selector: 'app-infrastructure',
  imports: [DatePipe, FormField, FormRoot, InputRestrictDirective],
  templateUrl: './infrastructure.component.html',
  styles: [
    `
      .dc-infra-tabs .nav-link {
        color: var(--dc-text-muted);
        font-weight: 600;
      }

      .dc-infra-tabs .nav-link.active {
        color: var(--dc-primary);
        background-color: var(--dc-surface);
        border-color: var(--dc-border) var(--dc-border) var(--dc-surface);
      }
    `,
  ],
})
export class InfrastructureComponent implements OnInit {
  protected readonly admin = inject(AdminService);
  protected readonly auth = inject(AuthService);

  protected readonly canEdit = computed(() => this.auth.role() === 'superadmin');
  protected readonly activeTab = signal<InfraTab>(
    this.auth.role() === 'superadmin' ? 'companies' : 'hierarchy',
  );

  protected readonly isSaving = signal(false);
  protected readonly isDeleting = signal(false);
  protected readonly formError = signal('');
  protected readonly feedbackMessage = signal('');
  protected readonly pendingDelete = signal<PendingDeleteTarget | null>(null);

  // ---------- Company Signal Form ----------
  protected readonly editingCompanyId = signal<number | null>(null);
  protected readonly companyModel = signal({ name: '', contact_email: '' });
  protected readonly companyForm = form(
    this.companyModel,
    (path) => {
      required(path.name, { message: 'Bedrijfsnaam is verplicht.' });
      maxLength(path.name, 120, { message: 'Bedrijfsnaam mag maximaal 120 tekens bevatten.' });
      email(path.contact_email, {
        message: 'Voer een geldig e-mailadres in.',
        when: ({ value }) => value().trim().length > 0,
      });
    },
    { submission: { action: async () => this.saveCompany() } },
  );

  // ---------- Datacenter Signal Form ----------
  protected readonly editingDatacenterId = signal<number | null>(null);
  protected readonly datacenterModel = signal({
    name: '',
    street: '',
    house_number: '',
    postal_code: '',
    city: '',
    country: 'België',
  });
  protected readonly datacenterForm = form(
    this.datacenterModel,
    (path) => {
      required(path.name, { message: 'Naam van het datacenter is verplicht.' });
      maxLength(path.name, 120, { message: 'Naam mag maximaal 120 tekens bevatten.' });
      required(path.street, { message: 'Straat is verplicht.' });
      maxLength(path.street, 120, { message: 'Straat mag maximaal 120 tekens bevatten.' });
      required(path.house_number, { message: 'Huisnummer is verplicht.' });
      maxLength(path.house_number, 20, { message: 'Huisnummer mag maximaal 20 tekens bevatten.' });
      validate(path.house_number, ({ value }) => {
        const message = validateHouseNumber(value());
        return message ? { kind: 'houseNumber', message } : undefined;
      });
      required(path.postal_code, { message: 'Postcode is verplicht.' });
      maxLength(path.postal_code, 20, { message: 'Postcode mag maximaal 20 tekens bevatten.' });
      validate(path.postal_code, ({ value }) => {
        const message = validatePostalCode(value());
        return message ? { kind: 'postalCode', message } : undefined;
      });
      required(path.city, { message: 'Stad is verplicht.' });
      maxLength(path.city, 100, { message: 'Stad mag maximaal 100 tekens bevatten.' });
      validate(path.city, ({ value }) => {
        const message = validateCityOrCountry(value(), 'Stad');
        return message ? { kind: 'city', message } : undefined;
      });
      required(path.country, { message: 'Land is verplicht.' });
      maxLength(path.country, 100, { message: 'Land mag maximaal 100 tekens bevatten.' });
      validate(path.country, ({ value }) => {
        const message = validateCityOrCountry(value(), 'Land');
        return message ? { kind: 'country', message } : undefined;
      });
    },
    { submission: { action: async () => this.saveDatacenter() } },
  );

  // ---------- Hall Signal Form ----------
  protected readonly editingHallId = signal<number | null>(null);
  protected readonly hallModel = signal({ name: '', datacenter_id: '' });
  protected readonly hallForm = form(
    this.hallModel,
    (path) => {
      required(path.name, { message: 'Naam van de zaal is verplicht.' });
      maxLength(path.name, 120, { message: 'Naam mag maximaal 120 tekens bevatten.' });
      required(path.datacenter_id, { message: 'Selecteer een datacenter.' });
    },
    { submission: { action: async () => this.saveHall() } },
  );

  // ---------- Serverroom Signal Form ----------
  protected readonly editingServerroomId = signal<number | null>(null);
  protected readonly serverroomModel = signal({ name: '', company_id: '', hall_id: '' });
  protected readonly serverroomForm = form(
    this.serverroomModel,
    (path) => {
      required(path.name, { message: 'Naam van de serverruimte is verplicht.' });
      maxLength(path.name, 120, { message: 'Naam mag maximaal 120 tekens bevatten.' });
      required(path.company_id, { message: 'Selecteer een bedrijf.' });
      required(path.hall_id, { message: 'Selecteer een zaal.' });
    },
    { submission: { action: async () => this.saveServerroom() } },
  );

  /** Precomputed datacenter -> hall -> serverroom hierarchy tree for read-only inspection. */
  protected readonly hierarchy = computed<HierarchyDatacenterNode[]>(() => {
    const hallsByDc = new Map<number, Hall[]>();
    for (const hall of this.admin.halls()) {
      const list = hallsByDc.get(hall.datacenter_id) ?? [];
      list.push(hall);
      hallsByDc.set(hall.datacenter_id, list);
    }

    const roomsByHall = new Map<number, Serverroom[]>();
    for (const room of this.admin.serverrooms()) {
      const list = roomsByHall.get(room.hall_id) ?? [];
      list.push(room);
      roomsByHall.set(room.hall_id, list);
    }

    return this.admin.datacenters().map((datacenter) => ({
      datacenter,
      halls: (hallsByDc.get(datacenter.id) ?? []).map((hall) => ({
        hall,
        serverrooms: roomsByHall.get(hall.id) ?? [],
      })),
    }));
  });

  constructor() {
    // Poll every 5 seconds while visible so infrastructure edits from other admins appear live.
    startSmartPolling(() => this.refreshQuietly(), 5000);
  }

  ngOnInit(): void {
    void this.loadAll();
  }

  protected formatAddress(dc: Datacenter): string {
    return formatDatacenterAddress(dc);
  }

  protected selectTab(tab: InfraTab): void {
    this.activeTab.set(tab);
    this.formError.set('');
    this.pendingDelete.set(null);
  }

  // ---------- Edit / Cancel helpers ----------

  protected startEditCompany(company: Company): void {
    this.editingCompanyId.set(company.id);
    this.formError.set('');
    this.companyForm().reset({
      name: company.name,
      contact_email: company.contact_email ?? '',
    });
  }

  protected resetCompanyForm(): void {
    this.editingCompanyId.set(null);
    this.formError.set('');
    this.companyForm().reset({ name: '', contact_email: '' });
  }

  protected startEditDatacenter(datacenter: Datacenter): void {
    this.editingDatacenterId.set(datacenter.id);
    this.formError.set('');
    this.datacenterForm().reset({
      name: datacenter.name,
      street: datacenter.street,
      house_number: datacenter.house_number,
      postal_code: datacenter.postal_code,
      city: datacenter.city,
      country: datacenter.country,
    });
  }

  protected resetDatacenterForm(): void {
    this.editingDatacenterId.set(null);
    this.formError.set('');
    this.datacenterForm().reset({
      name: '',
      street: '',
      house_number: '',
      postal_code: '',
      city: '',
      country: 'België',
    });
  }

  protected startEditHall(hall: Hall): void {
    this.editingHallId.set(hall.id);
    this.formError.set('');
    this.hallForm().reset({
      name: hall.name,
      datacenter_id: String(hall.datacenter_id),
    });
  }

  protected resetHallForm(): void {
    this.editingHallId.set(null);
    this.formError.set('');
    this.hallForm().reset({ name: '', datacenter_id: '' });
  }

  protected startEditServerroom(room: Serverroom): void {
    this.editingServerroomId.set(room.id);
    this.formError.set('');
    this.serverroomForm().reset({
      name: room.name,
      company_id: String(room.company_id),
      hall_id: String(room.hall_id),
    });
  }

  protected resetServerroomForm(): void {
    this.editingServerroomId.set(null);
    this.formError.set('');
    this.serverroomForm().reset({ name: '', company_id: '', hall_id: '' });
  }

  // ---------- Delete confirmation helpers ----------

  protected requestDelete(kind: EntityKind, id: number, label: string): void {
    this.feedbackMessage.set('');
    this.pendingDelete.set({ kind, id, label });
  }

  protected cancelDelete(): void {
    this.pendingDelete.set(null);
  }

  protected async confirmDelete(): Promise<void> {
    const target = this.pendingDelete();
    if (!target || this.isDeleting()) {
      return;
    }

    this.isDeleting.set(true);
    this.formError.set('');

    try {
      switch (target.kind) {
        case 'companies':
          await this.admin.deleteCompany(target.id);
          if (this.editingCompanyId() === target.id) {
            this.resetCompanyForm();
          }
          break;
        case 'datacenters':
          await this.admin.deleteDatacenter(target.id);
          if (this.editingDatacenterId() === target.id) {
            this.resetDatacenterForm();
          }
          break;
        case 'halls':
          await this.admin.deleteHall(target.id);
          if (this.editingHallId() === target.id) {
            this.resetHallForm();
          }
          break;
        case 'serverrooms':
          await this.admin.deleteServerroom(target.id);
          if (this.editingServerroomId() === target.id) {
            this.resetServerroomForm();
          }
          break;
      }

      this.pendingDelete.set(null);
      this.feedbackMessage.set(`${target.label} is verwijderd.`);
      // Refresh dependent entities because cascading deletes/renames affect joined names.
      await this.refreshQuietly();
    } catch (error) {
      this.formError.set(
        error instanceof ApiError ? error.message : 'Verwijderen is mislukt.',
      );
    } finally {
      this.isDeleting.set(false);
    }
  }

  // ---------- Save handlers ----------

  private async saveCompany(): Promise<void> {
    await this.runSave(async () => {
      const { name, contact_email } = this.companyModel();
      const payload = {
        name: name.trim(),
        contact_email: contact_email.trim() || null,
      };
      const editId = this.editingCompanyId();
      if (editId === null) {
        const created = await this.admin.createCompany(payload);
        this.feedbackMessage.set(`Bedrijf "${created.name}" is toegevoegd.`);
      } else {
        const updated = await this.admin.updateCompany(editId, payload);
        this.feedbackMessage.set(`Bedrijf "${updated.name}" is bijgewerkt.`);
        await this.admin.loadServerrooms(undefined, { quiet: true });
      }
      this.resetCompanyForm();
    });
  }

  private async saveDatacenter(): Promise<void> {
    await this.runSave(async () => {
      const { name, street, house_number, postal_code, city, country } = this.datacenterModel();
      const payload = {
        name: name.trim(),
        street: street.trim(),
        house_number: house_number.trim(),
        postal_code: postal_code.trim(),
        city: city.trim(),
        country: country.trim(),
      };
      const editId = this.editingDatacenterId();
      if (editId === null) {
        const created = await this.admin.createDatacenter(payload);
        this.feedbackMessage.set(`Datacenter "${created.name}" is toegevoegd.`);
      } else {
        const updated = await this.admin.updateDatacenter(editId, payload);
        this.feedbackMessage.set(`Datacenter "${updated.name}" is bijgewerkt.`);
        await Promise.all([
          this.admin.loadHalls(undefined, { quiet: true }),
          this.admin.loadServerrooms(undefined, { quiet: true }),
        ]);
      }
      this.resetDatacenterForm();
    });
  }

  private async saveHall(): Promise<void> {
    await this.runSave(async () => {
      const { name, datacenter_id } = this.hallModel();
      const payload = { name: name.trim(), datacenter_id: Number(datacenter_id) };
      const editId = this.editingHallId();
      if (editId === null) {
        const created = await this.admin.createHall(payload);
        this.feedbackMessage.set(`Zaal "${created.name}" is toegevoegd.`);
      } else {
        const updated = await this.admin.updateHall(editId, payload);
        this.feedbackMessage.set(`Zaal "${updated.name}" is bijgewerkt.`);
        await this.admin.loadServerrooms(undefined, { quiet: true });
      }
      this.resetHallForm();
    });
  }

  private async saveServerroom(): Promise<void> {
    await this.runSave(async () => {
      const { name, company_id, hall_id } = this.serverroomModel();
      const payload = {
        name: name.trim(),
        company_id: Number(company_id),
        hall_id: Number(hall_id),
      };
      const editId = this.editingServerroomId();
      if (editId === null) {
        const created = await this.admin.createServerroom(payload);
        this.feedbackMessage.set(`Serverruimte "${created.name}" is toegevoegd.`);
      } else {
        const updated = await this.admin.updateServerroom(editId, payload);
        this.feedbackMessage.set(`Serverruimte "${updated.name}" is bijgewerkt.`);
      }
      this.resetServerroomForm();
    });
  }

  private async runSave(task: () => Promise<void>): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    this.isSaving.set(true);
    this.formError.set('');
    this.feedbackMessage.set('');

    try {
      await task();
    } catch (error) {
      this.formError.set(
        error instanceof ApiError
          ? error.message
          : 'Opslaan is mislukt. Controleer uw invoer.',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  private async loadAll(): Promise<void> {
    try {
      await Promise.all([
        this.admin.loadCompanies(),
        this.admin.loadDatacenters(),
        this.admin.loadHalls(),
        this.admin.loadServerrooms(),
      ]);
    } catch {
      // Error banner reads from `admin.error()`.
    }
  }

  private async refreshQuietly(): Promise<void> {
    try {
      await Promise.all([
        this.admin.loadCompanies({ quiet: true }),
        this.admin.loadDatacenters({ quiet: true }),
        this.admin.loadHalls(undefined, { quiet: true }),
        this.admin.loadServerrooms(undefined, { quiet: true }),
      ]);
    } catch {
      // Error banner reads from `admin.error()`.
    }
  }
}
