import { DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { forkJoin, map } from 'rxjs';
import { Api } from '../../core/api/api';
import { Booking } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { liveQuery, valueOf } from '../../core/data/live-query';
import { listState } from '../../core/list-state';
import { PageHeader } from '../../shared/page-header';
import { BookingDrawer } from './booking-drawer';
import { BookingsTable } from './bookings-table';

const TABS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Unpaid' },
  { value: 'failed', label: 'Failed' },
  { value: 'refunded', label: 'Refunded' },
];
const NON_PAID = ['pending', 'failed', 'refunded'];

/**
 * Unpaid & failed: every booking whose payment is NOT complete (unpaid checkouts, failed attempts, refunds).
 * These are follow-up work, not sessions, so they stay out of the Bookings list. View-only: the only way to remove
 * one is still the legacy delete rule, which is not part of this screen.
 *
 * Filtering is by payment status (never by booking status: a failed or refunded payment leaves the booking as "pending").
 */
@Component({
  selector: 'app-unpaid-list',
  imports: [FormsModule, DecimalPipe, NzInputModule, NzButtonModule, NzIconModule, NzPaginationModule, NzSpinModule, PageHeader, BookingsTable, BookingDrawer],
  template: `
    <app-page-header title="Unpaid & failed" [subtitle]="subtitle()">
      <button nz-button (click)="cache.invalidate()" [disabled]="ls.loading()"><span nz-icon nzType="reload" nzTheme="outline"></span>Refresh</button>
    </app-page-header>

    <nav class="views" aria-label="Payment state">
      @for (t of tabs; track t.value) {
        <button type="button" class="view" [class.on]="activeTab() === t.value" [attr.aria-pressed]="activeTab() === t.value" (click)="ls.onFilter(t.value)">
          {{ t.label }}<b class="tabular">{{ count(t.value) }}</b>
        </button>
      }
    </nav>

    <section class="bar">
      <nz-input-group class="search" [nzPrefix]="searchIcon">
        <input nz-input type="search" placeholder="Search booking, customer, email or phone" [ngModel]="ls.searchText()" (ngModelChange)="ls.onSearch($event)" aria-label="Search unpaid and failed bookings" />
      </nz-input-group>
      <ng-template #searchIcon><span nz-icon nzType="search" nzTheme="outline"></span></ng-template>
    </section>

    <section class="list-card">
      <nz-spin [nzSpinning]="ls.loading()">
        <app-bookings-table [rows]="ls.rows()" mode="issues" [loading]="ls.loading()" [selectedId]="open()" (pick)="openBooking($event)">
          <b>{{ ls.failed() ? 'Could not load bookings' : 'Nothing to follow up' }}</b>
          <div>{{ emptyHint() }}</div>
        </app-bookings-table>
      </nz-spin>
      <footer class="foot">
        <span>{{ ls.total() ? 'Showing ' + from() + '–' + to() + ' of ' + (ls.total() | number) : '' }}</span>
        @if (ls.total() > ls.pageSize) { <nz-pagination [nzPageIndex]="ls.page()" [nzTotal]="ls.total()" [nzPageSize]="ls.pageSize" [nzShowSizeChanger]="false" (nzPageIndexChange)="ls.onPage($event)" /> }
      </footer>
    </section>

    <app-booking-drawer [bookingId]="open() || null" [navLabel]="navLabel()" [hasPrev]="hasPrev()" [hasNext]="hasNext()" (prev)="step(-1)" (next)="step(1)" (closed)="closeBooking()" (changed)="cache.invalidate()" />
  `,
  styles: `
    .views { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .view { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border: 1px solid var(--bp-line-strong); border-radius: 99px; background: var(--bp-surface); color: var(--bp-ink-2); font: inherit; font-size: 13px; cursor: pointer; }
    .view:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .view b { font-weight: 600; color: var(--bp-muted); min-width: 10px; }
    .view.on { background: var(--bp-brand); border-color: var(--bp-brand); color: #fff; } .view.on b { color: #cfe6e1; }
    .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
    .search { width: 320px; max-width: 100%; }
    .list-card { padding: 0; }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 18px; border-top: 1px solid var(--bp-line); color: var(--bp-muted); font-size: 13px; }
    .tabular { white-space: nowrap; }
  `,
})
export class UnpaidList {
  private readonly api = inject(Api);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly cache = inject(DataCache);
  protected readonly tabs = TABS;

  // Same cache keys as the sidebar badge and the Command center alert, so each number is fetched once.
  private readonly unpaid = liveQuery('count:unpaid', () => this.api.bookingCount({ paymentStatus: 'pending' }));
  private readonly failed = liveQuery('count:failed', () => this.api.bookingCount({ paymentStatus: 'failed' }));
  private readonly refunded = liveQuery('count:refunded', () => this.api.bookingCount({ paymentStatus: 'refunded' }));

  /** `paymentStatus` in the URL picks the tab (none = All), so the old "unpaid" links keep working. */
  protected readonly ls = listState<Booking>({
    pageSize: 10,
    filterParam: 'paymentStatus',
    fetch: (q) => {
      const search = q.search.trim() || undefined;
      const page = (rows: Booking[]) => ({ items: rows.slice((q.page - 1) * 10, q.page * 10), total: rows.length });
      if (NON_PAID.includes(q.filter)) {
        return this.api.bookings(q.page, 10, { paymentStatus: q.filter, search }).pipe(map((r) => ({ items: r.result.data, total: r.result.totalCount })));
      }
      // "All": the list endpoint takes one payment status at a time, so merge the three (a small set) and page here, newest first.
      return forkJoin(NON_PAID.map((s) => this.api.allBookings({ paymentStatus: s, search }))).pipe(
        map((lists) => page(lists.flat().sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0)))),
      );
    },
  });

  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly open = computed(() => this.params().get('open') ?? '');

  protected readonly activeTab = computed(() => (NON_PAID.includes(this.ls.filter()) ? this.ls.filter() : ''));
  private readonly openIndex = computed(() => this.ls.rows().findIndex((r) => r._id === this.open()));
  protected readonly navLabel = computed(() => (this.openIndex() >= 0 ? `${this.openIndex() + 1} of ${this.ls.rows().length}` : ''));
  protected readonly hasPrev = computed(() => this.openIndex() > 0);
  protected readonly hasNext = computed(() => this.openIndex() >= 0 && this.openIndex() < this.ls.rows().length - 1);
  protected readonly followUp = computed(() => (valueOf(this.unpaid()) ?? 0) + (valueOf(this.failed()) ?? 0));
  protected readonly subtitle = computed(() => {
    if (this.unpaid().state !== 'ready' && this.failed().state !== 'ready') return 'Loading…';
    const n = this.followUp();
    return `${n} need${n === 1 ? 's' : ''} follow-up. These are not paid bookings, so they are not in the Bookings list.`;
  });
  protected readonly from = computed(() => (this.ls.page() - 1) * this.ls.pageSize + 1);
  protected readonly to = computed(() => Math.min(this.ls.page() * this.ls.pageSize, this.ls.total()));
  protected readonly emptyHint = computed(() => {
    if (this.ls.search()) return `No ${this.ls.filter() ? this.tabs.find((t) => t.value === this.ls.filter())?.label.toLowerCase() : 'unpaid, failed or refunded'} bookings match “${this.ls.search()}”.`;
    return this.ls.filter() ? 'No bookings in this state.' : 'Every booking is paid.';
  });

  protected count(value: string): string {
    const states = { pending: this.unpaid(), failed: this.failed(), refunded: this.refunded() };
    if (value) {
      const s = states[value as keyof typeof states];
      return s.state === 'ready' ? String(s.value) : '–';
    }
    const all = Object.values(states);
    return all.every((s) => s.state === 'ready') ? String(all.reduce((a, s) => a + (s.state === 'ready' ? s.value : 0), 0)) : '–';
  }

  protected openBooking(id: string): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: id }, queryParamsHandling: 'merge' });
  }

  protected step(delta: -1 | 1): void {
    const r = this.ls.rows()[this.openIndex() + delta];
    if (r) void this.router.navigate([], { relativeTo: this.route, queryParams: { open: r._id }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected closeBooking(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
