import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableModule, NzTableQueryParams } from 'ng-zorro-antd/table';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { Subject, catchError, combineLatest, debounceTime, firstValueFrom, map, of, switchMap, tap } from 'rxjs';
import { Api } from '../../core/api/api';
import { Workshop } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { Badge } from '../../shared/badge';
import { isVideoUrl } from '../../shared/file-rules';
import { PageHeader } from '../../shared/page-header';

const categoryTitle = (w: Workshop) => (w.categoryId && typeof w.categoryId === 'object' ? w.categoryId.title : '');

@Component({
  selector: 'app-workshops-list',
  imports: [FormsModule, RouterLink, NzTableModule, NzInputModule, NzButtonModule, NzIconModule, NzEmptyModule, NzToolTipModule, NzModalModule, NzNotificationModule, PageHeader, Badge],
  template: `
    <app-page-header title="Workshops" [subtitle]="subtitle()">
      <a nz-button nzType="primary" routerLink="/workshops/new"><span nz-icon nzType="plus" nzTheme="outline"></span>Add workshop</a>
    </app-page-header>

    <div class="filters">
      <nz-input-group class="search" [nzPrefix]="searchIcon">
        <input nz-input type="search" placeholder="Search by workshop title" [ngModel]="searchText()" (ngModelChange)="onSearch($event)" aria-label="Search workshops" />
      </nz-input-group>
      <ng-template #searchIcon><span nz-icon nzType="search" nzTheme="outline"></span></ng-template>
    </div>

    <section class="card">
      <nz-table [nzData]="rows()" [nzLoading]="loading()" [nzFrontPagination]="false" [nzTotal]="total()" [nzPageIndex]="page()" [nzPageSize]="pageSize" [nzShowSizeChanger]="false" [nzNoResult]="empty" (nzQueryParams)="onQuery($event)">
        <thead>
          <tr><th>Workshop</th><th nzWidth="170px">Category</th><th nzWidth="130px">From</th><th nzWidth="130px">Status</th><th nzWidth="140px"><span class="sr">Actions</span></th></tr>
        </thead>
        <tbody>
          @for (w of rows(); track w._id) {
            <tr class="row" (click)="open(w._id)">
              <td>
                <div class="who">
                  @if (w.bannerImage && !video(w.bannerImage)) { <img class="thumb" [src]="w.bannerImage" alt="" loading="lazy" /> } @else { <span class="thumb ph" aria-hidden="true"><span nz-icon nzType="picture" nzTheme="outline"></span></span> }
                  <div>
                    <div class="t">{{ w.title }}</div>
                    <div class="s">{{ slots(w) }} · {{ opts(w) }}@if (w.showOnHomepage) { · On homepage }</div>
                  </div>
                </div>
              </td>
              <td>{{ cat(w) || '—' }}</td>
              <td class="tabular">{{ from(w) }}</td>
              <td><app-badge [tone]="w.isActive ? 'ok' : 'neutral'">{{ w.isActive ? 'Active' : 'Inactive' }}</app-badge></td>
              <td>
                <div class="qa" (click)="$event.stopPropagation()">
                  <a class="qb" [routerLink]="['/workshops', w._id]" aria-label="View workshop" nz-tooltip nzTooltipTitle="View"><span nz-icon nzType="eye" nzTheme="outline"></span></a>
                  <a class="qb" [routerLink]="['/workshops', w._id, 'edit']" aria-label="Edit workshop" nz-tooltip nzTooltipTitle="Edit"><span nz-icon nzType="edit" nzTheme="outline"></span></a>
                  <button class="qb danger" type="button" (click)="remove(w)" aria-label="Delete workshop" nz-tooltip nzTooltipTitle="Delete"><span nz-icon nzType="delete" nzTheme="outline"></span></button>
                </div>
              </td>
            </tr>
          }
        </tbody>
      </nz-table>
      <ng-template #empty><nz-empty nzNotFoundImage="simple" [nzNotFoundContent]="searchText() ? 'No workshops match your search' : 'No workshops yet'" /></ng-template>
    </section>
  `,
  styles: `
    .filters { display: flex; gap: 10px; margin-bottom: 14px; } .search { width: 340px; max-width: 100%; }
    .card { background: var(--bp-surface); border: 1px solid var(--bp-line); border-radius: var(--bp-radius); box-shadow: var(--bp-shadow); padding: 4px 0 8px; overflow: hidden; }
    .row { cursor: pointer; } .who { display: flex; align-items: center; gap: 12px; }
    .thumb { width: 56px; height: 42px; border-radius: 8px; object-fit: cover; background: var(--bp-bg); flex: none; } .ph { display: grid; place-items: center; color: var(--bp-muted); font-size: 18px; }
    .t { font-weight: 600; } .s { color: var(--bp-muted); font-size: 12.5px; } .tabular { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .qa { display: flex; gap: 4px; justify-content: flex-end; opacity: .55; transition: opacity .15s; } .row:hover .qa, .row:focus-within .qa { opacity: 1; }
    .qb { display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid var(--bp-line-strong); border-radius: 7px; background: #fff; color: var(--bp-ink-2); cursor: pointer; }
    .qb:hover { border-color: var(--bp-brand); color: var(--bp-brand); } .qb.danger:hover { border-color: var(--bp-bad); color: var(--bp-bad); }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  `,
})
export class WorkshopsList {
  private readonly api = inject(Api);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cache = inject(DataCache);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly pageSize = 10;
  protected readonly video = isVideoUrl;
  protected readonly cat = categoryTitle;

  // The URL (?search=&page=) is the single source of truth; the list reloads whenever it changes.
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly page = computed(() => Math.max(1, Number(this.params().get('page')) || 1));
  protected readonly search = computed(() => this.params().get('search') ?? '');
  protected readonly searchText = signal(this.params().get('search') ?? '');

  protected readonly rows = signal<Workshop[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);
  protected readonly subtitle = computed(() => (this.loading() && !this.rows().length ? 'Loading…' : `${this.total()} workshop${this.total() === 1 ? '' : 's'}`));

  private readonly typing$ = new Subject<string>();

  constructor() {
    combineLatest([toObservable(this.page), toObservable(this.search), toObservable(this.cache.version)])
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(([page, search]) => this.api.workshops(page, this.pageSize, search || undefined).pipe(map((r) => r.result), catchError(() => of(null)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((r) => {
        if (r) { this.rows.set(r.workshops); this.total.set(r.totalCount); }
        else { this.rows.set([]); this.total.set(0); this.notify.error('Error', 'Failed to load workshops'); }
        this.loading.set(false);
      });

    this.typing$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((v) => this.go({ search: v.trim() || undefined, page: undefined }));
  }

  private go(queryParams: Record<string, string | number | undefined>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected onSearch(v: string): void {
    this.searchText.set(v ?? '');
    this.typing$.next(v ?? '');
  }

  protected onQuery(p: NzTableQueryParams): void {
    if (p.pageIndex !== this.page()) this.go({ page: p.pageIndex > 1 ? p.pageIndex : undefined });
  }

  protected open(id: string): void {
    void this.router.navigate(['/workshops', id]);
  }

  protected slots = (w: Workshop) => `${w.defaultSlots?.length ?? 0} slot${(w.defaultSlots?.length ?? 0) === 1 ? '' : 's'}`;
  protected opts = (w: Workshop) => `${w.options?.length ?? 0} option${(w.options?.length ?? 0) === 1 ? '' : 's'}`;
  protected from(w: Workshop): string {
    const prices = (w.options ?? []).map((o) => o.price).filter((p) => typeof p === 'number');
    return prices.length ? `${w.options![0].currency || 'AED'} ${Math.min(...prices).toLocaleString('en-US')}` : '—';
  }

  protected remove(w: Workshop): void {
    this.modal.confirm({
      nzTitle: 'Delete this workshop?',
      nzContent: `"${w.title}" will be deleted. This can't be undone from the dashboard.`,
      nzOkText: 'Delete workshop',
      nzOkDanger: true,
      nzOnOk: () =>
        firstValueFrom(this.api.deleteWorkshop(w._id))
          .then(() => {
            this.notify.success('Success', 'Workshop deleted successfully');
            // The page the admin is on can end up past the end once its last row is gone.
            if (this.rows().length === 1 && this.page() > 1) this.go({ page: this.page() - 1 > 1 ? this.page() - 1 : undefined });
            else this.cache.invalidate();
          })
          .catch((err) => void this.notify.error('Error', err?.error?.message || 'Failed to delete workshop')),
    });
  }
}
