import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { Subject, catchError, debounceTime, distinctUntilChanged, forkJoin, map, of, skip, switchMap, tap } from 'rxjs';
import { Api } from '../../core/api/api';
import { Booking, BookingFilters } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { liveQuery } from '../../core/data/live-query';
import { addDays, dayMonth, todayYmd } from '../../core/dates';
import { PageHeader } from '../../shared/page-header';
import { BookingDrawer } from './booking-drawer';
import { BookingsTable, groupByDay } from './bookings-table';

/** Ready-made views: each is just a set of the filters the list already supports, so it works through the URL. */
interface View {
  key: string;
  label: string;
  params: Record<string, string>;
  countKey: string;
}

type Menu = 'filters' | 'date' | null;

const LS_COMPACT = 'bp.bookings.compact';
const LS_GROUP = 'bp.bookings.group';

/**
 * Bookings = PAID bookings only. Unpaid, failed and refunded ones live on their own screen (Unpaid & failed),
 * so this list never mixes abandoned checkouts in with real sessions. The `paymentStatus=paid` filter is always
 * added to the request and is not part of the URL.
 */
@Component({
  selector: 'app-bookings-list',
  imports: [FormsModule, DecimalPipe, RouterLink, NzInputModule, NzButtonModule, NzIconModule, NzPaginationModule, NzSpinModule, PageHeader, BookingsTable, BookingDrawer],
  template: `
    <app-page-header title="Bookings" [subtitle]="subtitle()">
      <button nz-button (click)="refresh()" [disabled]="loading()"><span nz-icon nzType="reload" nzTheme="outline"></span>Refresh</button>
    </app-page-header>

    <nav class="views" aria-label="Saved views">
      @for (v of views; track v.key; let i = $index) {
        <button type="button" class="view" [class.on]="activeView() === v.key" [attr.aria-pressed]="activeView() === v.key" (click)="goView(v)">
          {{ v.label }}<b class="tabular">{{ viewCount(i) }}</b>
        </button>
      }
    </nav>

    <section class="bar" aria-label="Filters">
      <nz-input-group class="search" [nzPrefix]="searchIcon">
        <input nz-input type="search" placeholder="Search booking, customer, email or phone" [ngModel]="search()" (ngModelChange)="onSearch($event)" aria-label="Search paid bookings" />
      </nz-input-group>
      <ng-template #searchIcon><span nz-icon nzType="search" nzTheme="outline"></span></ng-template>

      <div class="menu">
        <button type="button" class="btn" [class.on]="menu() === 'filters'" aria-haspopup="true" [attr.aria-expanded]="menu() === 'filters'" (click)="toggleMenu('filters')">
          Filters @if (filterCount()) { <span class="cnt">{{ filterCount() }}</span> } <i class="caret">▾</i>
        </button>
        @if (menu() === 'filters') {
          <div class="pop" role="group" aria-label="Filter options">
            <h6>Booking status</h6>
            @for (o of statusOptions; track o.value) { <button type="button" class="opt" [class.on]="bookingStatus() === o.value" (click)="toggleFilter(bookingStatus, o.value)">{{ o.label }}</button> }
            <h6>Pottery tracking</h6>
            @for (o of trackingOptions; track o.value) { <button type="button" class="opt" [class.on]="trackingStatus() === o.value" (click)="toggleFilter(trackingStatus, o.value)">{{ o.label }}</button> }
          </div>
        }
      </div>

      <div class="menu">
        <button type="button" class="btn" [class.on]="menu() === 'date'" aria-haspopup="true" [attr.aria-expanded]="menu() === 'date'" (click)="toggleMenu('date')">
          Date: <b>{{ dateLabel() }}</b> <i class="caret">▾</i>
        </button>
        @if (menu() === 'date') {
          <div class="pop" role="group" aria-label="Session date">
            <h6>Session date</h6>
            @for (p of datePresets; track p.key) { <button type="button" class="opt" [class.on]="datePreset() === p.key" (click)="setPreset(p.key)">{{ p.label }}</button> }
            <h6>Custom range</h6>
            <div class="range">
              <label>From<input type="date" [ngModel]="startDate()" (ngModelChange)="setCustom('start', $event)" /></label>
              <label>To<input type="date" [ngModel]="endDate()" [min]="startDate()" (ngModelChange)="setCustom('end', $event)" /></label>
            </div>
          </div>
        }
      </div>

      <span class="grow"></span>
      <button type="button" class="btn tgl" [class.on]="compact()" [attr.aria-pressed]="compact()" (click)="toggleCompact()">Compact</button>
      <button type="button" class="btn tgl" [class.on]="grouped()" [attr.aria-pressed]="grouped()" (click)="toggleGroup()">Group by date</button>
    </section>

    @if (chips().length) {
      <div class="chips" aria-label="Active filters">
        @for (c of chips(); track c.key) {
          <span class="chip">{{ c.label }}<button type="button" (click)="removeChip(c.key)" [attr.aria-label]="'Remove filter ' + c.label">✕</button></span>
        }
        @if (chips().length > 1) { <button type="button" class="clear" (click)="clearFilters()">Clear all</button> }
      </div>
    }

    @if (otherMatches() > 0) {
      <div class="hint" role="status">
        <span>{{ otherMatches() }} unpaid, failed or refunded booking{{ otherMatches() === 1 ? '' : 's' }} also match “{{ search().trim() }}”.</span>
        <a routerLink="/unpaid" [queryParams]="{ search: search().trim() }">View {{ otherMatches() === 1 ? 'it' : 'them' }}</a>
      </div>
    }

    <section class="list-card">
      <nz-spin [nzSpinning]="loading()">
        <app-bookings-table [rows]="rows()" mode="paid" [grouped]="grouped()" [compact]="compact()" [loading]="loading()" [selectedId]="open()" (pick)="openBooking($event)">
          <b>{{ hasFilters() ? 'No paid bookings match these filters' : 'No paid bookings yet' }}</b>
          @if (hasFilters()) { <div>Try a different date, or <button type="button" class="clear" (click)="clearFilters()">clear all filters</button>.</div> }
        </app-bookings-table>
      </nz-spin>
      <footer class="foot">
        <span>{{ total() ? 'Showing ' + from() + '–' + to() + ' of ' + (total() | number) : '' }}</span>
        @if (total() > pageSize()) { <nz-pagination [nzPageIndex]="page()" [nzTotal]="total()" [nzPageSize]="pageSize()" [nzShowSizeChanger]="false" (nzPageIndexChange)="onPage($event)" /> }
      </footer>
    </section>

    <app-booking-drawer [bookingId]="open() || null" [navLabel]="navLabel()" [hasPrev]="hasPrev()" [hasNext]="hasNext()" (prev)="step(-1)" (next)="step(1)" (closed)="closeBooking()" (changed)="onChanged()" />
  `,
  styles: `
    .views { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .view { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border: 1px solid var(--bp-line-strong); border-radius: 99px; background: var(--bp-surface); color: var(--bp-ink-2); font: inherit; font-size: 13px; cursor: pointer; }
    .view:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .view b { font-weight: 600; color: var(--bp-muted); min-width: 10px; }
    .view.on { background: var(--bp-brand); border-color: var(--bp-brand); color: #fff; } .view.on b { color: #cfe6e1; }
    .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
    .search { width: 320px; max-width: 100%; } .grow { flex: 1; }
    .menu { position: relative; }
    .btn { display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 14px; border: 1px solid var(--bp-line-strong); border-radius: 9px; background: var(--bp-surface); font: inherit; font-size: 13px; font-weight: 500; color: var(--bp-ink); cursor: pointer; }
    .btn:hover, .btn.on { border-color: var(--bp-brand); color: var(--bp-brand); } .btn.tgl.on { background: var(--bp-brand-soft); font-weight: 600; }
    .btn b { font-weight: 600; } .caret { font-style: normal; font-size: 10px; color: var(--bp-muted); }
    .cnt { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 99px; background: var(--bp-brand); color: #fff; font-size: 11px; font-weight: 600; }
    .pop { position: absolute; z-index: 40; top: 42px; left: 0; min-width: 232px; padding: 8px; background: var(--bp-surface); border: 1px solid var(--bp-line-strong); border-radius: 12px; box-shadow: 0 12px 32px rgba(10, 24, 20, .16); }
    .pop h6 { margin: 8px 8px 4px; font-size: 11px; letter-spacing: .07em; text-transform: uppercase; color: var(--bp-muted); font-weight: 600; }
    .opt { display: flex; width: 100%; align-items: center; justify-content: space-between; padding: 7px 10px; border: 0; border-radius: 8px; background: none; font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; }
    .opt:hover { background: var(--bp-bg); } .opt.on { color: var(--bp-brand); font-weight: 600; } .opt.on::after { content: '✓'; }
    .range { display: grid; gap: 8px; padding: 4px 8px 8px; } .range label { display: grid; gap: 3px; font-size: 12px; color: var(--bp-muted); }
    .range input { height: 34px; padding: 0 8px; border: 1px solid var(--bp-line-strong); border-radius: 8px; font: inherit; color: var(--bp-ink); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 12px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px 0 11px; border-radius: 99px; background: var(--bp-brand-soft); color: var(--bp-brand); font-size: 12.5px; font-weight: 550; }
    .chip button { width: 18px; height: 18px; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; line-height: 1; } .chip button:hover { background: rgba(8, 70, 61, .14); }
    .clear { border: 0; background: none; color: var(--bp-brand); text-decoration: underline; font: inherit; font-size: 12.5px; cursor: pointer; padding: 0; }
    .hint { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; padding: 9px 12px; border: 1px solid #f0d9ac; border-radius: 10px; background: var(--bp-warn-soft); color: #7a4a00; font-size: 13px; }
    .hint a { color: var(--bp-brand); font-weight: 600; text-decoration: underline; }
    .list-card { padding: 0; }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 18px; border-top: 1px solid var(--bp-line); color: var(--bp-muted); font-size: 13px; }
    .tabular { white-space: nowrap; }
  `,
})
export class BookingsList {
  private readonly api = inject(Api);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cache = inject(DataCache);

  protected readonly compact = signal(localStorage.getItem(LS_COMPACT) === '1');
  protected readonly grouped = signal(localStorage.getItem(LS_GROUP) === '1');
  /** Grouping needs more rows per page to be useful; compact fits more rows on screen. */
  protected readonly pageSize = computed(() => (this.grouped() ? 30 : this.compact() ? 20 : 10));
  protected readonly page = signal(1);
  /** Id of the booking shown in the drawer (kept in the URL as `open`). */
  protected readonly open = signal('');
  protected readonly menu = signal<Menu>(null);

  protected readonly search = signal('');
  protected readonly bookingStatus = signal('');
  protected readonly trackingStatus = signal('');
  protected readonly startDate = signal('');
  protected readonly endDate = signal('');

  protected readonly rows = signal<Booking[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);

  // Only statuses a PAID booking can have. (Nothing in the system ever sets "cancelled".)
  protected readonly statusOptions = [['confirmed', 'Confirmed'], ['completed', 'Completed'], ['collected', 'Collected']].map(([value, label]) => ({ value, label }));
  protected readonly trackingOptions = [
    ['none', 'Not started'], ['created', 'Created'], ['drying', 'Drying'], ['firing', 'Firing'], ['painting', 'Painting'],
    ['delay', 'Delayed'], ['ready', 'Ready for collection'], ['collected', 'Collected'], ['discarded', 'Discarded'],
  ].map(([value, label]) => ({ value, label }));
  protected readonly datePresets = [{ key: 'any', label: 'Any date' }, { key: 'today', label: 'Today' }, { key: 'tomorrow', label: 'Tomorrow' }, { key: 'week', label: 'Next 7 days' }];

  protected readonly views: View[] = ((): View[] => {
    const t = todayYmd();
    return [
      { key: 'all', label: 'All paid', params: {}, countKey: 'count:paid' },
      { key: 'today', label: 'Today', params: { startDate: t, endDate: t }, countKey: `count:paid:today:${t}` },
      { key: 'week', label: 'Next 7 days', params: { startDate: t, endDate: addDays(t, 6) }, countKey: `count:paid:week:${t}` },
      { key: 'ready', label: 'Ready to collect', params: { trackingStatus: 'ready' }, countKey: 'count:paid:ready' },
      { key: 'delayed', label: 'Delayed', params: { trackingStatus: 'delay' }, countKey: 'count:paid:delayed' },
    ];
  })();

  private readonly counts = this.views.map((v) => liveQuery(v.countKey, () => this.api.bookingCount({ paymentStatus: 'paid', ...v.params }), 120_000));

  /** The view whose filters exactly match the current ones (no search, no extra filters), or null for custom filters. */
  protected readonly activeView = computed(() => {
    if (this.search() || this.bookingStatus()) return null;
    return (
      this.views.find(
        (v) => (v.params['trackingStatus'] ?? '') === this.trackingStatus() && (v.params['startDate'] ?? '') === this.startDate() && (v.params['endDate'] ?? '') === this.endDate(),
      )?.key ?? null
    );
  });

  protected readonly datePreset = computed(() => {
    const s = this.startDate(), e = this.endDate(), t = todayYmd();
    if (!s && !e) return 'any';
    if (s === t && e === t) return 'today';
    if (s === addDays(t, 1) && e === addDays(t, 1)) return 'tomorrow';
    if (s === t && e === addDays(t, 6)) return 'week';
    return 'custom';
  });
  protected readonly dateLabel = computed(() => {
    const p = this.datePreset();
    if (p === 'custom') return this.startDate() === this.endDate() ? dayMonth(this.startDate()) : `${dayMonth(this.startDate())} – ${dayMonth(this.endDate())}`;
    return { any: 'Any', today: 'Today', tomorrow: 'Tomorrow', week: 'Next 7 days' }[p];
  });

  protected readonly filterCount = computed(() => [this.bookingStatus(), this.trackingStatus()].filter(Boolean).length);
  protected readonly chips = computed(() => {
    const c: { key: string; label: string }[] = [];
    if (this.datePreset() !== 'any') c.push({ key: 'date', label: `Date: ${this.dateLabel()}` });
    if (this.bookingStatus()) c.push({ key: 'status', label: `Status: ${this.statusOptions.find((o) => o.value === this.bookingStatus())?.label ?? this.bookingStatus()}` });
    if (this.trackingStatus()) c.push({ key: 'tracking', label: `Pottery: ${this.trackingOptions.find((o) => o.value === this.trackingStatus())?.label ?? this.trackingStatus()}` });
    return c;
  });
  protected readonly hasFilters = computed(() => !!this.search().trim() || this.chips().length > 0);
  protected readonly subtitle = computed(() => (this.loading() && !this.rows().length ? 'Loading…' : `${this.total()} paid booking${this.total() === 1 ? '' : 's'}${this.search().trim() ? ` matching “${this.search().trim()}”` : ''}`));
  /** Rows in the order they appear on screen, so the drawer's ↑ ↓ arrows follow what you see (including Group by date). */
  private readonly ordered = computed(() => (this.grouped() ? groupByDay(this.rows()).flatMap((g) => g.rows) : this.rows()));
  private readonly openIndex = computed(() => this.ordered().findIndex((r) => r._id === this.open()));
  protected readonly navLabel = computed(() => (this.openIndex() >= 0 ? `${this.openIndex() + 1} of ${this.ordered().length}` : ''));
  protected readonly hasPrev = computed(() => this.openIndex() > 0);
  protected readonly hasNext = computed(() => this.openIndex() >= 0 && this.openIndex() < this.ordered().length - 1);
  protected readonly from = computed(() => (this.page() - 1) * this.pageSize() + 1);
  protected readonly to = computed(() => Math.min(this.page() * this.pageSize(), this.total()));

  /** How many NON-paid bookings also match the search text, so nothing is "lost" by the paid-only list (total − paid). */
  protected readonly otherMatches = toSignal(
    toObservable(this.search).pipe(
      map((s) => s.trim()),
      debounceTime(450),
      distinctUntilChanged(),
      switchMap((q) =>
        q.length < 2
          ? of(0)
          : forkJoin([this.api.bookingCount({ search: q }), this.api.bookingCount({ search: q, paymentStatus: 'paid' })]).pipe(
              map(([all, paid]) => Math.max(0, all - paid)),
              catchError(() => of(0)),
            ),
      ),
    ),
    { initialValue: 0 },
  );

  private readonly query$ = new Subject<void>();
  private readonly searchInput$ = new Subject<void>();
  private started = false;
  private background = false;

  private filters(): BookingFilters {
    const f: BookingFilters = {
      search: this.search().trim() || undefined,
      bookingStatus: this.bookingStatus() || undefined,
      trackingStatus: this.trackingStatus() || undefined,
      paymentStatus: 'paid',
    };
    if (this.startDate() && this.endDate()) {
      f.startDate = this.startDate();
      f.endDate = this.endDate();
    }
    return f;
  }

  /* The URL is the source of truth for filters, so a view can be bookmarked, shared, or opened from an alert or the palette. */
  private state() {
    return {
      search: this.search().trim(),
      bookingStatus: this.bookingStatus(),
      trackingStatus: this.trackingStatus(),
      startDate: this.startDate(),
      endDate: this.endDate(),
      page: this.page(),
      open: this.open(),
    };
  }

  private parse(m: ParamMap) {
    const page = Number(m.get('page') ?? 1);
    const start = m.get('startDate') ?? '', end = m.get('endDate') ?? '';
    const norm = (v: string | null) => (v && v !== 'All' ? v : '');
    return {
      search: m.get('search') ?? '',
      bookingStatus: norm(m.get('bookingStatus')),
      trackingStatus: norm(m.get('trackingStatus')),
      startDate: start && end ? start : '',
      endDate: start && end ? end : '',
      page: Number.isInteger(page) && page > 0 ? page : 1,
      open: m.get('open') ?? '',
    };
  }

  private apply(s: ReturnType<BookingsList['parse']>): void {
    this.search.set(s.search);
    this.bookingStatus.set(s.bookingStatus);
    this.trackingStatus.set(s.trackingStatus);
    this.startDate.set(s.startDate);
    this.endDate.set(s.endDate);
    this.page.set(s.page);
    this.open.set(s.open);
  }

  private commit(): void {
    this.syncUrl();
    this.query$.next();
  }

  /** Writes the current state to the URL. Opening a booking adds a history entry so Back closes it; filter changes replace. */
  private syncUrl(replaceUrl = true): void {
    const s = this.state();
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl,
      queryParams: {
        search: s.search || undefined,
        bookingStatus: s.bookingStatus || undefined,
        trackingStatus: s.trackingStatus || undefined,
        startDate: s.startDate || undefined,
        endDate: s.endDate || undefined,
        page: s.page > 1 ? s.page : undefined,
        open: s.open || undefined,
      },
    });
  }

  constructor() {
    this.query$
      .pipe(
        // Background refreshes (auto-refresh, global refresh button) reload quietly: no spinner, rows stay put.
        tap(() => {
          if (!this.background) this.loading.set(true);
          this.background = false;
        }),
        switchMap(() => this.api.bookings(this.page(), this.pageSize(), this.filters()).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (res?.success) {
          this.rows.set(res.result.data);
          this.total.set(res.result.totalCount);
        } else {
          this.rows.set([]);
          this.total.set(0);
        }
        this.loading.set(false);
      });

    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.page.set(1);
      this.commit();
    });

    toObservable(this.cache.version)
      .pipe(skip(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.background = true;
        this.query$.next();
      });

    // Subscribed last: its first emission fires query$, which must already have a listener.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => {
      const incoming = this.parse(m);
      const current = this.state();
      const differs = JSON.stringify(incoming) !== JSON.stringify(current);
      // Our own URL updates echo back here; only react to genuinely different state (alerts, views, palette, back button).
      if (differs) this.apply(incoming);
      const first = !this.started;
      this.started = true;
      // Opening or closing the drawer changes the URL but not the rows, so it must not refetch the list.
      const rowsChanged = JSON.stringify({ ...incoming, open: '' }) !== JSON.stringify({ ...current, open: '' });
      if (first || (differs && rowsChanged)) this.query$.next();
    });
  }

  @HostListener('document:click', ['$event'])
  protected onDocClick(e: Event): void {
    if (this.menu() && !(e.target as HTMLElement | null)?.closest('.menu')) this.menu.set(null);
  }
  @HostListener('document:keydown.escape')
  protected onEsc(): void { this.menu.set(null); }

  protected toggleMenu(m: Exclude<Menu, null>): void { this.menu.update((c) => (c === m ? null : m)); }

  protected openBooking(id: string): void {
    this.open.set(id);
    this.syncUrl(false);
  }

  /** Previous / next booking on this page: replaces the history entry so Back still closes the drawer in one step. */
  protected step(delta: -1 | 1): void {
    const r = this.ordered()[this.openIndex() + delta];
    if (!r) return;
    this.open.set(r._id);
    this.syncUrl(true);
  }

  protected closeBooking(): void {
    this.open.set('');
    this.syncUrl(true);
  }

  /** A tracking action changed something: refresh this list, the view counts and the Command center. */
  protected onChanged(): void { this.cache.invalidate(); }

  protected goView(v: View): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: v.params });
  }

  protected viewCount(i: number): string {
    const c = this.counts[i]();
    return c.state === 'ready' ? String(c.value) : '–';
  }

  protected onSearch(v: string): void {
    this.search.set(v ?? '');
    this.searchInput$.next();
  }

  protected onPage(p: number): void {
    if (p === this.page()) return;
    this.page.set(p);
    this.commit();
  }

  protected toggleFilter(target: { (): string; set(v: string): void }, value: string): void {
    target.set(target() === value ? '' : value);
    this.page.set(1);
    this.commit();
  }

  protected setPreset(key: string): void {
    const t = todayYmd();
    const [s, e] = { any: ['', ''], today: [t, t], tomorrow: [addDays(t, 1), addDays(t, 1)], week: [t, addDays(t, 6)] }[key] ?? ['', ''];
    this.startDate.set(s);
    this.endDate.set(e);
    this.menu.set(null);
    this.page.set(1);
    this.commit();
  }

  /** The list only filters by date when both ends are set, so choosing one end fills the other. */
  protected setCustom(which: 'start' | 'end', value: string): void {
    if (!value) return;
    if (which === 'start') {
      this.startDate.set(value);
      if (!this.endDate() || this.endDate() < value) this.endDate.set(value);
    } else {
      this.endDate.set(value);
      if (!this.startDate() || this.startDate() > value) this.startDate.set(value);
    }
    this.page.set(1);
    this.commit();
  }

  protected removeChip(key: string): void {
    if (key === 'date') { this.startDate.set(''); this.endDate.set(''); }
    else if (key === 'status') this.bookingStatus.set('');
    else this.trackingStatus.set('');
    this.page.set(1);
    this.commit();
  }

  protected clearFilters(): void {
    this.search.set('');
    this.bookingStatus.set('');
    this.trackingStatus.set('');
    this.startDate.set('');
    this.endDate.set('');
    this.page.set(1);
    this.commit();
  }

  protected toggleCompact(): void {
    this.compact.update((v) => !v);
    localStorage.setItem(LS_COMPACT, this.compact() ? '1' : '0');
    this.page.set(1);
    this.commit();
  }

  protected toggleGroup(): void {
    this.grouped.update((v) => !v);
    localStorage.setItem(LS_GROUP, this.grouped() ? '1' : '0');
    this.page.set(1);
    this.commit();
  }

  protected refresh(): void { this.query$.next(); }
}
