import { Component, input } from '@angular/core';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'brand' | 'neutral';

/** Status colours: one explicit tone per known status so nothing silently falls into a catch-all. */
export const BOOKING_TONE: Record<string, Tone> = { confirmed: 'ok', completed: 'info', collected: 'ok', cancelled: 'bad', pending: 'warn' };
export const PAYMENT_TONE: Record<string, Tone> = { paid: 'ok', failed: 'bad', refunded: 'brand', pending: 'warn' };
export const TYPE_TONE: Record<string, Tone> = { gift: 'brand', pottery: 'info', events: 'info', normal: 'neutral' };
export const GIFT_TONE: Record<string, Tone> = { redeemed: 'ok', completed: 'info', pending: 'warn' };

@Component({
  selector: 'app-badge',
  template: `<span class="b" [class]="'b ' + tone()"><span class="dot"></span><ng-content /></span>`,
  styles: `
    .b { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px 2px 8px; border-radius: 99px; font-size: 12px; font-weight: 550; line-height: 20px; white-space: nowrap; }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .ok { color: var(--bp-ok); background: var(--bp-ok-soft); }
    .warn { color: var(--bp-warn); background: var(--bp-warn-soft); }
    .bad { color: var(--bp-bad); background: var(--bp-bad-soft); }
    .info { color: var(--bp-info); background: var(--bp-info-soft); }
    .brand { color: var(--bp-brand-strong); background: var(--bp-brand-soft); }
    .neutral { color: var(--bp-ink-2); background: #eceff0; }
  `,
})
export class Badge {
  readonly tone = input<Tone>('neutral');
}
