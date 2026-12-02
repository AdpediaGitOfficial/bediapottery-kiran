import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { map } from 'rxjs';
import { Api } from '../../core/api/api';
import { BlockedTime, Booking } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { Load, liveQuery } from '../../core/data/live-query';
import { addDays, dayMonth, minutesOfDay, todayYmd, weekdayShort } from '../../core/dates';
import { SessionService } from '../../core/session.service';
import { Badge } from '../../shared/badge';
import { confirmDelete } from '../../shared/confirm-delete';
import { LineChart } from '../../shared/line-chart';
import { PageHeader } from '../../shared/page-header';

type Tone = 'bad' | 'warn' | 'ok' | 'none';

interface Alert {
  id: string;
  label: string;
  count: number | null;
  sub: string;
  tone: Tone;
  query: Params | null;
  error: boolean;
}

interface Kpi {
  label: string;
  icon: string;
  value: string | null;
  note: string;
  delta: number | null;
  deltaLabel: string;
}

/** One session on today's timeline: bookings at the same start time (and workshop, when the API tells us which). */
interface SessionRow {
  kind: 'session';
  key: string;
  startMin: number;
  time: string;
  duration: string;
  title: string;
  bookings: Booking[];
  guests: number;
  unpaid: number;
  capacity: number | null;
  fill: number;
  level: 'ok' | 'hi' | 'full';
  seatLabel: string;
  link: Params;
}
/** A blocked window from Block slots, shown in its place on the timeline. */
interface BlockRow { kind: 'block'; key: string; startMin: number; time: string; sub: string; reason: string; block: BlockedTime }
type TimelineRow = SessionRow | BlockRow;

const pad = (n: number) => String(n).padStart(2, '0');
/** "10:30 AM" / "2:00 PM" / "14:00" → "10:30" / "14:00" (24-hour, like the reference). */
const clock = (t?: string) => { const m = minutesOfDay(t); return m >= 99_999 ? (t || '—') : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };

const money = (n: number) => `AED ${Math.round(n).toLocaleString('en-US')}`;
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

@Component({
  selector: 'app-command-center',
  imports: [NgTemplateOutlet, RouterLink, NzIconModule, NzSkeletonModule, NzModalModule, NzNotificationModule, PageHeader, Badge, LineChart],
  template: `
    <app-page-header [title]="'Good ' + greeting + ', ' + firstName()" [subtitle]="dateLabel + ' · what needs you today.'" />

    <section class="alerts" aria-label="Needs attention">
      @for (a of alerts(); track a.id) {
        @if (a.query) {
          <a class="alert" [class]="'alert ' + a.tone" [routerLink]="a.id === 'unpaid' ? '/unpaid' : '/bookings'" [queryParams]="a.query">
            <ng-container *ngTemplateOutlet="alertBody; context: { $implicit: a }" />
            <span class="go">Review →</span>
          </a>
        } @else {
          <div class="alert" [class]="'alert ' + a.tone"><ng-container *ngTemplateOutlet="alertBody; context: { $implicit: a }" /></div>
        }
      }
    </section>
    <ng-template #alertBody let-a>
      <b class="tabular">@if (a.count === null) { {{ a.error ? '–' : '…' }} } @else { {{ a.count }} }</b>
      <span class="at"><strong>{{ a.label }}</strong><small>{{ a.error ? 'Could not load' : a.sub }}</small></span>
    </ng-template>

    <section class="kpis" aria-label="Key figures">
      @for (k of kpis(); track k.label) {
        <article class="card kpi">
          <span class="ico"><span nz-icon [nzType]="k.icon" nzTheme="outline"></span></span>
          <div class="body">
            <span class="l">{{ k.label }}</span>
            @if (k.value === null) { <nz-skeleton [nzActive]="true" [nzParagraph]="false" [nzTitle]="{ width: '60%' }" /> }
            @else { <strong class="v tabular">{{ k.value }}</strong> }
            @if (k.delta !== null) {
              <span class="delta" [class.up]="k.delta > 0" [class.dn]="k.delta < 0">{{ k.delta > 0 ? '▲' : k.delta < 0 ? '▼' : '•' }} {{ k.delta < 0 ? -k.delta : k.delta }}% {{ k.deltaLabel }}</span>
            } @else if (k.note) { <span class="note">{{ k.note }}</span> }
          </div>
        </article>
      }
    </section>

    <section class="grid">
      <article class="card today">
        <header class="hd"><h3>Today · {{ shortDate }}</h3>
          @if (timeline(); as tl) { <span class="mut">{{ plural(sessionCount(), 'session') }} · {{ plural(todayGuests(), 'guest') }}@if (blockCount()) { · {{ plural(blockCount(), 'block') }} }</span> }
        </header>
        @if (!timeline()) {
          @if (upcoming().state === 'error') { <p class="mut">Could not load today's bookings. <button class="link" (click)="refresh()">Try again</button></p> }
          @else { <nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 4 }" /> }
        } @else if (!timeline()!.length) {
          <div class="empty"><strong>No sessions today</strong><span>Bookings for today will appear here as they come in.</span></div>
        } @else {
          @for (r of timeline()!; track r.key) {
            @if (r.kind === 'session') {
              <div class="sess">
                <div class="t tabular">{{ r.time }}<small>{{ r.duration }}</small></div>
                <div class="info">
                  <strong class="st">{{ r.title }}</strong>
                  <div class="chips">
                    @for (b of r.bookings; track b._id) {
                      <a class="chip" routerLink="/bookings" [queryParams]="{ startDate: today, endDate: today, open: b._id }">{{ name(b) }} ×{{ b.totalPeople ?? 1 }}</a>
                    }
                  </div>
                </div>
                <div class="cap">
                  @if (r.capacity) { <span class="seat" aria-hidden="true"><i [class]="r.level" [style.width.%]="r.fill"></i></span> }
                  <span class="seats">{{ r.seatLabel }}</span>
                </div>
                <div class="act">
                  @if (r.unpaid) { <app-badge tone="warn">{{ r.unpaid }} unpaid</app-badge> } @else { <app-badge tone="ok">Paid</app-badge> }
                  <a class="open" routerLink="/bookings" [queryParams]="r.link">Open</a>
                </div>
              </div>
            } @else {
              <div class="sess blk">
                <div class="t tabular">{{ r.time }}<small>blocked</small></div>
                <div class="info"><strong class="st">{{ r.reason }}</strong></div>
                <div class="cap"><span class="seats">{{ r.sub }}</span></div>
                <div class="act"><button type="button" class="open" (click)="unblock(r.block)">Unblock</button></div>
              </div>
            }
          }
        }
      </article>

      <article class="card">
        <header class="hd"><h3>Next 7 days</h3>
          @if (week(); as w) { <span class="mut">{{ plural(weekTotal(), 'booking') }}</span> }
        </header>
        @if (!week()) {
          <nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 5 }" />
        } @else {
          @for (d of week()!; track d.date; let i = $index) {
            <a class="day" routerLink="/bookings" [queryParams]="{ startDate: d.date, endDate: d.date }">
              <span class="dn2">{{ i === 0 ? 'Today' : d.label }}<small>{{ d.day }}</small></span>
              <span class="bar"><i [style.width.%]="(d.count / weekMax()) * 100"></i></span>
              <b class="tabular">{{ d.count }}</b>
            </a>
          }
          @if (quietDays().length) { <p class="hint">No bookings yet on {{ quietDays().join(', ') }}.</p> }
        }
      </article>
    </section>

    <article class="card" style="margin-top:14px">
      <header class="hd"><h3>New registrations</h3><span class="mut">Daily, current month</span></header>
      @switch (chart().state) {
        @case ('loading') { <nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 6 }" /> }
        @case ('error') { <p class="mut">Chart unavailable right now.</p> }
        @default { <app-line-chart [data]="points()" ariaLabel="New registrations per day" /> }
      }
    </article>
  `,
  styles: `
    .alerts { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-bottom: 14px; }
    .alert { display: flex; align-items: center; gap: 14px; padding: 14px 16px; background: var(--bp-surface); border: 1px solid var(--bp-line); border-left: 4px solid var(--bp-line-strong); border-radius: var(--bp-radius); color: inherit; text-decoration: none; box-shadow: var(--bp-shadow); }
    a.alert:hover { border-color: var(--bp-brand); }
    .alert.bad { border-left-color: var(--bp-bad); } .alert.warn { border-left-color: var(--bp-warn); } .alert.ok { border-left-color: var(--bp-brand); }
    .alert b { font-size: 26px; line-height: 1; font-weight: 650; min-width: 28px; }
    .at { display: flex; flex-direction: column; flex: 1; min-width: 0; } .at small { color: var(--bp-muted); font-size: 12px; }
    .go { font-size: 12px; font-weight: 600; color: var(--bp-brand); white-space: nowrap; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 14px; }
    .card { background: var(--bp-surface); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: var(--bp-shadow); padding: 18px; }
    .kpi { display: flex; gap: 14px; align-items: center; }
    .ico { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; font-size: 20px; flex: none; background: var(--bp-brand-soft); color: var(--bp-brand); }
    .body { display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 2px; } .l { color: var(--bp-muted); font-size: 12.5px; }
    .v { font-size: 24px; font-weight: 650; line-height: 1.2; } .note { color: var(--bp-muted); font-size: 12px; }
    .delta { align-self: flex-start; font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 99px; background: #eceff0; color: var(--bp-ink-2); }
    .delta.up { background: var(--bp-ok-soft); color: var(--bp-ok); } .delta.dn { background: var(--bp-bad-soft); color: var(--bp-bad); }
    .grid { display: grid; grid-template-columns: minmax(0, 2.1fr) minmax(0, 1fr); gap: 14px; }
    .hd { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    h3 { font-size: 15px; font-weight: 600; } .mut { color: var(--bp-muted); font-size: 12.5px; }
    .grid { align-items: start; }
    .today .hd { margin-bottom: 4px; }
    .sess { display: grid; grid-template-columns: 68px minmax(0, 1fr) 176px 152px; gap: 16px; align-items: center; padding: 16px 0; border-top: 1px solid var(--bp-line); }
    .sess:first-of-type { border-top: 0; }
    .t { font-weight: 650; font-size: 17px; } .t small { display: block; margin-top: 1px; color: var(--bp-muted); font-weight: 400; font-size: 12.5px; }
    .info { display: flex; flex-direction: column; gap: 7px; min-width: 0; } .st { font-size: 15.5px; font-weight: 650; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { font-size: 12px; padding: 2px 9px; border-radius: 7px; background: var(--bp-bg); border: 1px solid var(--bp-line); color: var(--bp-ink-2); text-decoration: none; }
    .chip:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .cap { display: flex; flex-direction: column; gap: 6px; } .seat { display: block; height: 8px; background: #e9eeec; border-radius: 99px; overflow: hidden; }
    .seat i { display: block; height: 100%; border-radius: 99px; background: var(--bp-brand); } .seat i.hi { background: #c9892b; } .seat i.full { background: var(--bp-bad); }
    .seats { color: var(--bp-muted); font-size: 13px; }
    .act { display: flex; align-items: center; gap: 10px; justify-content: flex-end; }
    .open { display: inline-flex; align-items: center; height: 34px; padding: 0 16px; border: 1px solid var(--bp-line-strong); border-radius: 9px; background: #fff; color: var(--bp-ink); text-decoration: none; cursor: pointer; font: inherit; font-weight: 500; font-size: 13.5px; }
    .open:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .sess.blk { margin: 4px -10px; padding: 14px 10px; border-top: 0; border-radius: 10px; background: repeating-linear-gradient(135deg, #f3f5f4, #f3f5f4 9px, #e9edeb 9px, #e9edeb 18px); }
    .sess.blk .t, .sess.blk .st { color: var(--bp-ink-2); }
    @media (max-width: 760px) { .sess { grid-template-columns: 64px minmax(0, 1fr); } .cap { width: auto; } .cap, .act { grid-column: 2; justify-content: flex-start; } }
    .empty { display: grid; gap: 2px; padding: 26px 8px; text-align: center; color: var(--bp-muted); } .empty strong { color: var(--bp-ink); }
    .day { display: grid; grid-template-columns: 64px minmax(0, 1fr) 28px; gap: 10px; align-items: center; padding: 6px 4px; border-radius: 8px; color: inherit; text-decoration: none; font-size: 13px; }
    .day:hover { background: var(--bp-bg); } .dn2 small { display: block; color: var(--bp-muted); font-size: 11.5px; }
    .bar { height: 10px; background: #e9eeec; border-radius: 99px; overflow: hidden; } .bar i { display: block; height: 100%; background: var(--bp-brand); border-radius: 99px; }
    .day b { text-align: right; } .hint { margin: 10px 0 0; padding: 10px 12px; border-radius: 10px; background: var(--bp-brand-soft); color: #07352e; font-size: 13px; }
    .link { border: 0; background: none; color: var(--bp-brand); cursor: pointer; text-decoration: underline; padding: 0; font: inherit; }
    @media (max-width: 1100px) { .grid { grid-template-columns: 1fr; } }
  `,
})
export class CommandCenter {
  private readonly api = inject(Api);
  private readonly cache = inject(DataCache);
  private readonly session = inject(SessionService);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly plural = plural;
  protected readonly today = todayYmd();
  protected readonly greeting = new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening';
  protected readonly dateLabel = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  protected readonly shortDate = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  protected readonly firstName = computed(() => this.session.displayName().split(/[\s@]/)[0]);

  // Existing endpoints only. Counts are list requests with limit=1 (see Api.bookingCount).
  protected readonly stats = liveQuery('stats', () => this.api.dashboardStats().pipe(map((r) => r.result)), 120_000);
  protected readonly chart = liveQuery('chart:new-users', () => this.api.newUsersChart().pipe(map((r) => r.result)), 300_000);
  private readonly unpaid = liveQuery('count:unpaid', () => this.api.bookingCount({ paymentStatus: 'pending' }));
  private readonly ready = liveQuery('count:ready', () => this.api.bookingCount({ trackingStatus: 'ready' }));
  private readonly delayed = liveQuery('count:delayed', () => this.api.bookingCount({ trackingStatus: 'delay' }));
  private readonly paidAll = liveQuery('count:paid', () => this.api.bookingCount({ paymentStatus: 'paid' }), 300_000);
  private readonly allCount = liveQuery('count:all', () => this.api.bookingCount({}), 300_000);
  private readonly gifts = liveQuery(
    'scan:gifts',
    () => this.api.allBookings({}).pipe(map((all) => all.filter((b) => b.bookingType === 'gift' && b.giftStatus === 'pending' && b.paymentStatus === 'paid'))),
    600_000,
  );
  protected readonly upcoming = liveQuery(`bk:7d:${this.today}`, () => this.api.allBookings({ startDate: this.today, endDate: addDays(this.today, 6) }));
  private readonly paid30 = liveQuery(`bk:paid30:${this.today}`, () => this.api.allBookings({ paymentStatus: 'paid', startDate: addDays(this.today, -29), endDate: this.today }), 300_000);
  private readonly paidPrev = liveQuery(`bk:paidprev:${this.today}`, () => this.api.allBookings({ paymentStatus: 'paid', startDate: addDays(this.today, -59), endDate: addDays(this.today, -30) }), 300_000);

  // Today's timeline also needs workshop names + slot capacities and today's blocked times (both existing endpoints).
  private readonly workshops = liveQuery('ws:lookup', () => this.api.workshops(1, 200).pipe(map((r) => r.result.workshops ?? [])), 300_000);
  private readonly blockedToday = liveQuery(`blocked:${this.today}`, () => this.api.blockedTimes(this.today, this.today).pipe(map((r) => r.result ?? [])), 120_000);

  protected readonly points = computed(() => {
    const c = this.chart();
    return c.state === 'ready' ? c.value.map((d) => ({ label: d.date, value: d.count })) : [];
  });

  private num(l: Load<number>): number | null {
    return l.state === 'ready' ? l.value : null;
  }

  protected readonly alerts = computed<Alert[]>(() => {
    const u = this.num(this.unpaid());
    const r = this.num(this.ready());
    const d = this.num(this.delayed());
    const g = this.gifts();
    const gl = g.state === 'ready' ? g.value : null;
    return [
      { id: 'unpaid', label: 'Unpaid bookings', count: u, sub: u === 0 ? 'Everything is paid' : 'Waiting for payment', tone: u ? 'bad' : 'none', query: { paymentStatus: 'pending' }, error: this.unpaid().state === 'error' },
      { id: 'ready', label: 'Ready to collect', count: r, sub: r === 0 ? 'Nothing waiting' : 'Pieces ready for customers', tone: r ? 'ok' : 'none', query: { trackingStatus: 'ready' }, error: this.ready().state === 'error' },
      { id: 'delayed', label: 'Delayed pieces', count: d, sub: d === 0 ? 'On schedule' : 'Running behind', tone: d ? 'warn' : 'none', query: { trackingStatus: 'delay' }, error: this.delayed().state === 'error' },
      { id: 'gifts', label: 'Gift vouchers pending', count: gl ? gl.length : null, sub: gl && !gl.length ? 'None pending' : 'Paid, not yet completed', tone: gl && gl.length ? 'warn' : 'none', query: gl && gl.length ? { search: gl[0].bookingNumber } : null, error: g.state === 'error' },
    ];
  });

  private summary(l: Load<Booking[]>) {
    if (l.state !== 'ready') return null;
    const n = l.value.length;
    const rev = l.value.reduce((a, b) => a + (b.grandTotal ?? 0), 0);
    return { n, aov: n ? rev / n : 0 };
  }

  protected readonly kpis = computed<Kpi[]>(() => {
    const s = this.stats();
    const st = s.state === 'ready' ? s.value : null;
    const cur = this.summary(this.paid30());
    const prev = this.summary(this.paidPrev());
    const paid = this.num(this.paidAll());
    const all = this.num(this.allCount());
    return [
      { label: 'Revenue this month', icon: 'wallet', value: st ? money(st.currentMonthRevenue) : null, note: '', delta: st ? Math.round(st.growthPercentage) : null, deltaLabel: 'vs last month' },
      { label: 'Paid bookings · 30 days', icon: 'calendar', value: cur ? String(cur.n) : null, note: '', delta: cur && prev ? pct(cur.n, prev.n) : null, deltaLabel: 'vs previous 30 days' },
      { label: 'Average order value', icon: 'shopping', value: cur ? money(cur.aov) : null, note: '', delta: cur && prev ? pct(cur.aov, prev.aov) : null, deltaLabel: 'vs previous 30 days' },
      { label: 'Payment completion', icon: 'team', value: paid !== null && all ? `${Math.round((paid / all) * 100)}%` : null, note: paid !== null && all !== null ? `${paid} paid of ${all} bookings` : '', delta: null, deltaLabel: '' },
    ];
  });

  private workshopIdOf(b: Booking): string {
    const w = b.workshopId;
    return !w ? '' : typeof w === 'object' ? w._id : w;
  }

  /** Seats for a booking's slot, read from the workshop's own slot list (matched by start and end time). Null when the API doesn't tell us. */
  private capacityOf(workshopId: string, b: Booking): number | null {
    const w = this.workshops();
    const ws = w.state === 'ready' ? w.value.find((x) => x._id === workshopId) : undefined;
    const slots = ws?.defaultSlots ?? [];
    const slot = slots.find((s) => minutesOfDay(s.startTime) === minutesOfDay(b.startTime) && minutesOfDay(s.endTime) === minutesOfDay(b.endTime)) ?? slots.find((s) => minutesOfDay(s.startTime) === minutesOfDay(b.startTime));
    return slot?.capacity ?? null;
  }

  private workshopTitle(workshopId: string, b: Booking): string {
    const w = b.workshopId;
    if (w && typeof w === 'object' && w.title) return w.title;
    const l = this.workshops();
    return (l.state === 'ready' && l.value.find((x) => x._id === workshopId)?.title) || '';
  }

  /** Today's non-cancelled sessions (same start time and workshop) interleaved with today's blocked windows, in time order. The date is re-checked client-side. */
  protected readonly timeline = computed<TimelineRow[] | null>(() => {
    const u = this.upcoming();
    if (u.state !== 'ready') return null;
    const mine = u.value.filter((b) => b.bookingStatus !== 'cancelled' && (b.bookingDate ?? '').slice(0, 10) === this.today);
    const groups = new Map<string, Booking[]>();
    for (const b of mine) {
      const k = `${this.workshopIdOf(b)}|${minutesOfDay(b.startTime)}`;
      groups.set(k, [...(groups.get(k) ?? []), b]);
    }

    const sessions: SessionRow[] = [...groups.entries()].map(([key, bookings]) => {
      const first = bookings[0];
      const wid = this.workshopIdOf(first);
      const guests = bookings.reduce((a, b) => a + (b.totalPeople ?? 0), 0);
      const capacity = this.capacityOf(wid, first);
      const fill = capacity ? Math.min(100, Math.round((guests / capacity) * 100)) : 0;
      const level: SessionRow['level'] = capacity && guests >= capacity ? 'full' : fill >= 75 ? 'hi' : 'ok';
      const note = !capacity ? '' : guests > capacity ? ` · over by ${guests - capacity}` : guests === capacity ? ' · full' : fill >= 75 ? ' · filling' : fill <= 25 ? ' · room to sell' : '';
      const start = minutesOfDay(first.startTime);
      const end = minutesOfDay(first.endTime);
      const packages = [...new Set(bookings.flatMap((b) => (b.items ?? []).map((i) => (i.optionTitle ?? '').trim()).filter(Boolean)))].join(', ');
      return {
        kind: 'session', key, startMin: start, time: clock(first.startTime), duration: end > start && end < 99_999 ? `${end - start} min` : '',
        title: this.workshopTitle(wid, first) || packages || 'Session', bookings, guests, unpaid: bookings.filter((b) => b.paymentStatus !== 'paid').length,
        capacity, fill, level, seatLabel: capacity ? `${guests} of ${capacity} seats${note}` : plural(guests, 'guest'),
        link: bookings.length === 1 ? { startDate: this.today, endDate: this.today, open: first._id } : { startDate: this.today, endDate: this.today },
      };
    });

    const bl = this.blockedToday();
    const blocks: BlockRow[] = (bl.state === 'ready' ? bl.value : []).map((b, i) => ({
      kind: 'block', key: `block:${b._id ?? i}`, startMin: b.allSlots ? -1 : minutesOfDay(b.startTime),
      time: b.allSlots ? 'All day' : clock(b.startTime), sub: 'Blocked in Block slots', reason: b.reason || 'Blocked', block: b,
    }));

    return [...sessions, ...blocks].sort((x, y) => x.startMin - y.startMin);
  });

  protected readonly sessionCount = computed(() => (this.timeline() ?? []).filter((r) => r.kind === 'session').length);
  protected readonly blockCount = computed(() => (this.timeline() ?? []).filter((r) => r.kind === 'block').length);
  protected readonly todayGuests = computed(() => (this.timeline() ?? []).reduce((a, r) => a + (r.kind === 'session' ? r.guests : 0), 0));

  /** Removes a block (DELETE /studio/blocked-times/:id) after confirmation: the same action as the Block slots screen. */
  protected unblock(b: BlockedTime): void {
    if (!b._id) return void this.notify.error('Error', 'This block has no id and cannot be removed.');
    confirmDelete(this.modal, {
      title: 'Remove this block?',
      content: `${b.allSlots ? 'All slots' : `${b.startTime} – ${b.endTime}`} will become bookable again on the website.`,
      okText: 'Remove',
      run: () => this.api.deleteBlockedTime(b._id!),
      onDone: () => { this.notify.success('Removed', 'That time is bookable again.'); this.cache.invalidate(); },
      onError: (m) => this.notify.error('Error', m || 'Could not remove this block.'),
    });
  }

  protected readonly week = computed(() => {
    const u = this.upcoming();
    if (u.state !== 'ready') return null;
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(this.today, i);
      const count = u.value.filter((b) => b.bookingStatus !== 'cancelled' && (b.bookingDate ?? '').slice(0, 10) === date).length;
      return { date, label: weekdayShort(date), day: dayMonth(date), count };
    });
  });
  protected readonly weekMax = computed(() => Math.max(1, ...(this.week() ?? []).map((d) => d.count)));
  protected readonly weekTotal = computed(() => (this.week() ?? []).reduce((a, d) => a + d.count, 0));
  protected readonly quietDays = computed(() => (this.week() ?? []).slice(1).filter((d) => d.count === 0).map((d) => d.label));

  protected name(b: Booking): string {
    return `${b.customer?.firstName ?? ''} ${b.customer?.lastName ?? ''}`.trim() || b.bookingNumber;
  }

  protected refresh(): void {
    this.cache.invalidate();
  }
}
