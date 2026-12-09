// Displays the live-polled physical access log audit view with status/serverroom filters and summary counts.
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import { AccessLog } from '../../core/models';
import { startSmartPolling } from '../../core/polling';

type StatusFilter = '' | '1' | '0';

/**
 * Near real-time access-log audit viewer for `superadmin`, `noc_admin`, and `security`.
 * Polls `/access-logs` every 3 seconds when visible so badge scans appear immediately.
 */
@Component({
  selector: 'app-access-logs',
  imports: [DatePipe],
  templateUrl: './access-logs.component.html',
  styles: [
    `
      .dc-live-pill {
        padding: 0.25rem 0.65rem;
        border-radius: 9999px;
        font-size: 0.75rem;
        font-weight: 600;
        background-color: var(--dc-success-bg);
        color: var(--dc-success-text);
      }

      .dc-stat-granted {
        border-left: 4px solid #16a34a;
      }

      .dc-stat-denied {
        border-left: 4px solid #dc2626;
      }

      .dc-filter-select {
        width: auto;
        min-width: 11.5rem;
      }

      @media (max-width: 575.98px) {
        .dc-logs-filters,
        .dc-filter-select {
          width: 100%;
        }
      }
    `,
  ],
})
export class AccessLogsComponent implements OnInit {
  protected readonly admin = inject(AdminService);

  protected readonly statusFilter = signal<StatusFilter>('');
  protected readonly serverroomFilter = signal<string>('');

  protected readonly totalCount = computed(() => this.admin.accessLogs().length);
  protected readonly grantedCount = computed(
    () => this.admin.accessLogs().filter((log) => Boolean(log.granted)).length,
  );
  protected readonly deniedCount = computed(
    () => this.admin.accessLogs().filter((log) => !Boolean(log.granted)).length,
  );

  constructor() {
    // Near real-time polling at 3s intervals while the browser tab is active.
    startSmartPolling(() => this.refreshQuietly(), 3000);
  }

  ngOnInit(): void {
    void this.loadInitialData();
  }

  protected isGranted(log: AccessLog): boolean {
    return Boolean(log.granted);
  }

  protected badgeholderName(log: AccessLog): string {
    const first = log.badgeowner_first_name?.trim() ?? '';
    const last = log.badgeowner_last_name?.trim() ?? '';
    const full = `${first} ${last}`.trim();
    return full || 'Onbekende badge';
  }

  protected updateStatusFilter(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.statusFilter.set(target.value as StatusFilter);
    void this.reloadLogs();
  }

  protected updateServerroomFilter(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.serverroomFilter.set(target.value);
    void this.reloadLogs();
  }

  protected refreshNow(): void {
    void this.reloadLogs();
  }

  private currentFilters(): { granted?: '0' | '1' | ''; serverroom_id?: number | null } {
    const roomValue = this.serverroomFilter();
    return {
      granted: this.statusFilter(),
      serverroom_id: roomValue ? Number(roomValue) : null,
    };
  }

  private async loadInitialData(): Promise<void> {
    try {
      await Promise.all([
        this.admin.loadServerrooms(),
        this.admin.loadAccessLogs(this.currentFilters()),
      ]);
    } catch {
      // Error banner is driven by `admin.error()`.
    }
  }

  private async reloadLogs(): Promise<void> {
    try {
      await this.admin.loadAccessLogs(this.currentFilters());
    } catch {
      // Error banner is driven by `admin.error()`.
    }
  }

  private async refreshQuietly(): Promise<void> {
    try {
      await this.admin.loadAccessLogs(this.currentFilters(), { quiet: true });
    } catch {
      // Error banner is driven by `admin.error()`.
    }
  }
}
