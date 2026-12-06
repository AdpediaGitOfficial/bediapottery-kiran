import { DatePipe, DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { Observable, catchError, firstValueFrom, of, switchMap, tap } from 'rxjs';
import { Api } from '../../core/api/api';
import { BookingDetail } from '../../core/api/models';
import { SessionService } from '../../core/session.service';
import { dateOnly, todayYmd } from '../../core/dates';
import { Badge, BOOKING_TONE, GIFT_TONE, PAYMENT_TONE } from '../../shared/badge';
import { telHref, waHref } from '../../shared/contact';
import { timeAgo } from './bookings-table';
import { RescheduleDialog } from './reschedule-dialog';

/** Journey steps drawn per clay (same as the legacy detail page). Terracotta has no painting stage. */
const JOURNEY: Record<string, string[]> = {
  terracotta: ['created', 'drying', 'firing', 'ready', 'collected'],
  ceramic: ['created', 'drying', 'firing', 'painting', 'ready', 'collected'],
};
const LABEL: Record<string, string> = {
  created: 'Created', drying: 'Drying', firing: 'Firing', painting: 'Painting', delay: 'Delayed',
  ready: 'Ready for collection', collected: 'Collected', discarded: 'Discarded',
};
const SHORT: Record<string, string> = { ready: 'Ready' };
const STEP_DATE: Record<string, string> = {
  created: 'startedAt', drying: 'dryingAt', firing: 'firingAt', painting: 'paintingAt', ready: 'readyAt', collected: 'collectedAt',
};
/** A booking has "reached confirmed" once tracking moves it to completed/collected, so equality with 'confirmed' would hide the card. */
const CONFIRMED_OR_LATER = ['confirmed', 'completed', 'collected'];

type Tone = 'info' | 'warn' | 'ok' | 'bad';
interface NextStep { tone: Tone; icon: string; theme: 'fill' | 'outline'; strong: string; rest: string }
interface FooterAction { label: string; primary: boolean; disabled?: boolean; href?: string; external?: boolean; run?: () => void }
interface Footer { why: string; actions: FooterAction[] }

@Component({
  selector: 'app-booking-drawer',
  imports: [DatePipe, DecimalPipe, TitleCasePipe, FormsModule, NzDrawerModule, NzButtonModule, NzIconModule, NzSkeletonModule, NzModalModule, NzNotificationModule, Badge, RescheduleDialog],
  template: `
    <nz-drawer [nzVisible]="!!bookingId()" [nzWidth]="560" nzPlacement="right" [nzTitle]="titleTpl" [nzExtra]="navTpl" [nzFooter]="footer() ? footerTpl : undefined" (nzOnClose)="closed.emit()" [nzMaskClosable]="true">
      <ng-template #titleTpl>
        <div class="ttl">
          <span class="mono no">{{ detail()?.bookingNumber || 'Booking' }}</span>
          @if (detail(); as b) {
            <div class="meta">
              <app-badge [tone]="tone(BOOKING_TONE, b.bookingStatus)">{{ b.bookingStatus | titlecase }}</app-badge>
              @if (b.paymentStatus !== 'paid') { <app-badge [tone]="tone(PAYMENT_TONE, b.paymentStatus)">{{ paymentLabel(b.paymentStatus) }}</app-badge> }
              @if (clayCategory(); as c) { <app-badge tone="info">{{ c === 'ceramic' ? 'Ceramic' : 'Terracotta' }}</app-badge> }
              @if (b.bookingType && b.bookingType !== 'normal' && b.bookingType !== 'pottery') { <app-badge tone="brand">{{ b.bookingType | titlecase }}</app-badge> }
              @if (b.bookingType === 'gift' && b.giftStatus) { <app-badge [tone]="tone(GIFT_TONE, b.giftStatus)">Gift {{ b.giftStatus }}</app-badge> }
              <span class="mut">Created {{ b.createdAt | date: 'd MMM y, h:mm a' }}</span>
            </div>
          }
        </div>
      </ng-template>

      <ng-template #navTpl>
        @if (navLabel()) { <span class="navlabel">{{ navLabel() }}</span> }
        <button type="button" class="nb" [disabled]="!hasPrev()" (click)="prev.emit()" aria-label="Previous booking" title="Previous booking (↑)"><span nz-icon nzType="arrow-up" nzTheme="outline"></span></button>
        <button type="button" class="nb" [disabled]="!hasNext()" (click)="next.emit()" aria-label="Next booking" title="Next booking (↓)"><span nz-icon nzType="arrow-down" nzTheme="outline"></span></button>
      </ng-template>

      <ng-container *nzDrawerContent>
        @if (loading()) {
          <nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 10 }" />
        } @else if (error()) {
          <div class="err" role="alert">Could not load this booking. <button class="link" (click)="reload()">Try again</button></div>
        } @else { @if (detail(); as b) {
          <div class="stack">
            @if (nextStep(); as n) {
              <div class="next" [class]="'next ' + n.tone" role="status">
                <span nz-icon [nzType]="n.icon" [nzTheme]="n.theme"></span>
                <span><b>{{ n.strong }}</b> {{ n.rest }}</span>
              </div>
            }

            <section class="facts" aria-label="Booking summary">
              <div><small>Workshop</small><b>{{ b.workshopTitle || optionTitles() }}</b></div>
              <div><small>Session</small>
                @if (b.bookingDate) { <b>{{ isToday() ? 'Today' : (b.bookingDate | date: 'EEE d MMM') }}</b><span>{{ isToday() ? (b.bookingDate | date: 'EEE d MMM') + ' · ' : '' }}{{ b.slotStartTime || b.startTime }}{{ (b.slotEndTime || b.endTime) ? ' – ' + (b.slotEndTime || b.endTime) : '' }}</span> }
                @else { <b>—</b> }
              </div>
              <div><small>Guests</small><b>{{ guests() || (b.totalPeople ?? '—') }}</b></div>
              <div><small>Total</small><b class="tabular">{{ b.currency || 'AED' }} {{ b.grandTotal ?? 0 | number: '1.0-2' }}</b><span>{{ paymentLabel(b.paymentStatus).toLowerCase() }}</span></div>
            </section>

            @if (canReschedule()) {
              <section class="card resched">
                <h4>Date and time</h4>
                <p class="hint">Customer asked for another date? Move this booking. The old time reopens on the website straight away.</p>
                <div class="links"><button nz-button (click)="showReschedule.set(true)"><span nz-icon nzType="calendar" nzTheme="outline"></span>Reschedule…</button></div>
              </section>
            }

            <section class="card">
              <h4>Customer</h4>
              <div class="name">{{ fullName() }}</div>
              @if (b.customer?.phone) {
                <div class="crow"><span class="k">Phone</span>
                  <span class="v">@if (tel()) { <a [href]="tel()">{{ b.customer?.phone }}</a> } @else { {{ b.customer?.phone }} }</span>
                  <button type="button" class="ib" (click)="copy(b.customer?.phone, 'Phone number')"><span nz-icon nzType="copy" nzTheme="outline"></span>Copy</button></div>
              }
              @if (b.customer?.email) {
                <div class="crow"><span class="k">Email</span>
                  <span class="v"><a [href]="'mailto:' + b.customer?.email">{{ b.customer?.email }}</a></span>
                  <button type="button" class="ib" (click)="copy(b.customer?.email, 'Email')"><span nz-icon nzType="copy" nzTheme="outline"></span>Copy</button></div>
              }
              <div class="crow end">
                @if (wa()) { <a class="ib" [href]="wa()" target="_blank" rel="noopener noreferrer"><span nz-icon nzType="whats-app" nzTheme="outline"></span>WhatsApp</a> }
                @if (address()) { <button type="button" class="more" (click)="showAddress.set(!showAddress())" [attr.aria-expanded]="showAddress()">{{ showAddress() ? 'Hide address' : 'More' }}</button> }
              </div>
              @if (showAddress() && address()) { <div class="crow"><span class="k">Address</span><span class="v wrap">{{ address() }}</span></div> }
            </section>

            @if (notes().length) {
              <section class="callout" aria-label="Notes">
                @for (n of notes(); track n.label) { <div><h4>{{ n.label }}</h4><p>{{ n.text }}</p></div> }
              </section>
            }

            @if (canTrack()) {
              <section class="card">
                <h4>Pottery tracking@if (isTrackable()) { · {{ clayLabel() }} }</h4>

                @if (!isTrackable()) {
                  <p class="hint">No tracking needed: tracking only applies to Terracotta and Ceramic pieces, which stay in the studio to be fired. Air-dry pieces go home on the day.</p>
                  @if (isCollected()) { <app-badge tone="ok">Collected</app-badge> }
                } @else {
                  @let t = tracking();
                  <ol class="journey" aria-label="Pottery journey">
                    @for (s of journeySteps(); track s.status; let i = $index) {
                      <li [class.done]="t && i < currentStep()" [class.cur]="t && i === currentStep()" [class.warn]="t && i === currentStep() && t.status === 'delay'" [class.bad]="t && i === currentStep() && t.status === 'discarded'">
                        <i></i><b>{{ s.short }}</b><small>{{ s.date ? (s.date | date: 'd MMM') : '—' }}</small>
                      </li>
                    }
                  </ol>

                  @if (!t) {
                    <p class="hint">Not started. When the workshop is over, type each code written on the pieces and press Enter. The customer is emailed a tracking link and the journey starts at Created.</p>
                  }

                  @if (t?.isDelayed && t?.delayNote) { <p class="hint">Delay note shown to the customer: “{{ t?.delayNote }}”</p> }

                  @if (!t || !isJourneyClosed()) {
                    <label class="lbl" for="code-in">Item codes</label>
                    <div class="chips" (click)="codeInput.focus()">
                      @for (c of codes(); track c) { <span class="chip">{{ c }}<button type="button" (click)="removeCode(c); $event.stopPropagation()" [attr.aria-label]="'Remove ' + c">✕</button></span> }
                      <input #codeInput id="code-in" [ngModel]="codeDraft()" (ngModelChange)="codeDraft.set($event)" (keydown)="onCodeKey($event)" (blur)="commitDraft()" (paste)="onCodePaste($event)"
                        [placeholder]="codes().length ? 'Add another code' : 'e.g. BP-1042, then Enter'" autocomplete="off" />
                    </div>
                    <div class="fine"><span>Paste several at once, separated by commas or new lines.</span>
                      @if (t && codesChanged()) { <button type="button" class="link" [disabled]="saving()" (click)="saveItemCodes()">Save codes</button> } @else { <span>{{ codes().length }} code{{ codes().length === 1 ? '' : 's' }}</span> }
                    </div>
                  } @else if (codes().length) {
                    <label class="lbl">Item codes</label>
                    <div class="chips ro">@for (c of codes(); track c) { <span class="chip">{{ c }}</span> }</div>
                  }

                  @if (t) {
                    <dl class="info">
                      @if (t.estimatedReadyFrom) { <dt>Estimated ready</dt><dd>{{ t.estimatedReadyFrom | date: 'd MMM y' }}{{ t.estimatedReadyTo ? ' to ' + (t.estimatedReadyTo | date: 'd MMM y') : '' }}</dd> }
                      @if (t.paintingWindowEnd) { <dt>Painting window ends</dt><dd>{{ t.paintingWindowEnd | date: 'd MMM y' }}</dd> }
                      @if (t.estimatedCollectionDate) { <dt>Collect from</dt><dd>{{ t.estimatedCollectionDate | date: 'd MMM y' }}</dd> }
                      @if (t.collectionDeadline) { <dt>Collect by</dt><dd>{{ t.collectionDeadline | date: 'd MMM y' }}</dd> }
                      @if (t.collectedAt) { <dt>Collected</dt><dd>{{ t.collectedAt | date: 'd MMM y' }}</dd> }
                      @if (t.discardedAt) { <dt>Discarded</dt><dd>{{ t.discardedAt | date: 'd MMM y' }}</dd> }
                    </dl>

                    @if (!isJourneyClosed()) {
                      <div class="links">
                        @if (t.status !== 'delay' && t.status !== 'ready') { <button type="button" class="link sec" (click)="showDelay.set(!showDelay())" [attr.aria-expanded]="showDelay()">Mark delayed…</button> }
                        @if (t.status === 'ready') { <button type="button" class="link sec danger" [disabled]="saving()" (click)="markDiscarded()">Discard…</button> }
                        @if (t.trackingUrl) { <button type="button" class="link sec" (click)="copyLink(t.trackingUrl)">Copy tracking link</button> }
                      </div>
                      @if (showDelay()) {
                        <div class="delay">
                          <input class="note" type="text" [ngModel]="delayNote()" (ngModelChange)="delayNote.set($event)" placeholder="Optional note about the delay (shown to the customer)" aria-label="Delay note" />
                          <button nz-button [disabled]="saving()" (click)="markDelayed()"><span nz-icon nzType="tool" nzTheme="outline"></span>Mark delayed</button>
                        </div>
                      }
                    } @else if (t.trackingUrl) {
                      <div class="links"><button type="button" class="link sec" (click)="copyLink(t.trackingUrl)">Copy tracking link</button></div>
                    }
                  }
                }
              </section>
            }

            <details class="fold">
              <summary><span class="t">Order</span><span class="s">{{ optionTitles() }} · {{ guests() || (b.totalPeople ?? 0) + ' guests' }} · {{ b.currency || 'AED' }} {{ b.grandTotal ?? 0 | number: '1.0-2' }}</span></summary>
              <div class="det">
                <table class="hist">
                  <thead><tr><th>Package</th><th>Guests</th><th class="r">Price</th><th class="r">Subtotal</th></tr></thead>
                  <tbody>
                    @for (i of b.items ?? []; track $index) {
                      <tr><td>{{ i.optionTitle || '—' }}</td><td>{{ i.adult ?? 0 }} adult{{ (i.adult ?? 0) === 1 ? '' : 's' }}{{ i.child ? ', ' + i.child + ' child' + (i.child === 1 ? '' : 'ren') : '' }}</td><td class="r tabular">{{ i.price ?? 0 | number: '1.0-2' }}</td><td class="r tabular">{{ i.subtotal ?? 0 | number: '1.0-2' }}</td></tr>
                    }
                    <tr><td colspan="3">Subtotal</td><td class="r tabular">{{ b.totalAmount ?? 0 | number: '1.0-2' }}</td></tr>
                    <tr><td colspan="3">Tax{{ b.taxPercent ? ' (' + b.taxPercent + '%)' : '' }}</td><td class="r tabular">{{ b.taxAmount ?? 0 | number: '1.0-2' }}</td></tr>
                    <tr class="tot"><td colspan="3">Total</td><td class="r tabular">{{ b.currency || 'AED' }} {{ b.grandTotal ?? 0 | number: '1.0-2' }}</td></tr>
                  </tbody>
                </table>
              </div>
            </details>

            @if (hasGift()) {
              <details class="fold">
                <summary><span class="t">Gift</span><span class="s">{{ b.giftDetails?.recipientName || b.giftDetails?.voucherCode || '' }}</span></summary>
                <div class="det">
                  <dl class="info">
                    @if (b.giftDetails?.recipientName) { <dt>Recipient</dt><dd>{{ b.giftDetails?.recipientName }}</dd> }
                    @if (b.giftDetails?.giftFor) { <dt>For</dt><dd>{{ b.giftDetails?.giftFor }}</dd> }
                    @if (b.giftDetails?.occasion) { <dt>Occasion</dt><dd>{{ b.giftDetails?.occasion }}</dd> }
                    @if (b.giftDetails?.voucherCode) { <dt>Voucher code</dt><dd class="mono">{{ b.giftDetails?.voucherCode }}</dd> }
                    @if (b.giftDetails?.sentAt) { <dt>Sent</dt><dd>{{ b.giftDetails?.sentAt | date: 'd MMM y' }}</dd> }
                    @if (b.giftValidity) { <dt>Valid until</dt><dd>{{ b.giftValidity | date: 'd MMM y' }}</dd> }
                  </dl>
                </div>
              </details>
            }

            @if (tracking()?.history?.length) {
              <details class="fold">
                <summary><span class="t">Status history</span><span class="s">{{ tracking()!.history!.length }} update{{ tracking()!.history!.length === 1 ? '' : 's' }}</span></summary>
                <div class="det">
                  <table class="hist">
                    <thead><tr><th>Status</th><th>When</th><th>By</th><th>Note</th></tr></thead>
                    <tbody>
                      @for (h of tracking()!.history!; track h.at + h.status) {
                        <tr><td>{{ label(h.status) }}</td><td>{{ h.at | date: 'd MMM y, h:mm a' }}</td><td>{{ h.by === 'system' ? 'Automatic' : 'Admin' }}</td><td>{{ h.note || '—' }}</td></tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }
          </div>
        } }
      </ng-container>

      <ng-template #footerTpl>
        @if (footer(); as f) {
          <div class="foot">
            <span class="why">{{ f.why }}</span>
            @for (a of f.actions; track a.label) {
              @if (a.href) {
                <a nz-button [nzType]="a.primary ? 'primary' : 'default'" nzSize="large" [href]="a.href" [attr.target]="a.external ? '_blank' : null" [attr.rel]="a.external ? 'noopener noreferrer' : null">{{ a.label }}</a>
              } @else {
                <button nz-button [nzType]="a.primary ? 'primary' : 'default'" nzSize="large" [disabled]="a.disabled || saving()" (click)="a.run?.()">{{ a.label }}</button>
              }
            }
          </div>
        }
      </ng-template>
    </nz-drawer>
    <app-reschedule-dialog [bookingId]="showReschedule() ? bookingId() : null" (closed)="showReschedule.set(false)" (moved)="onMoved()" />
  `,
  styles: `
    .mono { font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-weight: 600; }
    .ttl { display: flex; flex-direction: column; gap: 6px; } .no { font-size: 17px; }
    .meta { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-weight: 400; }
    .mut { color: var(--bp-muted); font-size: 12.5px; } .err { color: var(--bp-bad); }
    .link { border: 0; background: none; color: var(--bp-brand); text-decoration: underline; cursor: pointer; font: inherit; padding: 0; } .link:disabled { opacity: .5; cursor: progress; }
    .link.sec { color: var(--bp-ink-2); font-size: 12.5px; } .link.danger { color: var(--bp-bad); }
    .navlabel { color: var(--bp-muted); font-size: 12px; margin-right: 6px; }
    .nb { width: 30px; height: 30px; margin-left: 4px; border: 1px solid var(--bp-line-strong); border-radius: 8px; background: #fff; color: var(--bp-ink-2); cursor: pointer; }
    .nb:hover:not(:disabled) { border-color: var(--bp-brand); color: var(--bp-brand); } .nb:disabled { opacity: .4; cursor: not-allowed; }
    .stack { display: grid; gap: 12px; align-content: start; }
    .next { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; border: 1px solid transparent; font-size: 13.5px; }
    .next .anticon { font-size: 15px; margin-top: 3px; }
    .next.info { background: var(--bp-info-soft); color: #1d4678; border-color: #d3e1f5; } .next.warn { background: var(--bp-warn-soft); color: #7a4a00; border-color: #f0d9ac; }
    .next.ok { background: var(--bp-ok-soft); color: #17593d; border-color: #c9e6d8; } .next.bad { background: var(--bp-bad-soft); color: #8c2a24; border-color: #f2cbc7; }
    .facts { display: grid; grid-template-columns: 1.35fr 1.35fr .95fr .95fr; border: 1px solid var(--bp-line); border-radius: 12px; }
    .facts > div { padding: 9px 12px; min-width: 0; } .facts > div + div { border-left: 1px solid var(--bp-line); }
    .facts small { display: block; color: var(--bp-muted); font-size: 11px; letter-spacing: .05em; text-transform: uppercase; font-weight: 600; }
    .facts b { display: block; font-weight: 600; line-height: 1.3; } .facts span { display: block; color: var(--bp-muted); font-size: 12.5px; }
    .card { border: 1px solid var(--bp-line); border-radius: 12px; padding: 12px 14px; }
    h4 { margin: 0 0 8px; font-size: 11px; letter-spacing: .07em; text-transform: uppercase; color: var(--bp-muted); font-weight: 600; }
    .name { font-weight: 650; font-size: 16px; margin-bottom: 2px; }
    .crow { display: flex; align-items: center; gap: 8px; padding: 4px 0; } .crow.end { padding-top: 8px; justify-content: space-between; }
    .crow .k { width: 54px; color: var(--bp-muted); font-size: 12.5px; flex: none; } .crow .v { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .crow .v.wrap { white-space: normal; }
    .crow a:not(.ib) { color: var(--bp-ink); text-decoration: none; border-bottom: 1px dotted var(--bp-line-strong); }
    .ib { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border: 1px solid var(--bp-line-strong); background: #fff; border-radius: 7px; font: inherit; font-size: 12px; color: var(--bp-ink-2); cursor: pointer; text-decoration: none; }
    .ib:hover { border-color: var(--bp-brand); color: var(--bp-brand); }
    .more { border: 0; background: none; color: var(--bp-brand); font: inherit; font-size: 12.5px; text-decoration: underline; cursor: pointer; padding: 4px 0; }
    .callout { border: 1px solid #f0d9ac; background: #fff8e8; border-radius: 12px; padding: 11px 14px; display: grid; gap: 8px; }
    .callout h4 { color: var(--bp-warn); margin: 0 0 2px; font-weight: 650; } .callout p { margin: 0; color: #4d3300; white-space: pre-wrap; }
    .hint { color: var(--bp-ink-2); font-size: 13px; margin: 4px 0 10px; }
    .journey { list-style: none; display: flex; margin: 4px 0 12px; padding: 0; }
    .journey li { flex: 1; display: flex; flex-direction: column; align-items: center; position: relative; text-align: center; min-width: 0; }
    .journey li::before { content: ''; position: absolute; top: 10px; left: -50%; width: 100%; height: 2px; background: var(--bp-line-strong); } .journey li:first-child::before { display: none; }
    .journey li.done::before, .journey li.cur::before { background: var(--bp-brand); }
    .journey i { position: relative; z-index: 1; width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 2px solid var(--bp-line-strong); display: grid; place-items: center; }
    .journey li.done i { background: var(--bp-brand); border-color: var(--bp-brand); } .journey li.done i::after { content: '✓'; color: #fff; font-size: 11px; font-style: normal; }
    .journey li.cur i { border-color: var(--bp-brand); box-shadow: 0 0 0 4px var(--bp-brand-soft); } .journey li.cur i::after { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--bp-brand); }
    .journey li.warn::before { background: #d9962b; } .journey li.warn i { border-color: #d9962b; box-shadow: 0 0 0 4px var(--bp-warn-soft); } .journey li.warn i::after { background: #d9962b; }
    .journey li.bad::before { background: var(--bp-bad); } .journey li.bad i { border-color: var(--bp-bad); box-shadow: 0 0 0 4px var(--bp-bad-soft); } .journey li.bad i::after { background: var(--bp-bad); }
    .journey b { margin-top: 6px; font-size: 12px; font-weight: 600; } .journey small { color: var(--bp-muted); font-size: 11px; }
    .journey li:not(.done):not(.cur) b { color: var(--bp-muted); font-weight: 500; }
    .lbl { display: block; margin: 8px 0 4px; font-weight: 550; font-size: 13px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-height: 42px; padding: 6px 8px; border: 1px solid var(--bp-line-strong); border-radius: 10px; background: #fff; cursor: text; }
    .chips:focus-within { border-color: var(--bp-brand); box-shadow: 0 0 0 3px rgba(8, 70, 61, .14); } .chips.ro { border: 0; padding: 0; min-height: 0; cursor: default; }
    .chips input { flex: 1; min-width: 130px; border: 0; outline: 0; font: inherit; background: none; padding: 4px; color: var(--bp-ink); }
    .chip { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 4px 0 10px; border-radius: 99px; background: var(--bp-brand-soft); color: var(--bp-brand); font: 600 12.5px ui-monospace, Menlo, monospace; }
    .chip button { border: 0; background: none; width: 18px; height: 18px; border-radius: 50%; color: inherit; line-height: 1; cursor: pointer; } .chip button:hover { background: rgba(8, 70, 61, .14); }
    .chips.ro .chip { background: #eef2f0; color: var(--bp-ink-2); padding: 0 10px; }
    .fine { display: flex; justify-content: space-between; gap: 8px; color: var(--bp-muted); font-size: 12px; margin: 6px 0 0; }
    .links { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; }
    .delay { display: grid; gap: 8px; margin-top: 10px; }
    .note { width: 100%; border: 1px solid var(--bp-line-strong); border-radius: 8px; padding: 8px 10px; font: inherit; background: #fff; color: var(--bp-ink); }
    .note:focus { outline: 0; border-color: var(--bp-brand); box-shadow: 0 0 0 3px rgba(8, 70, 61, .16); }
    dl { display: grid; grid-template-columns: 130px 1fr; gap: 4px 12px; margin: 8px 0 0; font-size: 13px; } dt { color: var(--bp-muted); } dd { margin: 0; word-break: break-word; }
    .fold { border: 1px solid var(--bp-line); border-radius: 12px; }
    .fold summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 8px; padding: 11px 14px; } .fold summary::-webkit-details-marker { display: none; }
    .fold .t { font-size: 11px; letter-spacing: .07em; text-transform: uppercase; color: var(--bp-muted); font-weight: 600; }
    .fold .s { flex: 1; text-align: right; color: var(--bp-ink-2); font-size: 13px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .fold summary::after { content: '▾'; color: var(--bp-muted); font-size: 11px; } .fold[open] summary::after { content: '▴'; }
    .det { padding: 0 14px 12px; }
    .hist { width: 100%; border-collapse: collapse; font-size: 12.5px; } .hist th { text-align: left; color: var(--bp-muted); font-weight: 600; padding: 4px 8px 4px 0; }
    .hist td { padding: 6px 8px 6px 0; border-top: 1px solid var(--bp-line); vertical-align: top; } .r { text-align: right; } .hist td.r, .hist th.r { padding-right: 0; }
    .tot td { font-weight: 650; } .tabular { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; }
    .why { flex: 1; color: var(--bp-muted); font-size: 12px; min-width: 0; }
  `,
})
export class BookingDrawer {
  private readonly api = inject(Api);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);
  private readonly session = inject(SessionService);

  /** Booking id to show; null/empty keeps the drawer closed. */
  readonly bookingId = input<string | null>(null);
  /** Position in the list behind the drawer, e.g. "3 of 10", with the arrows that step through it. */
  readonly navLabel = input('');
  readonly hasPrev = input(false);
  readonly hasNext = input(false);
  readonly closed = output<void>();
  readonly prev = output<void>();
  readonly next = output<void>();
  /** Fired after a successful tracking action so the list and the dashboard counts can refresh. */
  readonly changed = output<void>();

  protected readonly BOOKING_TONE = BOOKING_TONE;
  protected readonly PAYMENT_TONE = PAYMENT_TONE;
  protected readonly GIFT_TONE = GIFT_TONE;

  protected readonly detail = signal<BookingDetail | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal(false);
  protected readonly saving = signal(false);
  protected readonly codes = signal<string[]>([]);
  private readonly savedCodes = signal<string[]>([]);
  protected readonly codeDraft = signal('');
  protected readonly delayNote = signal('');
  protected readonly showAddress = signal(false);
  protected readonly showDelay = signal(false);
  protected readonly showReschedule = signal(false);

  /**
   * Offered to admins on a paid, dated, not-yet-run pottery/event/gift session. This only hides a button:
   * the server enforces the role and every rule again, and says why when it refuses.
   */
  protected readonly canReschedule = computed(() => {
    const b = this.detail();
    if (!b || !this.session.isAdmin()) return false;
    const type = b.bookingType ?? 'pottery';
    return (
      ['pottery', 'events', 'gift'].includes(type) &&
      b.paymentStatus === 'paid' &&
      !!b.bookingDate &&
      !['cancelled', 'completed', 'collected'].includes(b.bookingStatus) &&
      !b.trackingSummary?.isTracked &&
      !this.isPast()
    );
  });

  protected readonly tracking = computed(() => {
    const t = this.detail()?.trackingSummary;
    return t?.isTracked ? t : null;
  });
  protected readonly clayCategory = computed(() => this.detail()?.trackingSummary?.clayCategory || null);
  protected readonly isTrackable = computed(() => !!this.clayCategory());
  protected readonly clayLabel = computed(() => (this.clayCategory() === 'ceramic' ? 'Ceramic clay' : 'Terracotta clay'));
  protected readonly isCollected = computed(() => this.detail()?.bookingStatus === 'collected');
  /** Tracking applies to a paid booking that has reached confirmed. */
  protected readonly canTrack = computed(() => {
    const b = this.detail();
    return !!b && b.paymentStatus === 'paid' && CONFIRMED_OR_LATER.includes(b.bookingStatus);
  });
  protected readonly isJourneyClosed = computed(() => ['collected', 'discarded'].includes(this.tracking()?.status ?? ''));
  /** Ceramic only; offered until the piece is ready. */
  protected readonly canOpenPainting = computed(() => {
    const t = this.tracking();
    return this.clayCategory() === 'ceramic' && !!t && t.status !== 'painting' && t.status !== 'ready';
  });
  protected readonly codesChanged = computed(() => JSON.stringify(this.codes()) !== JSON.stringify(this.savedCodes()));

  protected readonly journeySteps = computed(() => {
    const t = this.tracking() as Record<string, unknown> | null;
    return (JOURNEY[this.clayCategory() || 'terracotta'] ?? []).map((status) => ({
      status,
      label: LABEL[status],
      short: SHORT[status] ?? LABEL[status],
      date: t ? (t[STEP_DATE[status]] as string | undefined) : undefined,
    }));
  });

  /** A delayed piece still sits at Firing; a discarded one stops at Ready. */
  protected readonly currentStep = computed(() => {
    const s = this.tracking()?.status;
    if (!s) return -1;
    const at = s === 'delay' ? 'firing' : s === 'discarded' ? 'ready' : s;
    return this.journeySteps().findIndex((x) => x.status === at);
  });

  protected readonly fullName = computed(() => {
    const c = this.detail()?.customer;
    return `${c?.firstName ?? ''} ${c?.lastName ?? ''}`.trim() || '—';
  });
  protected readonly address = computed(() => {
    const c = this.detail()?.customer;
    return [c?.address, c?.city, c?.country].filter(Boolean).join(', ');
  });
  protected readonly tel = computed(() => telHref(this.detail()?.customer?.phone));
  protected readonly wa = computed(() => waHref(this.detail()?.customer?.phone));
  protected readonly hasGift = computed(() => Object.entries(this.detail()?.giftDetails ?? {}).some(([k, v]) => k !== 'personalMessage' && v !== null && v !== undefined && v !== ''));
  protected readonly guests = computed(() => {
    const tot = (this.detail()?.items ?? []).reduce<{ a: number; c: number }>((x, i) => ({ a: x.a + (i.adult ?? 0), c: x.c + (i.child ?? 0) }), { a: 0, c: 0 });
    const parts: string[] = [];
    if (tot.a) parts.push(`${tot.a} adult${tot.a === 1 ? '' : 's'}`);
    if (tot.c) parts.push(`${tot.c} child${tot.c === 1 ? '' : 'ren'}`);
    return parts.join(', ');
  });
  protected readonly isToday = computed(() => {
    const d = this.detail()?.bookingDate;
    return !!d && dateOnly(d) === todayYmd();
  });
  private readonly isPast = computed(() => {
    const d = this.detail()?.bookingDate;
    return !!d && dateOnly(d) < todayYmd();
  });

  /** Customer note and the gift message: the two free-text things staff must not miss. */
  protected readonly notes = computed(() => {
    const b = this.detail();
    const out: { label: string; text: string }[] = [];
    if (b?.customer?.notes) out.push({ label: 'Customer note', text: b.customer.notes });
    if (b?.giftDetails?.personalMessage) out.push({ label: 'Gift message', text: b.giftDetails.personalMessage });
    return out;
  });

  /** One sentence on what this booking needs right now. */
  protected readonly nextStep = computed<NextStep | null>(() => {
    const b = this.detail();
    if (!b) return null;
    const when = this.isToday() ? `Today, ${b.slotStartTime || b.startTime || ''}${b.slotEndTime || b.endTime ? ' – ' + (b.slotEndTime || b.endTime) : ''}.` : '';
    const mk = (tone: Tone, strong: string, rest = ''): NextStep => ({ tone, strong, rest, theme: tone === 'info' ? 'outline' : 'fill', icon: { info: 'clock-circle', warn: 'exclamation-circle', ok: 'check-circle', bad: 'close-circle' }[tone] });

    if (b.paymentStatus !== 'paid') {
      const ago = b.createdAt ? ` (${timeAgo(b.createdAt)})` : '';
      if (b.paymentStatus === 'refunded') return mk('info', 'Refunded.', 'The money was returned, so this is not an active session.');
      const what = b.paymentStatus === 'failed' ? 'Payment attempt failed' : 'Payment not completed';
      const urgent = this.isToday() || this.isPast() ? ' The session date is today or already passed.' : '';
      return mk(this.isToday() ? 'bad' : 'warn', `${what}${ago}.`, `${urgent} Call the customer to confirm.`.trim());
    }
    if (!this.canTrack()) return null;
    if (!this.isTrackable()) {
      return this.isCollected() ? mk('ok', 'Collected.', 'This booking is finished.') : mk('info', when || 'Air-dry clay.', 'Pieces go home with the customer, nothing to track.');
    }
    const t = this.tracking();
    if (!t) {
      if (this.isToday()) return mk('info', when, 'Workshop not completed yet. Add the item codes when it ends.');
      if (this.isPast()) return mk('warn', 'The session has passed.', 'Workshop not completed yet: add the item codes to start tracking.');
      return mk('info', 'Upcoming session.', 'Add the item codes once the workshop is finished.');
    }
    const at = (k: string) => ((t as unknown as Record<string, string | undefined>)[STEP_DATE[k]] ?? '').slice(0, 10);
    const since = (k: string) => { const d = at(k); return d ? ` since ${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''; };
    switch (t.status) {
      case 'delay': return mk('warn', 'Delayed at firing.', `${t.delayNote ? `“${t.delayNote}” ` : ''}It will not turn ready by itself: set it ready yourself.`);
      case 'ready': return mk('ok', `Ready for collection${since('ready')}.`, 'Waiting for the customer.');
      case 'collected': return mk('ok', 'Collected.', 'This journey is finished.');
      case 'discarded': return mk('bad', 'Discarded.', 'The piece was not collected in time.');
      default: return mk('info', t.status === 'created' ? `Journey started${since('created').replace('since', 'on')}.` : `In ${LABEL[t.status ?? 'created'].toLowerCase()}${since(t.status ?? 'created')}.`, this.canOpenPainting() ? 'Next step: open painting.' : 'Next step: mark it ready for collection.');
    }
  });

  /** The single next action, always visible at the bottom. Null = nothing to do here. */
  protected readonly footer = computed<Footer | null>(() => {
    const b = this.detail();
    if (!b || this.loading() || this.error()) return null;
    if (b.paymentStatus !== 'paid') {
      if (b.paymentStatus === 'refunded') return null;
      const acts: FooterAction[] = [];
      if (this.wa()) acts.push({ label: 'WhatsApp', primary: false, href: this.wa(), external: true });
      if (this.tel()) acts.push({ label: 'Call customer', primary: true, href: this.tel() });
      return acts.length ? { why: 'You can also email from the customer box.', actions: acts } : null;
    }
    if (!this.canTrack()) return null;
    if (!this.isTrackable()) return this.isCollected() ? null : { why: 'Air-dry bookings have nothing to track.', actions: [{ label: 'Mark collected', primary: true, run: () => this.markBookingCollected() }] };
    const t = this.tracking();
    if (!t) {
      const n = this.codes().length;
      return { why: n ? `${n} code${n === 1 ? '' : 's'} · the customer is emailed a tracking link` : 'Add at least one item code first', actions: [{ label: 'Complete workshop & send tracking link', primary: true, disabled: !n, run: () => this.startTracking() }] };
    }
    if (this.isJourneyClosed()) return null;
    const why = 'You will be asked to confirm. This emails the customer.';
    if (t.status === 'ready') return { why: 'You will be asked to confirm.', actions: [{ label: 'Mark collected', primary: true, run: () => this.markTrackedCollected() }] };
    if (this.canOpenPainting()) {
      // Ceramic: opening painting is the usual next step, except for a delayed piece, which is normally set ready.
      const paintFirst = t.status !== 'delay';
      const paint: FooterAction = { label: 'Mark ready for painting', primary: paintFirst, run: () => this.markPainting() };
      const ready: FooterAction = { label: 'Mark ready for collection', primary: !paintFirst, run: () => this.markReady() };
      return { why, actions: paintFirst ? [ready, paint] : [paint, ready] };
    }
    const ready: FooterAction = { label: 'Mark ready for collection', primary: true, run: () => this.markReady() };
    return { why, actions: [ready] };
  });

  constructor() {
    toObservable(this.bookingId)
      .pipe(
        tap((id) => {
          this.detail.set(null);
          this.error.set(false);
          this.loading.set(!!id);
          this.delayNote.set('');
          this.codeDraft.set('');
          this.showAddress.set(false);
          this.showDelay.set(false);
        }),
        switchMap((id) => (id ? this.api.booking(id).pipe(catchError(() => of(undefined))) : of(null))),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (res === null) return;
        if (!res?.result) return this.error.set(true);
        this.apply(res.result);
      });
  }

  /** ↑ / ↓ step through the list behind the drawer, unless the user is typing or a confirm dialog is open. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if (!this.bookingId() || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
    if (document.querySelector('.ant-modal-wrap')) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && this.hasPrev()) this.prev.emit();
    if (e.key === 'ArrowDown' && this.hasNext()) this.next.emit();
  }

  private apply(b: BookingDetail): void {
    this.detail.set(b);
    const codes = (b.trackingSummary?.itemCodes ?? []).map((c) => c.trim()).filter(Boolean);
    this.codes.set(codes);
    this.savedCodes.set(codes);
  }

  protected onMoved(): void {
    this.reload();
    this.changed.emit();
  }

  protected reload(): void {
    const id = this.bookingId();
    if (!id) return;
    this.api.booking(id).subscribe({
      next: (r) => (r.result ? (this.error.set(false), this.apply(r.result)) : this.error.set(true)),
      error: () => this.error.set(true),
    });
  }

  protected tone(map: Record<string, import('../../shared/badge').Tone>, key: string) {
    return map[key] ?? 'neutral';
  }
  protected label = (s: string) => LABEL[s] ?? s;
  protected paymentLabel = (s: string) => ({ pending: 'Unpaid', paid: 'Paid', failed: 'Failed', refunded: 'Refunded' } as Record<string, string>)[s] ?? s;
  protected optionTitles = () => (this.detail()?.items ?? []).map((i) => (i.optionTitle ?? '').trim()).filter(Boolean).join(', ') || '—';

  // Item codes: chips in, one clean upper-case code per entry out (same list the textarea used to produce; the server re-checks it).
  private addCodes(raw: string): void {
    const add = raw.split(/[\n,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (!add.length) return;
    this.codes.update((list) => [...list, ...add.filter((c, i) => !list.includes(c) && add.indexOf(c) === i)]);
  }
  protected removeCode(c: string): void { this.codes.update((l) => l.filter((x) => x !== c)); }
  protected commitDraft(): void { if (this.codeDraft().trim()) { this.addCodes(this.codeDraft()); this.codeDraft.set(''); } }
  protected onCodeKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); this.commitDraft(); }
    else if (e.key === 'Backspace' && !this.codeDraft() && this.codes().length) this.codes.update((l) => l.slice(0, -1));
  }
  protected onCodePaste(e: ClipboardEvent): void {
    const text = e.clipboardData?.getData('text') ?? '';
    if (/[\n,;]/.test(text)) { e.preventDefault(); this.addCodes(text); }
  }

  private who(): string {
    return this.detail()?.customer?.email || 'the customer';
  }

  /** Runs an action behind a confirm dialog, then reloads the booking. Errors are shown, never swallowed. */
  private confirm(title: string, content: string, okText: string, call: () => Observable<unknown>, done: string, danger = false): void {
    this.modal.confirm({
      nzTitle: title,
      nzContent: content,
      nzOkText: okText,
      nzOkDanger: danger,
      nzOnOk: () => this.exec(call(), done),
    });
  }

  private exec(call: Observable<unknown>, done: string): Promise<void> {
    this.saving.set(true);
    return firstValueFrom(call)
      .then(() => {
        this.notify.success('Success', done);
        this.delayNote.set('');
        this.showDelay.set(false);
        this.reload();
        this.changed.emit();
      })
      .catch((err) => void this.notify.error('Error', err?.error?.message || 'Something went wrong'))
      .finally(() => this.saving.set(false));
  }

  protected startTracking(): void {
    this.commitDraft();
    const codes = this.codes();
    if (!codes.length) return void this.notify.error('Item codes required', 'Add at least one item code before completing the workshop');
    this.confirm(
      'Complete this workshop and start tracking?',
      `${codes.length} item code${codes.length === 1 ? '' : 's'} will be saved and the tracking link emailed to ${this.who()}.`,
      'Complete and send link',
      () => this.api.trackingStart(this.bookingId()!, codes),
      'Tracking started and the link has been emailed to the customer',
    );
  }

  protected saveItemCodes(): void {
    this.commitDraft();
    const codes = this.codes();
    if (!codes.length) return void this.notify.error('Item codes required', 'At least one item code is required');
    void this.exec(this.api.trackingItemCodes(this.bookingId()!, codes), 'Item codes updated');
  }

  protected markPainting(): void {
    this.confirm(
      'Open painting for this piece?',
      `A "ready to paint" email goes to ${this.who()} inviting them to book their painting session, and the journey moves to Painting.`,
      'Open painting and email',
      () => this.api.trackingStatus(this.bookingId()!, 'painting'),
      'Piece marked ready for painting. The invitation has been sent',
    );
  }

  protected markDelayed(): void {
    this.confirm(
      'Mark this piece as delayed?',
      `A "taking a little longer" email goes to ${this.who()} with the revised ready date, and the same note shows on their tracking page. The piece stops advancing on its own from here: mark it ready once the repair is done and the rest of the journey carries on as normal.`,
      'Mark delayed and email',
      () => this.api.trackingStatus(this.bookingId()!, 'delay', this.delayNote()),
      'Piece marked as delayed',
    );
  }

  protected markReady(): void {
    this.confirm(
      'Mark this piece ready for collection?',
      `A "ready to collect" email goes to ${this.who()} with the item codes.`,
      'Mark ready and email',
      () => this.api.trackingStatus(this.bookingId()!, 'ready'),
      'Piece marked ready. The collection email has been sent',
    );
  }

  protected markTrackedCollected(): void {
    this.confirm(
      'Mark this piece as collected?',
      'This closes the booking. The customer has picked their piece up.',
      'Mark collected',
      () => this.api.trackingStatus(this.bookingId()!, 'collected'),
      'Piece marked as collected',
    );
  }

  protected markDiscarded(): void {
    this.confirm(
      'Discard this piece?',
      'Use this only for a piece that was never collected. It happens on its own one month after the estimated collection date.',
      'Discard',
      () => this.api.trackingStatus(this.bookingId()!, 'discarded'),
      'Piece marked as discarded',
      true,
    );
  }

  /** Air-Dry bookings: nothing stays in the studio, so this is the whole flow. */
  protected markBookingCollected(): void {
    this.confirm(
      'Mark this booking as collected?',
      'Air-Dry pieces go home with the customer on the day, so there is nothing to track.',
      'Mark collected',
      () => this.api.markCollected(this.bookingId()!),
      'Booking marked as collected',
    );
  }

  protected copy(text: string | undefined, what: string): void {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(
      () => this.notify.success('Copied', `${what} copied to clipboard`),
      () => this.notify.error('Error', `Could not copy the ${what.toLowerCase()}`),
    );
  }

  protected copyLink(url: string): void {
    this.copy(url, 'Tracking link');
  }
}
