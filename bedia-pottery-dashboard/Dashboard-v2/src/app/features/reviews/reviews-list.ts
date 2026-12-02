import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableModule, NzTableQueryParams } from 'ng-zorro-antd/table';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { firstValueFrom, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Api } from '../../core/api/api';
import { GoogleReview } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { listState } from '../../core/list-state';
import { Badge } from '../../shared/badge';
import { confirmDelete } from '../../shared/confirm-delete';
import { PageHeader } from '../../shared/page-header';

@Component({
  selector: 'app-reviews-list',
  imports: [DatePipe, NzTableModule, NzButtonModule, NzIconModule, NzEmptyModule, NzToolTipModule, NzModalModule, NzNotificationModule, PageHeader, Badge],
  template: `
    <app-page-header title="Reviews" [subtitle]="subtitle()">
      <button nz-button nzType="primary" [disabled]="syncing()" (click)="sync()"><span nz-icon nzType="reload" nzTheme="outline" [class.spin]="syncing()"></span>{{ syncing() ? 'Syncing…' : 'Sync recent reviews' }}</button>
    </app-page-header>

    <section class="list-card">
      <nz-table [nzData]="ls.rows()" [nzLoading]="ls.loading()" [nzFrontPagination]="false" [nzTotal]="ls.total()" [nzPageIndex]="ls.page()" [nzPageSize]="ls.pageSize" [nzShowSizeChanger]="false" [nzNoResult]="empty" (nzQueryParams)="onQuery($event)">
        <thead><tr><th nzWidth="230px">Reviewer</th><th nzWidth="130px">Rating</th><th>Review</th><th nzWidth="150px">Posted</th><th nzWidth="120px">Status</th><th nzWidth="100px"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          @for (r of ls.rows(); track r._id) {
            <tr>
              <td><div class="who">
                @if (photo(r.profilePhotoUrl); as src) { <img class="av" [src]="src" alt="" loading="lazy" referrerpolicy="no-referrer" /> } @else { <span class="av ph" aria-hidden="true">{{ initial(r) }}</span> }
                <span class="cell-title">{{ r.authorName }}</span></div></td>
              <td><span class="stars" [attr.aria-label]="r.rating + ' out of 5'">{{ stars(r.rating) }}</span> <span class="cell-sub tabular">{{ r.rating }}</span></td>
              <td><div class="clamp2">{{ r.text || '—' }}</div></td>
              <td class="tabular">{{ r.reviewTime * 1000 | date: 'd MMM y, h:mm a' }}</td>
              <td><app-badge [tone]="r.isActive ? 'ok' : 'neutral'">{{ r.isActive ? 'Active' : 'Hidden' }}</app-badge></td>
              <td><div class="qa">
                <button type="button" class="qb" [disabled]="busyId() === r._id" (click)="toggle(r)" [attr.aria-label]="r.isActive ? 'Hide this review' : 'Show this review'" nz-tooltip [nzTooltipTitle]="r.isActive ? 'Hide from website' : 'Show on website'"><span nz-icon [nzType]="r.isActive ? 'eye-invisible' : 'eye'" nzTheme="outline"></span></button>
                <button type="button" class="qb danger" (click)="remove(r)" aria-label="Delete this review" nz-tooltip nzTooltipTitle="Delete"><span nz-icon nzType="delete" nzTheme="outline"></span></button>
              </div></td>
            </tr>
          }
        </tbody>
      </nz-table>
      <ng-template #empty><nz-empty nzNotFoundImage="simple" [nzNotFoundContent]="ls.failed() ? 'Could not load reviews' : 'No reviews yet. Use Sync recent reviews to pull them from Google.'" /></ng-template>
    </section>
  `,
  styles: `
    .who { display: flex; align-items: center; gap: 12px; } .av { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; background: var(--bp-bg); flex: none; }
    .ph { display: grid; place-items: center; background: var(--bp-brand-soft); color: var(--bp-brand); font-weight: 600; }
    .stars { color: #c9892b; letter-spacing: 1px; white-space: nowrap; } .tabular { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .qa { display: flex; gap: 4px; justify-content: flex-end; }
    .qb { display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid var(--bp-line-strong); border-radius: 7px; background: #fff; color: var(--bp-ink-2); cursor: pointer; }
    .qb:hover:not(:disabled) { border-color: var(--bp-brand); color: var(--bp-brand); } .qb.danger:hover { border-color: var(--bp-bad); color: var(--bp-bad); } .qb:disabled { opacity: .5; cursor: progress; }
    .spin { animation: spin 1s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }
  `,
})
export class ReviewsList {
  private readonly api = inject(Api);
  private readonly cache = inject(DataCache);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly ls = listState<GoogleReview>({
    fetch: (q) => this.api.reviewRes.list(q.page, 10).pipe(map((r) => ({ items: r.result.googleReviews, total: r.result.totalCount }))),
  });
  protected readonly subtitle = computed(() => (this.ls.loading() && !this.ls.rows().length ? 'Loading…' : `${this.ls.total()} review${this.ls.total() === 1 ? '' : 's'}`));
  protected readonly syncing = signal(false);
  protected readonly busyId = signal<string | null>(null);

  /** Google-synced reviews hold a full URL (use as-is); manual ones a relative path served by our API. No photo → initial instead of a broken image. */
  protected photo(url?: string): string {
    if (!url) return '';
    return /^https?:\/\//i.test(url) ? url : environment.apiUrl + url;
  }
  protected initial = (r: GoogleReview) => (r.authorName || '?').trim().charAt(0).toUpperCase();
  protected stars = (n: number) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - Math.max(0, Math.min(5, n))));

  protected onQuery(p: NzTableQueryParams): void { this.ls.onPage(p.pageIndex); }

  protected sync(): void {
    if (this.syncing()) return;
    this.syncing.set(true);
    this.api.syncReviews().subscribe({
      next: () => { this.syncing.set(false); this.notify.success('Reviews synced', 'The latest Google reviews have been pulled in.'); this.cache.invalidate(); },
      error: (err) => { this.syncing.set(false); this.notify.error('Sync failed', err?.error?.message || 'Could not sync reviews. Try again in a moment.'); },
    });
  }

  /** Hides or shows a review on the website (PUT /reviews/:id { isActive }). */
  protected toggle(r: GoogleReview): void {
    this.busyId.set(r._id);
    firstValueFrom(this.api.reviewRes.update(r._id, { isActive: !r.isActive }))
      .then(() => this.cache.invalidate())
      .catch((err) => void this.notify.error('Error', err?.error?.message || 'Failed to update status'))
      .finally(() => this.busyId.set(null));
  }

  protected remove(r: GoogleReview): void {
    confirmDelete(this.modal, {
      title: 'Delete this review?',
      content: `The review by ${r.authorName} will be deleted.`,
      okText: 'Delete review',
      run: () => this.api.reviewRes.remove(r._id),
      onDone: () => { this.notify.success('Success', 'Item deleted successfully'); this.ls.afterDelete(); },
      onError: (m) => this.notify.error('Error', m || 'Failed to delete the item'),
    });
  }
}
