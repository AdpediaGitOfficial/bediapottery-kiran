import { Component, computed, inject, input, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { catchError, of, switchMap, tap } from 'rxjs';
import { Api } from '../../core/api/api';
import { Workshop } from '../../core/api/models';
import { Badge } from '../../shared/badge';
import { isVideoUrl } from '../../shared/file-rules';
import { PageHeader } from '../../shared/page-header';
import { toSignal } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-workshop-detail',
  imports: [RouterLink, NzButtonModule, NzIconModule, NzSkeletonModule, PageHeader, Badge],
  template: `
    <a class="back" routerLink="/workshops"><span nz-icon nzType="arrow-left" nzTheme="outline"></span>All workshops</a>
    @if (state() === 'loading') {
      <div class="card"><nz-skeleton [nzActive]="true" [nzParagraph]="{ rows: 8 }" /></div>
    } @else if (state() === 'error' || !w()) {
      <div class="card" role="alert">This workshop could not be loaded. <a routerLink="/workshops">Back to the list</a></div>
    } @else {
      @let x = w()!;
      <app-page-header [title]="x.title" [subtitle]="categoryName()">
        <app-badge [tone]="x.isActive ? 'ok' : 'neutral'">{{ x.isActive ? 'Active' : 'Inactive' }}</app-badge>
        <a nz-button nzType="primary" [routerLink]="['/workshops', x._id, 'edit']"><span nz-icon nzType="edit" nzTheme="outline"></span>Edit</a>
      </app-page-header>

      @if (x.bannerImage) { <div class="card media">@if (video(x.bannerImage)) { <video [src]="x.bannerImage" controls preload="metadata"></video> } @else { <img [src]="x.bannerImage" alt="Banner" /> }</div> }

      <section class="card">
        <h3>About</h3>
        @if (x.shortDescription) { <p class="lead">{{ x.shortDescription }}</p> }
        <p class="pre">{{ x.description }}</p>
        @if (x.overview) { <h4>Overview</h4><p class="pre">{{ x.overview }}</p> }
        <dl><dt>On homepage</dt><dd>{{ x.showOnHomepage ? 'Yes' : 'No' }}</dd></dl>
      </section>

      <section class="card">
        <h3>Clay options</h3>
        @if (!x.options?.length) { <p class="mut">No options yet.</p> }
        @for (o of x.options ?? []; track $index) {
          <div class="opt">
            @if (o.image) { <img [src]="o.image" alt="" /> }
            <div>
              <div class="ot"><b>{{ o.title }}</b><span class="price tabular">{{ o.currency }} {{ o.price }}</span></div>
              @if (o.priceDescription) { <div class="mut">{{ o.priceDescription }}</div> }
              @if (o.description) { <p>{{ o.description }}</p> }
              @if (o.inclusions?.length) { <ul>@for (i of o.inclusions!; track $index) { <li>{{ i }}</li> }</ul> }
            </div>
          </div>
        }
        @if (x.includes?.length) { <h4>The workshop includes</h4><ul>@for (i of x.includes!; track $index) { <li>{{ i.title }}</li> }</ul> }
      </section>

      <section class="card">
        <h3>Schedule</h3>
        @if (!x.defaultSlots?.length) { <p class="mut">No time slots yet.</p> }
        <div class="slots">@for (s of x.defaultSlots ?? []; track $index) { <div class="slot"><b>{{ s.label }}</b><span class="tabular">{{ s.startTime }} – {{ s.endTime }}</span><small>{{ s.capacity ?? '—' }} seats</small></div> }</div>
        <dl>
          <dt>Closed every week on</dt><dd>{{ x.nonAvailabilityDays?.length ? x.nonAvailabilityDays!.join(', ') : 'Open every day' }}</dd>
          <dt>Closed on dates</dt><dd>{{ x.nonAvailabilityDates?.length ? dates() : 'None' }}</dd>
        </dl>
        @if (x.moreDetails?.length) { <h4>More details</h4>@for (m of x.moreDetails!; track $index) { <p><b>{{ m.title }}.</b> {{ m.description }}</p> } }
      </section>

      @if (x.journeyImage?.length || x.images?.length) {
        <section class="card">
          @if (x.journeyImage?.length) { <h3>Journey images</h3><div class="tiles">@for (u of x.journeyImage!; track $index) { <img [src]="u" alt="Journey image {{ $index + 1 }}" /> }</div> }
          @if (x.images?.length) { <h3>Gallery</h3><div class="tiles">@for (g of x.images!; track $index) { <figure><img [src]="g.image" [alt]="g.title || 'Gallery image ' + ($index + 1)" />@if (g.title) { <figcaption>{{ g.title }}</figcaption> }</figure> }</div> }
        </section>
      }
    }
  `,
  styles: `
    .back { display: inline-flex; gap: 6px; align-items: center; margin-bottom: 8px; color: var(--bp-ink-2); text-decoration: none; font-size: 13px; } .back:hover { color: var(--bp-brand); }
    .card { background: var(--bp-surface); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: var(--bp-shadow); padding: 20px 22px; margin-bottom: 14px; }
    .media img, .media video { display: block; width: 100%; max-height: 340px; object-fit: cover; border-radius: 10px; }
    h3 { margin: 0 0 10px; font-size: 15px; font-weight: 600; } h4 { margin: 16px 0 6px; font-size: 13px; color: var(--bp-muted); text-transform: uppercase; letter-spacing: .04em; }
    .lead { font-weight: 550; } .pre { white-space: pre-wrap; margin: 0 0 8px; } .mut { color: var(--bp-muted); }
    .opt { display: flex; gap: 14px; padding: 12px 0; border-top: 1px solid var(--bp-line); } .opt:first-of-type { border-top: 0; } .opt img { width: 96px; height: 72px; object-fit: cover; border-radius: 8px; }
    .ot { display: flex; gap: 12px; align-items: baseline; } .price { color: var(--bp-brand); font-weight: 600; } .tabular { font-variant-numeric: tabular-nums; }
    ul { margin: 4px 0 0; padding-left: 18px; }
    .slots { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; } .slot { display: flex; flex-direction: column; padding: 10px 14px; background: var(--bp-bg); border-radius: 10px; min-width: 150px; } .slot small { color: var(--bp-muted); }
    dl { display: grid; grid-template-columns: 180px 1fr; gap: 6px 14px; margin: 8px 0 0; font-size: 13.5px; } dt { color: var(--bp-muted); } dd { margin: 0; }
    .tiles { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; } .tiles img { width: 170px; height: 112px; object-fit: cover; border-radius: 10px; border: 1px solid var(--bp-line); } figure { margin: 0; } figcaption { font-size: 12px; color: var(--bp-muted); }
  `,
})
export class WorkshopDetail {
  private readonly api = inject(Api);
  readonly id = input.required<string>();
  protected readonly video = isVideoUrl;

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly w = toSignal(
    toObservable(this.id).pipe(
      tap(() => this.state.set('loading')),
      switchMap((id) => this.api.workshop(id).pipe(catchError(() => of(null)))),
      tap((r) => this.state.set(r?.result ? 'ready' : 'error')),
      switchMap((r) => of<Workshop | null>(r?.result ?? null)),
    ),
    { initialValue: null as Workshop | null },
  );

  protected readonly categoryName = computed(() => {
    const c = this.w()?.categoryId;
    return c && typeof c === 'object' ? c.title : '';
  });
  protected readonly dates = computed(() => (this.w()?.nonAvailabilityDates ?? []).map((d) => d.slice(0, 10)).join(', '));
}
