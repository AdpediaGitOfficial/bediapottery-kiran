import { Component, ElementRef, Injectable, computed, effect, inject, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { Api } from '../core/api/api';
import { Booking } from '../core/api/models';
import { DataCache } from '../core/data/data-cache';
import { todayYmd } from '../core/dates';
import { NAV_GROUPS } from './nav.config';

@Injectable({ providedIn: 'root' })
export class PaletteService {
  readonly open = signal(false);
  show(): void { this.open.set(true); }
  hide(): void { this.open.set(false); }
  toggle(): void { this.open.update((o) => !o); }
}

interface Item {
  group: string;
  label: string;
  hint: string;
  run: () => void;
}

const customer = (b: Booking) => `${b.customer?.firstName ?? ''} ${b.customer?.lastName ?? ''}`.trim();

/** ⌘K / Ctrl+K: jump to a screen, a ready-made view, or straight to a booking by number or customer name. */
@Component({
  selector: 'app-command-palette',
  imports: [FormsModule],
  template: `
    @if (svc.open()) {
      <div class="ov" (click)="svc.hide()">
        <div class="pal" role="dialog" aria-modal="true" aria-label="Search and commands" (click)="$event.stopPropagation()">
          <input #q type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" autocomplete="off"
            placeholder="Search bookings by number or name, or jump to a screen"
            [ngModel]="query()" (ngModelChange)="query.set($event); active.set(0)" (keydown)="onKey($event)" />
          <div id="pal-list" role="listbox">
            @for (s of sections(); track s.title) {
              <div class="gt">{{ s.title }}</div>
              @for (e of s.items; track e.index) {
                <button type="button" role="option" class="it" [class.on]="e.index === active()" [attr.aria-selected]="e.index === active()"
                  (mouseenter)="active.set(e.index)" (click)="choose(e.item)">
                  <span>{{ e.item.label }}</span><small>{{ e.item.hint }}</small>
                </button>
              }
            }
            @if (!flat().length) { <div class="none">{{ searching() ? 'Searching…' : 'No match. Try a booking number or a name.' }}</div> }
          </div>
          <footer><span>↑↓ move</span><span>↵ open</span><span>esc close</span></footer>
        </div>
      </div>
    }
  `,
  styles: `
    .ov { position: fixed; inset: 0; z-index: 1000; background: rgba(10, 20, 17, .45); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; }
    .pal { width: 620px; max-width: 92vw; background: var(--bp-surface); border-radius: 14px; box-shadow: 0 24px 60px rgba(0, 0, 0, .3); overflow: hidden; }
    input { width: 100%; height: 56px; border: 0; border-bottom: 1px solid var(--bp-line); padding: 0 20px; font: inherit; font-size: 16px; outline: 0; background: transparent; color: var(--bp-ink); }
    [role=listbox] { max-height: 52vh; overflow-y: auto; padding-bottom: 6px; }
    .gt { margin: 10px 20px 4px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--bp-muted); font-weight: 600; }
    .it { display: flex; width: 100%; align-items: center; gap: 12px; padding: 9px 20px; border: 0; background: none; font: inherit; color: var(--bp-ink); text-align: left; cursor: pointer; }
    .it.on { background: var(--bp-brand-soft); } .it small { margin-left: auto; color: var(--bp-muted); font-size: 12px; }
    .none { padding: 24px 20px; color: var(--bp-muted); }
    footer { display: flex; gap: 16px; padding: 10px 20px; border-top: 1px solid var(--bp-line); font-size: 12px; color: var(--bp-muted); }
  `,
})
export class CommandPalette {
  protected readonly svc = inject(PaletteService);
  private readonly router = inject(Router);
  private readonly api = inject(Api);
  private readonly cache = inject(DataCache);

  protected readonly query = signal('');
  protected readonly active = signal(0);
  private readonly input = viewChild<ElementRef<HTMLInputElement>>('q');

  protected readonly found = toSignal(
    toObservable(this.query).pipe(
      map((q) => q.trim()),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) =>
        q.length < 2
          ? of<Booking[]>([])
          : this.cache.get(`palette:${q.toLowerCase()}`, () => this.api.bookings(1, 6, { search: q }).pipe(map((r) => r.result.data)), 30_000).pipe(
              catchError(() => of<Booking[]>([])),
            ),
      ),
    ),
    { initialValue: [] as Booking[] },
  );

  protected readonly searching = computed(() => this.query().trim().length >= 2 && !this.found().length);

  private go(path: string, queryParams: Record<string, string> = {}): () => void {
    return () => void this.router.navigate([path], { queryParams });
  }

  private readonly all: Item[] = [
    ...NAV_GROUPS.flatMap((g) => g.items).map((i): Item => ({ group: 'Go to', label: i.label, hint: '', run: this.go('/' + i.path) })),
    { group: 'Views', label: 'Unpaid bookings', hint: 'Unpaid & failed', run: this.go('/unpaid', { paymentStatus: 'pending' }) },
    { group: 'Views', label: 'Failed payments', hint: 'Unpaid & failed', run: this.go('/unpaid', { paymentStatus: 'failed' }) },
    { group: 'Views', label: 'Pieces ready to collect', hint: 'Bookings', run: this.go('/bookings', { trackingStatus: 'ready' }) },
    { group: 'Views', label: 'Delayed pieces', hint: 'Bookings', run: this.go('/bookings', { trackingStatus: 'delay' }) },
    { group: 'Views', label: "Today's sessions", hint: 'Bookings', run: this.go('/bookings', { startDate: todayYmd(), endDate: todayYmd() }) },
  ];

  protected readonly flat = computed<Item[]>(() => {
    const q = this.query().trim().toLowerCase();
    const hits = this.found().map((b): Item => ({
      // Paid bookings live in Bookings; everything else (unpaid, failed, refunded) in Unpaid & failed. The label says which.
      group: b.paymentStatus === 'paid' ? 'Bookings' : 'Unpaid & failed',
      label: `${b.bookingNumber} · ${customer(b) || 'Customer'}`,
      hint: b.paymentStatus === 'paid' ? (b.bookingDate ?? '').slice(0, 10) || b.bookingStatus : ({ pending: 'Unpaid', failed: 'Failed', refunded: 'Refunded' } as Record<string, string>)[b.paymentStatus] ?? b.paymentStatus,
      run: this.go(b.paymentStatus === 'paid' ? '/bookings' : '/unpaid', { search: b.bookingNumber, open: b._id }),
    }));
    const local = q ? this.all.filter((i) => i.label.toLowerCase().includes(q)) : this.all;
    return [...hits, ...local];
  });

  protected readonly sections = computed(() => {
    const out: { title: string; items: { item: Item; index: number }[] }[] = [];
    this.flat().forEach((item, index) => {
      let s = out.find((x) => x.title === item.group);
      if (!s) out.push((s = { title: item.group, items: [] }));
      s.items.push({ item, index });
    });
    return out;
  });

  constructor() {
    effect(() => {
      if (this.svc.open()) {
        this.query.set('');
        this.active.set(0);
        setTimeout(() => this.input()?.nativeElement.focus());
      }
    });
  }

  protected choose(item: Item): void {
    this.svc.hide();
    item.run();
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.flat().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); this.active.update((i) => (n ? (i + 1) % n : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.active.update((i) => (n ? (i - 1 + n) % n : 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = this.flat()[this.active()]; if (it) this.choose(it); }
    else if (e.key === 'Escape') { this.svc.hide(); }
  }
}
