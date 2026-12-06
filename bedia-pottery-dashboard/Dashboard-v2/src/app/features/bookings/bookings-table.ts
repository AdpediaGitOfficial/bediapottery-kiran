import { DatePipe, DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { Booking } from '../../core/api/models';
import { addDays, dateOnly, dayMonth, minutesOfDay, todayYmd, weekdayShort } from '../../core/dates';
import { Badge, BOOKING_TONE, GIFT_TONE, PAYMENT_TONE, TYPE_TONE } from '../../shared/badge';
import { telHref, waHref } from '../../shared/contact';

/** Journey steps per clay: the same as the booking drawer and the legacy detail page. Terracotta has no painting stage. */
const JOURNEY: Record<string, string[]> = {
  terracotta: ['created', 'drying', 'firing', 'ready', 'collected'],
  ceramic: ['created', 'drying', 'firing', 'painting', 'ready', 'collected'],
};
const STAGE: Record<string, string> = { created: 'Created', drying: 'Drying', firing: 'Firing', painting: 'Painting', ready: 'Ready', collected: 'Collected' };

export interface Journey { label: string; tone: 'idle' | 'go' | 'ok' | 'done' | 'warn' | 'bad'; dots: boolean[]; tip: string }

const PAYMENT_REASON: Record<string, string> = { pending: 'Not completed', failed: 'Attempt failed', refunded: 'Money returned' };
const PAYMENT_LABEL: Record<string, string> = { pending: 'Unpaid', failed: 'Failed', refunded: 'Refunded', paid: 'Paid' };

/** "35 min ago", "2 h ago", "Yesterday", "6 days ago", "3 weeks ago". */
export function timeAgo(iso: string | undefined, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '—';
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`;
  return `${Math.floor(d / 30)} months ago`;
}

interface Group { key: string; label: string; rows: Booking[] }

/**
 * Agenda order for "Group by date": day by day (undated last), and by start time within a day. The server pages by creation
 * order, so this only orders the page in view. Shared with the lists so the drawer's next/previous arrows follow what you see.
 */
export function groupByDay(rows: Booking[]): { key: string; rows: Booking[] }[] {
  const map = new Map<string, Booking[]>();
  for (const b of rows) {
    const k = b.bookingDate ? dateOnly(b.bookingDate) : '';
    (map.get(k) ?? map.set(k, []).get(k)!).push(b);
  }
  return [...map]
    .sort(([a], [b]) => (a && b ? a.localeCompare(b) : a ? -1 : b ? 1 : 0))
    .map(([key, list]) => ({ key, rows: [...list].sort((x, y) => minutesOfDay(x.startTime) - minutesOfDay(y.startTime)) }));
}

/* Every booking carries giftStatus ('pending' by default in the database), so only a booking of type gift may show the Gift badge. */
/**
 * The bookings table shared by Bookings (paid) and Unpaid & failed. It only presents: filtering, paging and the
 * drawer belong to the screen that uses it. `mode` swaps the two columns that differ (Status/Pottery vs Payment/Created).
 */
@Component({
  selector: 'app-bookings-table',
  imports: [DatePipe, DecimalPipe, TitleCasePipe, NzIconModule, NzToolTipModule, Badge],
  template: `
    <div class="wrap" [class.compact]="compact()" [class.issues]="mode() === 'issues'">
      <table>
        <thead>
          <tr>
            <th class="c-bk">Booking</th><th class="c-cu">Customer</th><th class="c-pk">Package</th><th class="c-se">Session</th>
            @if (mode() === 'paid') { <th class="c-st">Status</th><th class="c-x">Pottery</th> }
            @else { <th class="c-st">Payment</th><th class="c-x">Created</th> }
            <th class="c-to">Total</th>
          </tr>
        </thead>
        <tbody>
          @for (g of groups(); track g.key) {
            @if (grouped()) { <tr class="gh"><td colspan="7"><b>{{ g.label }}</b><span>{{ g.rows.length }} booking{{ g.rows.length === 1 ? '' : 's' }}</span></td></tr> }
            @for (b of g.rows; track b._id) {
              <tr class="row" [class.sel]="selectedId() === b._id" tabindex="0" (click)="pick.emit(b._id)" (keydown.enter)="pick.emit(b._id)">
                <td class="c-bk">
                  <div class="num">
                    <span class="no">{{ b.bookingNumber }}</span>
                    @if (b.bookingType && b.bookingType !== 'normal' && b.bookingType !== 'pottery') { <app-badge [tone]="typeTone(b.bookingType)">{{ b.bookingType | titlecase }}</app-badge> }
                    @if (b.bookingType === 'gift' && b.giftStatus) { <app-badge [tone]="giftTone(b.giftStatus)">Gift {{ b.giftStatus }}</app-badge> }
                  </div>
                  @if (mode() === 'paid') { <div class="l2 hide-compact">{{ b.createdAt | date: 'd MMM, h:mm a' }}</div> }
                </td>
                <td class="c-cu">
                  <div class="l1" [title]="customerName(b)">{{ customerName(b) }}</div>
                  <div class="contact">
                    @if (b.customer?.phone) { <div class="l2 ph" [title]="b.customer?.phone ?? ''">{{ b.customer?.phone }}</div> }
                    @if (b.customer?.email) { <div class="l2 em" [title]="b.customer?.email ?? ''">{{ b.customer?.email }}</div> }
                  </div>
                </td>
                <td class="c-pk">
                  <div class="l1" nz-tooltip [nzTooltipTitle]="optionTitles(b)">{{ optionTitles(b) }}</div>
                  <div class="l2">{{ guests(b) }}</div>
                </td>
                <td class="c-se">
                  @if (b.bookingDate) {
                    <div class="l1">{{ b.bookingDate | date: 'EEE d MMM' }}@if (mode() === 'issues' && isToday(b)) { <span class="tdy">today</span> }</div>
                    @if (b.startTime) { <div class="l2">{{ b.startTime }}{{ b.endTime ? ' – ' + b.endTime : '' }}</div> }
                  } @else { <span class="l2">—</span> }
                </td>
                @if (mode() === 'paid') {
                  <td class="c-st"><app-badge [tone]="bookingTone(b.bookingStatus)">{{ b.bookingStatus | titlecase }}</app-badge></td>
                  <td class="c-x">
                    @if (journey(b); as j) {
                      <div class="trk" nz-tooltip [nzTooltipTitle]="j.tip">
                        <div class="tl" [class]="j.tone">{{ j.label }}</div>
                        <div class="seg" [class]="j.tone" role="img" [attr.aria-label]="j.tip">@for (d of j.dots; track $index) { <i [class.on]="d"></i> }</div>
                      </div>
                    } @else { <span class="l2">—</span> }
                  </td>
                } @else {
                  <td class="c-st">
                    <app-badge [tone]="paymentTone(b.paymentStatus)">{{ paymentLabel(b.paymentStatus) }}</app-badge>
                    <div class="l2 reason">{{ paymentReason(b.paymentStatus) }}</div>
                  </td>
                  <td class="c-x"><div class="l1 plain">{{ ago(b) }}</div><div class="l2">{{ b.createdAt | date: 'd MMM, h:mm a' }}</div></td>
                }
                <td class="c-to">
                  <span class="amt">{{ b.currency || 'AED' }} {{ b.grandTotal ?? 0 | number: '1.0-2' }}</span>
                  <div class="qa" (click)="$event.stopPropagation()" (keydown.enter)="$event.stopPropagation()">
                    @if (tel(b); as href) { <a class="qb" [href]="href" aria-label="Call customer" nz-tooltip nzTooltipTitle="Call"><span nz-icon nzType="phone" nzTheme="outline"></span></a> }
                    @if (wa(b); as href) { <a class="qb" [href]="href" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp customer" nz-tooltip nzTooltipTitle="WhatsApp"><span nz-icon nzType="whats-app" nzTheme="outline"></span></a> }
                    @if (b.customer?.email; as mail) { <a class="qb" [href]="'mailto:' + mail" aria-label="Email customer" nz-tooltip nzTooltipTitle="Email"><span nz-icon nzType="mail" nzTheme="outline"></span></a> }
                  </div>
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
      @if (!rows().length && !loading()) { <div class="empty"><ng-content /></div> }
    </div>
  `,
  styles: `
    .wrap { overflow-x: auto; min-height: 120px; }
    /* Every column has a width. With a fixed layout, spare room is then shared in proportion, so no column (it used to be
       Package) swallows it all while Booking and Customer stay cramped. */
    table { width: 100%; min-width: 1100px; border-collapse: collapse; table-layout: fixed; }
    th { height: 40px; padding: 0 16px; background: #f7f9f8; border-bottom: 1px solid var(--bp-line); color: var(--bp-muted); font-size: 11.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; text-align: left; white-space: nowrap; }
    td { padding: 10px 16px; border-bottom: 1px solid var(--bp-line); vertical-align: middle; --rowbg: var(--bp-surface); }
    .c-bk { width: 192px; } .c-cu { width: 262px; } .c-pk { width: 142px; } .c-se { width: 156px; } .c-st { width: 104px; } .c-x { width: 112px; } .c-to { width: 108px; text-align: right; }
    .issues .c-st { width: 112px; } .issues .c-x { width: 124px; }
    .row { cursor: pointer; } .row:hover td { background: #f9fbfa; --rowbg: #f9fbfa; } .row:focus-visible { outline: 2px solid var(--bp-brand); outline-offset: -2px; }
    .row.sel td { background: var(--bp-brand-soft); --rowbg: var(--bp-brand-soft); }
    tbody tr:last-child td { border-bottom: 0; }
    .num { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; } .no { font: 600 13px ui-monospace, 'SF Mono', Menlo, monospace; white-space: nowrap; }  /* the number is one unbreakable piece; badges wrap under it */
    .l1 { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .l1.plain { font-weight: 550; }
    .l2 { color: var(--bp-muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 18px; }
    /* Name, phone and email each get their own line, so none of them is squeezed by another (a very long one is cut, full text on hover). */
    .contact { font-variant-numeric: tabular-nums; }
    .compact .contact { display: flex; gap: 10px; align-items: baseline; } .compact .contact .ph { flex: none; } .compact .contact .em { flex: 1 1 auto; min-width: 0; }
    .reason { margin-top: 3px; }
    .trk .tl { font-size: 12.5px; font-weight: 600; line-height: 18px; white-space: nowrap; }
    .tl.idle { color: var(--bp-muted); font-weight: 500; } .tl.go { color: var(--bp-info); } .tl.ok { color: var(--bp-ok); } .tl.done { color: var(--bp-muted); } .tl.warn { color: var(--bp-warn); } .tl.bad { color: var(--bp-bad); }
    .seg { display: flex; gap: 3px; margin-top: 5px; } .seg i { flex: 0 0 13px; height: 5px; border-radius: 3px; background: #dfe5e2; }
    .seg.go i.on { background: var(--bp-info); } .seg.ok i.on { background: var(--bp-ok); } .seg.done i.on { background: #9db8b1; }
    .seg.warn i.on { background: #d9962b; } .seg.bad i.on { background: var(--bp-bad); }
    .tdy { margin-left: 5px; padding: 1px 6px; border-radius: 5px; background: var(--bp-warn-soft); color: var(--bp-warn); font-size: 10.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
    .amt { font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
    /* Quick actions sit under the amount in their own reserved space, so they never cover another column. */
    .qa { display: flex; justify-content: flex-end; gap: 4px; margin-top: 3px; visibility: hidden; }
    .row:hover .qa, .row:focus-within .qa, .row.sel .qa { visibility: visible; }
    .qb { display: grid; place-items: center; width: 26px; height: 24px; border: 1px solid var(--bp-line-strong); border-radius: 7px; background: #fff; color: var(--bp-ink-2); font-size: 13px; line-height: 1; }
    .qb:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .gh td { padding: 9px 18px; background: #f7f9f8; font-size: 13px; } .gh b { font-size: 14px; margin-right: 12px; } .gh span { color: var(--bp-muted); }
    .empty { padding: 48px 20px; text-align: center; color: var(--bp-muted); }
    .compact td { padding-top: 5px; padding-bottom: 5px; } .compact .hide-compact { display: none; }
    /* Laptop width: keep the Pottery progress (the thing staff watch) and drop the Status badge, which is in the drawer.
       On the Unpaid list the optional column is "Created", so that one goes instead. */
    @media (max-width: 1300px) {
      .wrap:not(.issues) th.c-st, .wrap:not(.issues) td.c-st { display: none; }
      .issues th.c-x, .issues td.c-x { display: none; }
      .c-cu { width: 256px; } table { min-width: 960px; }
    }
    @media (max-width: 720px) {
      .wrap { overflow: visible; } table, tbody { display: block; min-width: 0; } thead { display: none; }
      .row { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 12px 14px; border-bottom: 1px solid var(--bp-line); }
      .row td { display: block; padding: 0; border: 0; width: auto; background: none !important; }
      .row .c-bk { grid-column: 1; } .row .c-to { grid-column: 2; grid-row: 1; text-align: right; }
      .row .c-cu, .row .c-pk, .row .c-se, .row .c-st, .row .c-x { grid-column: 1 / -1; }
      .wrap .row td.c-st, .wrap .row td.c-x { display: block; } .wrap.issues .row td.c-x { display: none; }
      .row .c-x { margin-top: 6px; }
      .qa { visibility: visible; justify-content: flex-start; margin-top: 8px; }
      .gh, .gh td { display: block; }
    }
  `,
})
export class BookingsTable {
  readonly rows = input.required<Booking[]>();
  readonly mode = input<'paid' | 'issues'>('paid');
  readonly grouped = input(false);
  readonly compact = input(false);
  readonly loading = input(false);
  readonly selectedId = input('');
  readonly pick = output<string>();

  private readonly today = todayYmd();

  protected readonly groups = computed<Group[]>(() => {
    const rows = this.rows();
    if (!this.grouped()) return [{ key: 'all', label: '', rows }];
    return groupByDay(rows).map((g) => ({ ...g, label: this.dayLabel(g.key) }));
  });

  private dayLabel(k: string): string {
    if (!k) return 'No session date';
    const base = `${weekdayShort(k)} ${dayMonth(k)}`;
    if (k === this.today) return `Today · ${base}`;
    if (k === addDays(this.today, 1)) return `Tomorrow · ${base}`;
    return base;
  }

  protected isToday = (b: Booking) => !!b.bookingDate && dateOnly(b.bookingDate) === this.today;
  protected ago = (b: Booking) => timeAgo(b.createdAt);
  protected tel = (b: Booking) => telHref(b.customer?.phone);
  protected wa = (b: Booking) => waHref(b.customer?.phone);

  protected customerName(b: Booking): string {
    const n = `${b.customer?.firstName ?? ''} ${b.customer?.lastName ?? ''}`.trim();
    return n || '—';
  }
  protected optionTitles(b: Booking): string {
    const t = (b.items ?? []).map((i) => (i.optionTitle ?? '').trim()).filter(Boolean);
    return t.length ? t.join(', ') : '—';
  }
  protected guests(b: Booking): string {
    const tot = (b.items ?? []).reduce<{ adult: number; child: number }>((a, i) => ({ adult: a.adult + (i.adult ?? 0), child: a.child + (i.child ?? 0) }), { adult: 0, child: 0 });
    const parts: string[] = [];
    if (tot.adult) parts.push(`${tot.adult} adult${tot.adult === 1 ? '' : 's'}`);
    if (tot.child) parts.push(`${tot.child} child${tot.child === 1 ? '' : 'ren'}`);
    if (!parts.length && b.totalPeople) return `${b.totalPeople} guest${b.totalPeople === 1 ? '' : 's'}`;
    return parts.join(', ');
  }
  /**
   * Where a piece is in its journey, for the Pottery column. Read-only: moving a piece happens in the booking drawer.
   * Delayed pieces sit at Firing and discarded ones stop at Ready (as in the drawer). Null = nothing to track (e.g. air-dry clay).
   */
  protected journey(b: Booking): Journey | null {
    const t = b.tracking;
    const titles = (b.items ?? []).map((i) => (i.optionTitle ?? '').toLowerCase()).join(' ');
    const clay = t?.clayCategory ?? (titles.includes('ceramic') ? 'ceramic' : titles.includes('terracotta') ? 'terracotta' : null);
    if (!clay) return null;
    const steps = JOURNEY[clay];
    const name = clay === 'ceramic' ? 'Ceramic' : 'Terracotta';
    const status = t?.status;
    if (!status) return { label: 'Not started', tone: 'idle', dots: steps.map(() => false), tip: `${name} · journey not started` };
    const at = status === 'delay' ? 'firing' : status === 'discarded' ? 'ready' : status;
    const idx = Math.max(0, steps.indexOf(at));
    const dots = steps.map((_, i) => i <= idx);
    const tone = status === 'collected' ? 'done' : status === 'ready' ? 'ok' : status === 'delay' ? 'warn' : status === 'discarded' ? 'bad' : 'go';
    const label = status === 'delay' ? 'Delayed' : status === 'discarded' ? 'Discarded' : (STAGE[status] ?? status);
    return { label, tone, dots, tip: `${name} · ${label} (step ${idx + 1} of ${steps.length})` };
  }
  protected bookingTone = (s: string) => BOOKING_TONE[s] ?? 'neutral';
  protected paymentTone = (s: string) => (s === 'refunded' ? 'neutral' : (PAYMENT_TONE[s] ?? 'neutral'));
  protected typeTone = (s: string) => TYPE_TONE[s] ?? 'neutral';
  protected giftTone = (s: string) => GIFT_TONE[s] ?? 'neutral';
  protected paymentLabel = (s: string) => PAYMENT_LABEL[s] ?? s;
  protected paymentReason = (s: string) => PAYMENT_REASON[s] ?? '';
}
