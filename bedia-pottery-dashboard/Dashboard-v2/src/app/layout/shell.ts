import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Api } from '../core/api/api';
import { DataCache } from '../core/data/data-cache';
import { liveQuery, valueOf } from '../core/data/live-query';
import { CommandPalette, PaletteService } from './command-palette';
import { NzDropDownModule } from 'ng-zorro-antd/dropdown';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzLayoutModule } from 'ng-zorro-antd/layout';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { SessionService } from '../core/session.service';
import { NAV_GROUPS } from './nav.config';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NzLayoutModule, NzIconModule, NzDropDownModule, NzToolTipModule, CommandPalette],
  template: `
    <nz-layout class="shell">
      <nz-sider
        class="sider"
        nzTheme="light"
        [nzWidth]="256"
        [nzCollapsedWidth]="collapsedWidth()"
        [nzCollapsed]="collapsed()"
        nzBreakpoint="lg"
        (nzCollapsedChange)="collapsed.set($event)"
        [nzTrigger]="null"
      >
        <div class="brand" [class.collapsed]="collapsed()">
          @if (collapsed()) {
            <img class="logo-mark" src="brand/logo-mark.svg" alt="Bedia Pottery" />
          } @else {
            <img class="logo-full" src="brand/logo.svg" alt="Bedia Pottery" />
          }
        </div>

        <nav class="nav" aria-label="Main">
          @for (group of groups; track group.title) {
            @if (!collapsed()) {
              <div class="nav-title">{{ group.title }}</div>
            } @else {
              <div class="nav-rule"></div>
            }
            @for (item of group.items; track item.path) {
              <a
                class="nav-item"
                [routerLink]="'/' + item.path"
                routerLinkActive="active"
                [attr.aria-label]="item.label"
                nz-tooltip
                [nzTooltipTitle]="collapsed() ? item.label : ''"
                nzTooltipPlacement="right"
              >
                <span nz-icon [nzType]="item.icon" nzTheme="outline"></span>
                @if (!collapsed()) {
                  <span class="nav-label">{{ item.label }}</span>
                  @if (item.badge && followUp() > 0) { <span class="nbadge" [attr.aria-label]="followUp() + ' need follow-up'">{{ followUp() }}</span> }
                } @else if (item.badge && followUp() > 0) {
                  <span class="ndot" aria-hidden="true"></span>
                }
              </a>
            }
          }
        </nav>
      </nz-sider>

      <nz-layout>
        <header class="topbar">
          <button class="icon-btn" type="button" (click)="collapsed.set(!collapsed())" [attr.aria-label]="collapsed() ? 'Expand menu' : 'Collapse menu'">
            <span nz-icon [nzType]="collapsed() ? 'menu-unfold' : 'menu-fold'" nzTheme="outline"></span>
          </button>

          <button class="search" type="button" (click)="palette.show()" aria-label="Search bookings or jump to a screen">
            <span nz-icon nzType="search" nzTheme="outline"></span>
            <span class="st">Search bookings, jump to a screen…</span>
            <kbd>{{ shortcut }}</kbd>
          </button>

          <div class="spacer"></div>

          <span class="live" [class.busy]="cache.pending() > 0" aria-live="polite"><i class="dot"></i>{{ updatedLabel() }}</span>
          <button class="icon-btn" type="button" (click)="cache.invalidate()" aria-label="Refresh data" title="Refresh data">
            <span nz-icon nzType="reload" nzTheme="outline"></span>
          </button>

          <button class="user" type="button" nz-dropdown [nzDropdownMenu]="menu" nzTrigger="click" nzPlacement="bottomRight">
            <span class="avatar" aria-hidden="true">{{ initials() }}</span>
            <span class="who"><strong>{{ session.displayName() }}</strong><small>Administrator</small></span>
          </button>
          <nz-dropdown-menu #menu="nzDropdownMenu">
            <div class="menu">
              <div class="menu-head">
                <strong>{{ session.displayName() }}</strong>
                @if (session.email()) { <small>{{ session.email() }}</small> }
              </div>
              <a class="menu-item" routerLink="/change-password"><span nz-icon nzType="lock" nzTheme="outline"></span> Change password</a>
              <button class="menu-item danger" type="button" (click)="signOut()"><span nz-icon nzType="logout" nzTheme="outline"></span> Sign out</button>
            </div>
          </nz-dropdown-menu>
        </header>

        <nz-content class="content"><router-outlet /></nz-content>
      </nz-layout>
    </nz-layout>
    <app-command-palette />
  `,
  styles: `
    .shell { min-height: 100vh; background: var(--bp-bg); }
    .sider { background: var(--bp-surface); border-right: 1px solid var(--bp-line); position: sticky; top: 0; height: 100vh; overflow-y: auto; }
    .brand { display: flex; align-items: center; height: 68px; padding: 0 22px; border-bottom: 1px solid var(--bp-line); }
    .brand.collapsed { justify-content: center; padding: 0; }
    .logo-full { display: block; width: 100%; max-width: 212px; height: auto; }
    .logo-mark { display: block; width: 30px; height: 30px; }
    .nav { padding: 8px 12px 24px; display: flex; flex-direction: column; gap: 2px; }
    .nav-title { margin: 18px 10px 6px; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--bp-muted); }
    .nav-rule { height: 1px; background: var(--bp-line); margin: 12px 8px; }
    .nav-item { display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 12px; border-radius: 9px; color: var(--bp-ink-2); text-decoration: none; transition: background .15s, color .15s; }
    .nav-item .anticon { font-size: 17px; }
    .nav-item:hover { background: var(--bp-bg); color: var(--bp-ink); }
    .nav-item.active { background: var(--bp-brand-soft); color: var(--bp-brand); font-weight: 600; box-shadow: inset 3px 0 0 var(--bp-brand); }
    .nav-label { flex: 1; white-space: nowrap; }
    .nav-item { position: relative; }
    .nbadge { min-width: 22px; height: 20px; padding: 0 6px; border-radius: 6px; background: var(--bp-warn-soft); border: 1px solid #f0d9ac; color: var(--bp-warn); font-size: 11.5px; font-weight: 650; display: grid; place-items: center; font-variant-numeric: tabular-nums; }
    .ndot { position: absolute; top: 8px; right: 10px; width: 8px; height: 8px; border-radius: 50%; background: var(--bp-warn); }
    .topbar { display: flex; align-items: center; gap: 12px; height: 68px; padding: 0 24px; background: rgba(244,246,245,.88); backdrop-filter: blur(8px); position: sticky; top: 0; z-index: 5; border-bottom: 1px solid var(--bp-line); }
    .spacer { flex: 1; }
    .search { display: flex; align-items: center; gap: 10px; width: 340px; max-width: 38vw; height: 38px; padding: 0 12px; background: var(--bp-surface); border: 1px solid var(--bp-line-strong); border-radius: 10px; color: var(--bp-muted); cursor: pointer; font: inherit; }
    .search:hover { border-color: var(--bp-brand); } .st { flex: 1; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    kbd { font: 11px ui-monospace, Menlo, monospace; padding: 2px 6px; border: 1px solid var(--bp-line-strong); border-radius: 5px; background: var(--bp-bg); color: var(--bp-ink-2); }
    .live { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--bp-ink-2); white-space: nowrap; }
    .live .dot { width: 8px; height: 8px; border-radius: 50%; background: #2aa56f; box-shadow: 0 0 0 3px rgba(42, 165, 111, .18); }
    .live.busy .dot { background: #c9892b; box-shadow: 0 0 0 3px rgba(201, 137, 43, .22); }
    @media (max-width: 760px) { .search .st, .live { display: none; } .search { width: auto; } }
    .icon-btn { display: grid; place-items: center; width: 38px; height: 38px; border: 1px solid var(--bp-line-strong); border-radius: 10px; background: var(--bp-surface); color: var(--bp-ink-2); cursor: pointer; font-size: 16px; }
    .icon-btn:hover { color: var(--bp-brand); border-color: var(--bp-brand); }
    .user { display: flex; align-items: center; gap: 10px; padding: 4px 10px 4px 4px; border: 1px solid var(--bp-line-strong); border-radius: 99px; background: var(--bp-surface); cursor: pointer; font: inherit; color: inherit; }
    .avatar { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: var(--bp-brand); color: #fff; font-size: 12px; font-weight: 600; }
    .who { display: flex; flex-direction: column; text-align: left; line-height: 1.15; }
    .who small, .menu-head small { color: var(--bp-muted); font-size: 11.5px; }
    .menu { width: 232px; background: var(--bp-surface); border-radius: 12px; box-shadow: 0 8px 28px rgba(10,24,20,.16); padding: 6px; }
    .menu-head { display: flex; flex-direction: column; padding: 10px 12px; border-bottom: 1px solid var(--bp-line); margin-bottom: 4px; word-break: break-all; }
    .menu-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 12px; border: 0; border-radius: 8px; background: none; font: inherit; color: var(--bp-ink); text-decoration: none; cursor: pointer; text-align: left; }
    .menu-item:hover { background: var(--bp-bg); }
    .menu-item.danger { color: var(--bp-bad); }
    .content { padding: 28px 24px 48px; max-width: 1480px; width: 100%; margin: 0 auto; }
    @media (max-width: 991px) { .content { padding: 20px 14px 40px; } .who { display: none; } }
  `,
})
export class Shell {
  protected readonly session = inject(SessionService);
  protected readonly cache = inject(DataCache);
  private readonly api = inject(Api);

  // Unpaid + failed bookings = what needs follow-up (refunded needs none). Same cache keys as the Command center, so no duplicate requests.
  private readonly unpaid = liveQuery('count:unpaid', () => this.api.bookingCount({ paymentStatus: 'pending' }));
  private readonly failed = liveQuery('count:failed', () => this.api.bookingCount({ paymentStatus: 'failed' }));
  protected readonly followUp = computed(() => (valueOf(this.unpaid()) ?? 0) + (valueOf(this.failed()) ?? 0));
  protected readonly palette = inject(PaletteService);
  private readonly router = inject(Router);
  protected readonly shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  private readonly now = signal(Date.now());
  protected readonly updatedLabel = computed(() => {
    const at = this.cache.lastUpdated();
    if (at === null) return 'Loading…';
    const s = Math.max(0, Math.round((this.now() - at) / 1000));
    return s < 20 ? 'Updated just now' : s < 90 ? `Updated ${s} s ago` : `Updated ${Math.round(s / 60)} min ago`;
  });

  constructor() {
    // Auto-refresh: every 60 s while the tab is visible, and when the tab comes back after a while.
    const poll = setInterval(() => document.visibilityState === 'visible' && this.cache.invalidate(), 60_000);
    const clock = setInterval(() => this.now.set(Date.now()), 15_000);
    const onVisible = () => {
      const at = this.cache.lastUpdated();
      if (document.visibilityState === 'visible' && at !== null && Date.now() - at > 60_000) this.cache.invalidate();
    };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(poll);
      clearInterval(clock);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(e: KeyboardEvent): void {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.palette.toggle();
    }
  }
  protected readonly groups = NAV_GROUPS;
  protected readonly collapsed = signal(false);
  protected readonly collapsedWidth = computed(() => 72);

  protected readonly initials = computed(() =>
    this.session
      .displayName()
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('') || 'A',
  );

  protected signOut(): void {
    this.session.clear();
    void this.router.navigate(['/login']);
  }
}
