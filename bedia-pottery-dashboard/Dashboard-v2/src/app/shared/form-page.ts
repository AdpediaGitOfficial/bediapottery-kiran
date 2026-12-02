import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { PageHeader } from './page-header';

/** Common frame for the simple create/edit screens: back link, title, loading/failed states, a card for the fields, a sticky save bar. */
@Component({
  selector: 'app-form-page',
  imports: [RouterLink, NzIconModule, NzSkeletonModule, PageHeader],
  template: `
    <a class="back" [routerLink]="backLink()"><span nz-icon nzType="arrow-left" nzTheme="outline"></span>{{ backLabel() }}</a>
    <app-page-header [title]="heading()" [subtitle]="subtitle()" />

    @if (loading()) {
      <div class="card"><nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 6 }" /></div>
    } @else if (failed()) {
      <div class="card fail" role="alert"><strong>This record could not be loaded.</strong><span>Editing is disabled so a blank form can't overwrite it. <a [routerLink]="backLink()">{{ backLabel() }}</a></span></div>
    } @else {
      <form (submit)="$event.preventDefault(); save.emit()" novalidate>
        <div class="card"><ng-content /></div>
        <footer class="bar">
          <a class="btn" [routerLink]="backLink()">Cancel</a>
          <span class="sp"></span>
          <button type="submit" class="btn primary" [disabled]="saving() || busy()">{{ saving() ? 'Saving…' : saveLabel() }}</button>
        </footer>
      </form>
    }
  `,
  styles: `
    .back { display: inline-flex; gap: 6px; align-items: center; margin-bottom: 8px; color: var(--bp-ink-2); text-decoration: none; font-size: 13px; } .back:hover { color: var(--bp-brand); }
    .card { background: var(--bp-surface); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: var(--bp-shadow); padding: 22px; margin-bottom: 14px; max-width: 880px; }
    .card.fail { display: flex; flex-direction: column; gap: 4px; border-color: var(--bp-bad); color: #8c2a24; }
    .bar { position: sticky; bottom: 0; display: flex; gap: 10px; align-items: center; max-width: 880px; padding: 12px 16px; background: rgba(255, 255, 255, .94); backdrop-filter: blur(8px); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: 0 -4px 18px rgba(10, 24, 20, .06); } .sp { flex: 1; }
    .btn { display: inline-flex; align-items: center; height: 38px; padding: 0 18px; border: 1px solid var(--bp-line-strong); border-radius: 9px; background: #fff; color: var(--bp-ink); text-decoration: none; cursor: pointer; font: inherit; font-weight: 500; } .btn:hover:not(:disabled) { border-color: var(--bp-brand); color: var(--bp-brand); }
    .btn.primary { background: var(--bp-brand); border-color: var(--bp-brand); color: #fff; } .btn.primary:hover:not(:disabled) { background: var(--bp-brand-strong); color: #fff; } .btn:disabled { opacity: .55; cursor: not-allowed; }
  `,
})
export class FormPage {
  readonly heading = input.required<string>();
  readonly subtitle = input('');
  readonly backLink = input.required<string>();
  readonly backLabel = input.required<string>();
  readonly saveLabel = input('Save');
  readonly loading = input(false);
  readonly failed = input(false);
  readonly saving = input(false);
  /** True while an upload is running, so Save can't race it. */
  readonly busy = input(false);
  readonly save = output<void>();
}
