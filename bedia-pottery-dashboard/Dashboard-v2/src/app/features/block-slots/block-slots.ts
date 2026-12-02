import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTimePickerModule } from 'ng-zorro-antd/time-picker';
import { Subject, catchError, combineLatest, firstValueFrom, of, startWith, switchMap, tap } from 'rxjs';
import { Api } from '../../core/api/api';
import { BlockedTime, BlockedTimePayload } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { dateOnly, minutesOfDay, ymd } from '../../core/dates';
import { formatTime12, parseTimeString } from '../../core/time';
import { PageHeader } from '../../shared/page-header';

/** The workshops' default slots as one-click presets. Blocking one also closes any event slot running at the same time (the API applies blocks to every overlapping slot). */
const PRESETS = [
  { label: 'Slot 1 · 10:30 – 12:00', from: '10:30 AM', to: '12:00 PM' },
  { label: 'Slot 2 · 14:00 – 15:30', from: '2:00 PM', to: '3:30 PM' },
  { label: 'Slot 3 · 16:00 – 17:30', from: '4:00 PM', to: '5:30 PM' },
  { label: 'Slot 4 · 18:00 – 19:30', from: '6:00 PM', to: '7:30 PM' },
  { label: 'Slot 5 · 20:00 – 21:30', from: '8:00 PM', to: '9:30 PM' },
];
const REASONS = ['Booked at the studio', 'Private hire', 'Maintenance', 'Instructor unavailable', 'Studio closed'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

@Component({
  selector: 'app-block-slots',
  imports: [DatePipe, FormsModule, NzButtonModule, NzIconModule, NzSelectModule, NzTimePickerModule, NzModalModule, NzNotificationModule, PageHeader],
  template: `
    <app-page-header title="Block slots" subtitle="Pick a date, pick the hours, say why. The website stops taking bookings for that window." />

    @if (loadError()) { <div class="warn" role="alert">{{ loadError() }}</div> }

    <div class="grid">
      <section class="card cal" aria-label="Choose a date">
        <header class="ch">
          <button type="button" class="nav" (click)="shiftMonth(-1)" aria-label="Previous month"><span nz-icon nzType="arrow-left" nzTheme="outline"></span></button>
          <strong>{{ cursor() | date: 'MMMM y' }}</strong>
          <button type="button" class="nav" (click)="shiftMonth(1)" aria-label="Next month"><span nz-icon nzType="arrow-right" nzTheme="outline"></span></button>
          <button type="button" class="today" (click)="goToday()">Today</button>
        </header>
        <div class="wd" aria-hidden="true">@for (w of weekdays; track w) { <span>{{ w }}</span> }</div>
        <div class="days">
          @for (c of cells(); track c.key) {
            <button type="button" class="day" [class.out]="!c.inMonth" [class.sel]="c.key === selectedKey()" [class.today]="c.isToday" [class.has]="c.blocks > 0"
              [disabled]="c.past" [attr.aria-pressed]="c.key === selectedKey()"
              [attr.aria-label]="(c.date | date: 'EEEE d MMMM') + (c.blocks ? ', has blocked time' : '')" (click)="select(c.date)">
              {{ c.date.getDate() }}@if (c.blocks) { <i class="dot"></i> }
            </button>
          }
        </div>
        <p class="legend"><i class="dot"></i> has blocked time</p>
      </section>

      <section class="card form" aria-label="Block a time">
        <h3>{{ selected() | date: 'EEE, d MMM yyyy' }}</h3>
        <p class="mut">{{ dayBlocks().length ? (dayBlocks().length === 1 ? '1 block set' : dayBlocks().length + ' blocks set') : 'Nothing blocked: every session is bookable.' }}</p>

        <div class="f"><span class="l">Time</span>
          <div class="quick">
            <button type="button" class="chip" [class.on]="allSlots()" [attr.aria-pressed]="allSlots()" (click)="toggleAll()">All slots</button>
            @for (p of presets; track p.label) {
              <button type="button" class="chip mono" [class.on]="isPreset(p)" [attr.aria-pressed]="isPreset(p)" (click)="applyPreset(p)">{{ p.label }}</button>
            }
          </div>
        </div>

        <div class="g2">
          <div class="f"><span class="l">From</span>
            <nz-time-picker [ngModel]="start()" (ngModelChange)="start.set($event); formError.set('')" [nzDisabled]="allSlots()" nzFormat="h:mm a" [nzUse12Hours]="true" [nzMinuteStep]="15" /></div>
          <div class="f"><span class="l">To</span>
            <nz-time-picker [ngModel]="end()" (ngModelChange)="end.set($event); formError.set('')" [nzDisabled]="allSlots()" nzFormat="h:mm a" [nzUse12Hours]="true" [nzMinuteStep]="15" /></div>
        </div>

        <div class="f"><span class="l">Reason</span>
          <nz-select [ngModel]="reason()" (ngModelChange)="reason.set($event)">@for (r of reasons; track r) { <nz-option [nzLabel]="r" [nzValue]="r" /> }</nz-select></div>

        @if (formError()) { <p class="err" role="alert">{{ formError() }}</p> }
        <button type="button" class="go" [disabled]="saving()" (click)="submit()">{{ saving() ? 'Blocking…' : 'Block this time' }}</button>
      </section>
    </div>

    <section class="card">
      <h3>Blocked on {{ selected() | date: 'EEE, d MMM yyyy' }}</h3>
      @if (loading() && !dayBlocks().length) { <p class="mut">Loading…</p> }
      @else if (!dayBlocks().length) { <p class="mut">Nothing blocked: the website is selling every session on this date.</p> }
      @for (b of dayBlocks(); track b._id ?? $index) {
        <div class="brow"><span class="bt">{{ describe(b) }}</span><span class="br">{{ b.reason }}</span><button type="button" class="rm" (click)="remove(b)" [attr.aria-label]="'Remove block ' + describe(b)">Unblock</button></div>
      }
    </section>

    @if (upcoming().length) {
      <section class="card">
        <h3>Upcoming blocks</h3>
        @for (u of upcoming(); track u.block._id ?? $index) {
          <button type="button" class="brow up" (click)="jump(u.key)">
            <span class="ud">{{ u.key | date: 'EEE d MMM' }}</span><span class="bt">{{ describe(u.block) }}</span><span class="br">{{ u.block.reason }}</span>
          </button>
        }
      </section>
    }
  `,
  styles: `
    .grid { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); gap: 14px; margin-bottom: 14px; align-items: start; }
    .card { background: var(--bp-surface); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: var(--bp-shadow); padding: 20px; margin-bottom: 14px; } .grid .card { margin-bottom: 0; }
    h3 { margin: 0 0 4px; font-size: 16px; font-weight: 600; } .mut { color: var(--bp-muted); margin: 0 0 14px; }
    .warn { padding: 10px 14px; margin-bottom: 14px; border-radius: 10px; background: var(--bp-warn-soft); color: var(--bp-warn); }
    .ch { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; } .ch strong { flex: 1; text-align: center; font-size: 15px; }
    .nav, .today { height: 32px; border: 1px solid var(--bp-line-strong); border-radius: 8px; background: #fff; color: var(--bp-ink-2); cursor: pointer; font: inherit; font-size: 13px; padding: 0 10px; } .nav { width: 32px; padding: 0; display: grid; place-items: center; }
    .nav:hover, .today:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .wd, .days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; } .wd span { text-align: center; font-size: 11.5px; color: var(--bp-muted); font-weight: 600; padding: 4px 0; }
    .day { position: relative; aspect-ratio: 1; border: 1px solid transparent; border-radius: 10px; background: none; color: var(--bp-ink); cursor: pointer; font: inherit; display: grid; place-items: center; font-variant-numeric: tabular-nums; }
    .day:hover:not(:disabled) { background: var(--bp-brand-soft); } .day.out { color: #b6bfbb; } .day:disabled { color: #ccd3d0; cursor: not-allowed; }
    .day.today { border-color: var(--bp-brand); } .day.sel { background: var(--bp-brand); color: #fff; } .day.sel .dot { background: #fff; }
    .dot { position: absolute; bottom: 5px; left: 50%; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: var(--bp-bad); } .legend .dot { position: static; display: inline-block; margin: 0 4px 1px 0; }
    .legend { margin: 12px 0 0; color: var(--bp-muted); font-size: 12.5px; }
    .f { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; min-width: 0; } .l { font-size: 13px; font-weight: 550; } .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    nz-time-picker, nz-select { width: 100%; }
    .quick { display: flex; flex-wrap: wrap; gap: 6px; } .chip { height: 32px; padding: 0 12px; border: 1px solid var(--bp-line-strong); border-radius: 99px; background: #fff; color: var(--bp-ink-2); cursor: pointer; font: inherit; font-size: 12.5px; }
    .chip.mono { font-variant-numeric: tabular-nums; } .chip:hover { border-color: var(--bp-brand); color: var(--bp-brand); } .chip.on { background: var(--bp-brand); border-color: var(--bp-brand); color: #fff; }
    .err { color: var(--bp-bad); margin: 0 0 10px; }
    .go { width: 100%; height: 42px; border: 0; border-radius: 10px; background: var(--bp-bad); color: #fff; font: inherit; font-weight: 600; cursor: pointer; } .go:hover:not(:disabled) { background: #962c25; } .go:disabled { opacity: .65; cursor: progress; }
    .brow { display: flex; align-items: center; gap: 14px; padding: 10px 4px; border-top: 1px solid var(--bp-line); width: 100%; text-align: left; background: none; border-left: 0; border-right: 0; border-bottom: 0; font: inherit; color: inherit; }
    h3 + .brow, h3 + .mut + .brow { border-top: 0; } .bt { font-weight: 600; font-variant-numeric: tabular-nums; min-width: 150px; } .br { flex: 1; color: var(--bp-ink-2); } .ud { min-width: 90px; color: var(--bp-muted); }
    .rm { border: 0; background: none; color: var(--bp-bad); cursor: pointer; font: inherit; padding: 4px 10px; border-radius: 6px; } .rm:hover { background: var(--bp-bad-soft); }
    button.up { cursor: pointer; border-top: 1px solid var(--bp-line); } button.up:hover { background: var(--bp-bg); }
    @media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
  `,
})
export class BlockSlots {
  private readonly api = inject(Api);
  private readonly cache = inject(DataCache);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly presets = PRESETS;
  protected readonly reasons = REASONS;
  protected readonly weekdays = WEEKDAYS;

  private readonly today = startOfDay(new Date());
  protected readonly cursor = signal(startOfMonth(new Date()));
  protected readonly selected = signal(startOfDay(new Date()));
  protected readonly selectedKey = computed(() => ymd(this.selected()));

  protected readonly start = signal<Date | null>(parseTimeString('10:30 AM'));
  protected readonly end = signal<Date | null>(parseTimeString('12:00 PM'));
  protected readonly allSlots = signal(false);
  protected readonly reason = signal(REASONS[0]);
  protected readonly formError = signal('');
  protected readonly saving = signal(false);

  /** Every block in the months loaded, keyed by YYYY-MM-DD. */
  protected readonly blocksByDate = signal<Record<string, BlockedTime[]>>({});
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  private readonly reload$ = new Subject<void>();

  protected readonly dayBlocks = computed(() => this.blocksByDate()[this.selectedKey()] ?? []);

  protected readonly cells = computed(() => {
    const c = this.cursor();
    const first = startOfMonth(c);
    const lead = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
    const by = this.blocksByDate();
    return Array.from({ length: 42 }, (_, i) => {
      const date = new Date(lead.getFullYear(), lead.getMonth(), lead.getDate() + i);
      const key = ymd(date);
      return { date, key, inMonth: date.getMonth() === c.getMonth(), past: date < this.today, isToday: +date === +this.today, blocks: by[key]?.length ?? 0 };
    });
  });

  /** Blocks from today on, within the loaded months. */
  protected readonly upcoming = computed(() => {
    const todayKey = ymd(this.today);
    return Object.entries(this.blocksByDate())
      .filter(([k]) => k >= todayKey)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([key, list]) => list.map((block) => ({ key, block })))
      .slice(0, 8);
  });

  constructor() {
    // Loads a window either side of the month shown, so the dots stay filled while paging.
    combineLatest([toObservable(this.cursor), this.reload$.pipe(startWith(undefined))])
      .pipe(
        tap(() => { this.loading.set(true); this.loadError.set(''); }),
        switchMap(([c]) => {
          const from = new Date(c.getFullYear(), c.getMonth() - 1, 1);
          const to = new Date(c.getFullYear(), c.getMonth() + 2, 0);
          return this.api.blockedTimes(ymd(from), ymd(to)).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        if (!res) {
          // The form stays usable; only the existing-blocks view is degraded.
          this.loadError.set('Could not load existing blocks. Times shown may be incomplete.');
        } else {
          const grouped: Record<string, BlockedTime[]> = {};
          for (const b of res.result ?? []) {
            const key = dateOnly(b.date ?? '');
            if (!key) continue;
            (grouped[key] ??= []).push(b);
          }
          for (const k of Object.keys(grouped)) grouped[k].sort(this.byStart);
          this.blocksByDate.set(grouped);
        }
        this.loading.set(false);
      });
  }

  private readonly byStart = (a: BlockedTime, b: BlockedTime): number => {
    if (a.allSlots) return -1;
    if (b.allSlots) return 1;
    return minutesOfDay(a.startTime) - minutesOfDay(b.startTime);
  };

  /* ---------- calendar ---------- */

  protected shiftMonth(n: number): void { this.cursor.update((c) => new Date(c.getFullYear(), c.getMonth() + n, 1)); }
  protected goToday(): void { this.cursor.set(startOfMonth(new Date())); this.selected.set(startOfDay(new Date())); }
  protected select(d: Date): void {
    if (d < this.today) return;
    this.selected.set(startOfDay(d));
    if (d.getMonth() !== this.cursor().getMonth()) this.cursor.set(startOfMonth(d));
    this.formError.set('');
  }
  protected jump(key: string): void { const [y, m, d] = key.split('-').map(Number); this.select(new Date(y, m - 1, d)); window.scrollTo({ top: 0, behavior: 'smooth' }); }

  /* ---------- form ---------- */

  protected describe(b: BlockedTime): string { return b.allSlots ? 'All slots' : `${b.startTime} – ${b.endTime}`; }
  protected isPreset(p: { from: string; to: string }): boolean {
    return !this.allSlots() && formatTime12(this.start()) === p.from && formatTime12(this.end()) === p.to;
  }
  protected applyPreset(p: { from: string; to: string }): void {
    this.allSlots.set(false);
    this.start.set(parseTimeString(p.from));
    this.end.set(parseTimeString(p.to));
    this.formError.set('');
  }
  protected toggleAll(): void { this.allSlots.update((v) => !v); this.formError.set(''); }

  /** Client-side guard; the API enforces the same rule. */
  private findClash(from: string, to: string): BlockedTime | undefined {
    return this.dayBlocks().find((b) => b.allSlots || this.allSlots() || (minutesOfDay(from) < minutesOfDay(b.endTime) && minutesOfDay(to) > minutesOfDay(b.startTime)));
  }

  protected submit(): void {
    if (this.saving()) return;
    this.formError.set('');
    const all = this.allSlots();
    const from = all ? '' : formatTime12(this.start());
    const to = all ? '' : formatTime12(this.end());

    if (!all) {
      if (!from || !to) return this.formError.set('Enter a start and end time, or choose All slots.');
      if (minutesOfDay(to) <= minutesOfDay(from)) return this.formError.set('End time must be after the start time.');
    }
    const clash = this.findClash(from, to);
    if (clash) {
      return this.formError.set(clash.allSlots || all ? 'This date already has an all-slots block.' : `Overlaps a block already set for ${clash.startTime} – ${clash.endTime}.`);
    }

    const date = this.selectedKey();
    const payload: BlockedTimePayload = all ? { date, allSlots: true, reason: this.reason() } : { date, startTime: from, endTime: to, reason: this.reason() };
    this.saving.set(true);
    this.api.addBlockedTime(payload).subscribe({
      next: () => {
        this.saving.set(false);
        this.notify.success('Blocked', `${all ? 'All slots' : from + ' – ' + to} on ${date} will not be bookable.`);
        this.reload$.next();
        this.cache.invalidate();
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error('Error', err?.error?.message || 'Could not block this time. Please try again.');
      },
    });
  }

  protected remove(b: BlockedTime): void {
    this.modal.confirm({
      nzTitle: 'Remove this block?',
      nzContent: `${this.describe(b)} will become bookable again on the website.`,
      nzOkText: 'Remove',
      nzOkDanger: true,
      nzOnOk: () => this.runRemove(b),
    });
  }

  private runRemove(b: BlockedTime): Promise<void> {
    if (!b._id) { this.notify.error('Error', 'This block has no id and cannot be removed.'); return Promise.resolve(); }
    return firstValueFrom(this.api.deleteBlockedTime(b._id))
      .then(() => { this.notify.success('Removed', 'That time is bookable again.'); this.reload$.next(); this.cache.invalidate(); })
      .catch((err) => void this.notify.error('Error', err?.error?.message || 'Could not remove this block.'));
  }
}
