import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { firstValueFrom } from 'rxjs';
import { Api } from '../../core/api/api';
import { RescheduleOptions, RescheduleSlot } from '../../core/api/models';
import { todayYmd } from '../../core/dates';

/**
 * Admin-only: move a paid booking to another date/slot.
 *
 * The server decides what is allowed (the same rules as the website's booking page: seats, events, lunch,
 * blocked times, gift validity). This screen only shows the server's yes/no for each slot and why, and sends
 * the choice. Nothing here can override those rules.
 */
@Component({
  selector: 'app-reschedule-dialog',
  imports: [DatePipe, FormsModule, NzModalModule, NzButtonModule, NzSkeletonModule, NzNotificationModule],
  template: `
    <nz-modal [nzVisible]="!!bookingId()" nzTitle="Reschedule booking" [nzWidth]="560" [nzMaskClosable]="false" [nzFooter]="footerTpl" (nzOnCancel)="close()">
      <ng-container *nzModalContent>
        @if (loading()) {
          <nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 5 }" />
        } @else if (loadError()) {
          <div class="err" role="alert">{{ loadError() }}</div>
        } @else { @if (opts(); as o) {
          <div class="now">
            <small>Now</small>
            <b>{{ o.booking.bookingNumber }} · {{ o.booking.customerName || 'Customer' }}</b>
            <span>{{ o.booking.workshopTitle }} · {{ o.booking.guests }} guest{{ o.booking.guests === 1 ? '' : 's' }}</span>
            <span class="when">{{ o.booking.date | date: 'EEEE d MMMM y' }}@if (o.booking.slot) { · {{ o.booking.slot.startTime }} – {{ o.booking.slot.endTime }} }</span>
          </div>

          <label class="lbl" for="rs-date">New date</label>
          <input id="rs-date" class="inp" type="date" [min]="today" [ngModel]="date()" (ngModelChange)="pickDate($event)" />

          @if (date()) {
            <div class="lbl">Choose a time</div>
            @if (slotsLoading()) {
              <nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 3 }" />
            } @else if (!o.slots.length) {
              <p class="hint">This workshop has no time slots.</p>
            } @else {
              <div class="slots" role="radiogroup" aria-label="Available times">
                @for (s of o.slots; track s.slotId) {
                  <label class="slot" [class.off]="!s.available" [class.on]="slotId() === s.slotId">
                    <input type="radio" name="rs-slot" [value]="s.slotId" [disabled]="!s.available" [checked]="slotId() === s.slotId" (change)="slotId.set(s.slotId)" />
                    <span class="t">{{ s.startTime }} – {{ s.endTime }}</span>
                    @if (s.available) { <span class="ok">Available{{ s.remaining ? ' · ' + s.remaining + ' seat' + (s.remaining === 1 ? '' : 's') + ' left' : '' }}</span> }
                    @else { <span class="no">{{ s.reason || 'Not available' }}</span> }
                  </label>
                }
              </div>
            }
          } @else {
            <p class="hint">Pick a date to see which times the website allows.</p>
          }

          @if (o.blocksOnCurrentDate.length) {
            <div class="lbl">Blocked times on the old date</div>
            <p class="hint">These overlap the old time. If one was blocked for this booking (for example an event), you can take it down so the old time reopens on the website.</p>
            @for (b of o.blocksOnCurrentDate; track b.id) {
              <label class="chk">
                <input type="checkbox" [checked]="removeIds().includes(b.id)" (change)="toggleBlock(b.id, $any($event.target).checked)" />
                <span>Also remove: <b>{{ b.allSlots ? 'Whole day' : b.startTime + ' – ' + b.endTime }}</b> · {{ b.reason || 'Blocked' }}</span>
              </label>
            }
          }

          <label class="chk top">
            <input type="checkbox" [ngModel]="notify()" (ngModelChange)="notify.set($event)" />
            <span>Email the customer the new date and time</span>
          </label>

          <label class="lbl" for="rs-reason">Reason (optional, included in the email)</label>
          <input id="rs-reason" class="inp" type="text" maxlength="200" [ngModel]="reason()" (ngModelChange)="reason.set($event)" placeholder="e.g. Customer asked for a different date" autocomplete="off" />

          @if (picked(); as p) {
            <div class="sum" role="status">
              <b>{{ o.booking.date | date: 'EEE d MMM' }}</b> {{ o.booking.slot?.startTime }} → <b>{{ date() | date: 'EEE d MMM' }}</b> {{ p.startTime }} – {{ p.endTime }}.
              The old time reopens on the website straight away.
            </div>
          }
        } }
      </ng-container>

      <ng-template #footerTpl>
        <button nz-button (click)="close()" [disabled]="saving()">Cancel</button>
        <button nz-button nzType="primary" [disabled]="!picked() || saving() || loading()" [nzLoading]="saving()" (click)="submit()">Move booking</button>
      </ng-template>
    </nz-modal>
  `,
  styles: `
    .now { display: grid; gap: 2px; background: #f3f6f4; border: 1px solid var(--bp-line); border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; }
    .now small { color: var(--bp-muted); text-transform: uppercase; letter-spacing: .07em; font-size: 11px; font-weight: 600; }
    .now span { color: var(--bp-ink-2); font-size: 13px; } .now .when { font-weight: 600; color: var(--bp-ink); }
    .lbl { display: block; font-size: 12px; font-weight: 600; color: var(--bp-ink-2); margin: 14px 0 6px; }
    .inp { width: 100%; border: 1px solid var(--bp-line-strong); border-radius: 8px; padding: 8px 10px; font: inherit; background: #fff; color: var(--bp-ink); }
    .inp:focus { outline: 0; border-color: var(--bp-brand); box-shadow: 0 0 0 3px rgba(8, 70, 61, .16); }
    .hint { color: var(--bp-muted); font-size: 12.5px; margin: 6px 0 8px; } .err { color: var(--bp-bad); }
    .slots { display: grid; gap: 6px; }
    .slot { display: grid; grid-template-columns: 20px 160px 1fr; align-items: center; gap: 8px; border: 1px solid var(--bp-line-strong); border-radius: 8px; padding: 8px 10px; cursor: pointer; }
    .slot.on { border-color: var(--bp-brand); background: #eef5f2; } .slot.off { cursor: not-allowed; background: #f7f7f6; }
    .slot .t { font-weight: 600; font-variant-numeric: tabular-nums; } .slot.off .t { color: var(--bp-muted); }
    .slot .ok { color: var(--bp-ok, #1b7a4b); font-size: 12.5px; } .slot .no { color: var(--bp-bad); font-size: 12.5px; }
    .chk { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; margin: 6px 0; cursor: pointer; } .chk input { margin-top: 3px; } .chk.top { margin-top: 16px; }
    .sum { margin-top: 14px; padding: 10px 12px; border-radius: 10px; background: #eef5f2; border: 1px solid var(--bp-line); font-size: 13px; }
  `,
})
export class RescheduleDialog {
  private readonly api = inject(Api);
  private readonly notifyService = inject(NzNotificationService);

  /** Booking to move; null/empty keeps the dialog closed. */
  readonly bookingId = input<string | null>(null);
  readonly closed = output<void>();
  /** Fired after the booking was moved so the drawer and the list can reload. */
  readonly moved = output<void>();

  protected readonly today = todayYmd();
  protected readonly opts = signal<RescheduleOptions | null>(null);
  protected readonly loading = signal(false);
  protected readonly slotsLoading = signal(false);
  protected readonly loadError = signal('');
  protected readonly saving = signal(false);
  protected readonly date = signal('');
  protected readonly slotId = signal('');
  protected readonly removeIds = signal<string[]>([]);
  protected readonly notify = signal(true);
  protected readonly reason = signal('');

  /** The chosen slot, only while it is still a valid yes. */
  protected readonly picked = computed<RescheduleSlot | null>(() => {
    const s = this.opts()?.slots.find((x) => x.slotId === this.slotId());
    return s && s.available && this.opts()?.date === this.date() ? s : null;
  });

  private loadToken = 0;

  constructor() {
    effect(() => {
      const id = this.bookingId();
      untracked(() => {
        this.opts.set(null);
        this.date.set('');
        this.slotId.set('');
        this.removeIds.set([]);
        this.notify.set(true);
        this.reason.set('');
        this.loadError.set('');
        if (id) void this.load(id, '');
      });
    });
  }

  private async load(id: string, date: string): Promise<void> {
    const token = ++this.loadToken;
    (date ? this.slotsLoading : this.loading).set(true);
    try {
      const res = await firstValueFrom(this.api.rescheduleOptions(id, date || undefined));
      if (token !== this.loadToken) return; // a newer request replaced this one
      this.opts.set(res.result);
      this.loadError.set('');
    } catch (err: unknown) {
      if (token !== this.loadToken) return;
      const msg = (err as { error?: { message?: string } })?.error?.message || 'Could not load the reschedule options. Please try again.';
      if (date) { this.notifyService.error('Error', msg); this.opts.update((o) => (o ? { ...o, date: null, slots: [] } : o)); }
      else this.loadError.set(msg);
    } finally {
      if (token === this.loadToken) { this.loading.set(false); this.slotsLoading.set(false); }
    }
  }

  protected pickDate(value: string): void {
    this.date.set(value || '');
    this.slotId.set('');
    const id = this.bookingId();
    if (id && value) void this.load(id, value);
    else this.opts.update((o) => (o ? { ...o, date: null, slots: [] } : o));
  }

  protected toggleBlock(id: string, on: boolean): void {
    this.removeIds.update((l) => (on ? [...new Set([...l, id])] : l.filter((x) => x !== id)));
  }

  protected close(): void {
    if (!this.saving()) this.closed.emit();
  }

  protected async submit(): Promise<void> {
    const id = this.bookingId();
    const slot = this.picked();
    if (!id || !slot || this.saving()) return;
    this.saving.set(true);
    try {
      const res = await firstValueFrom(
        this.api.reschedule(id, {
          date: this.date(),
          slotId: slot.slotId,
          reason: this.reason().trim() || undefined,
          notifyCustomer: this.notify(),
          removeBlockIds: this.removeIds(),
        }),
      );
      const r = res.result;
      if (this.notify() && !r.emailSent) this.notifyService.warning('Moved, but the email was not sent', 'The booking was moved. The email to the customer could not be sent, so please tell them yourself.');
      else this.notifyService.success('Booking moved', res.message || 'Booking moved');
      if (r.blocksNotRemoved?.length) this.notifyService.warning('A block was not removed', r.blocksNotRemoved.map((b) => b.reason).join('. '));
      this.moved.emit();
      this.closed.emit();
    } catch (err: unknown) {
      const e = err as { error?: { message?: string } };
      this.notifyService.error('Not moved', e?.error?.message || 'Could not move this booking. Nothing was changed.');
      // The picture may be stale (for example the slot was just taken): show the server's current yes/no.
      void this.load(id, this.date());
    } finally {
      this.saving.set(false);
    }
  }
}
