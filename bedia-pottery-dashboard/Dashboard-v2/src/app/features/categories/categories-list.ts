import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableModule, NzTableQueryParams } from 'ng-zorro-antd/table';
import { map } from 'rxjs';
import { Api } from '../../core/api/api';
import { CategoryDoc } from '../../core/api/models';
import { liveQuery } from '../../core/data/live-query';
import { listState } from '../../core/list-state';
import { Badge } from '../../shared/badge';
import { confirmDelete } from '../../shared/confirm-delete';
import { PageHeader } from '../../shared/page-header';
import { RecordDrawer, RecordField } from '../../shared/record-drawer';
import { RowActions } from '../../shared/row-actions';

@Component({
  selector: 'app-categories-list',
  imports: [FormsModule, RouterLink, NzTableModule, NzInputModule, NzButtonModule, NzIconModule, NzEmptyModule, NzModalModule, NzNotificationModule, PageHeader, Badge, RowActions, RecordDrawer],
  template: `
    <app-page-header title="Categories" [subtitle]="subtitle()">
      <a nz-button nzType="primary" routerLink="/categories/new"><span nz-icon nzType="plus" nzTheme="outline"></span>Add category</a>
    </app-page-header>

    <div class="list-filters">
      <nz-input-group class="search" [nzPrefix]="searchIcon">
        <input nz-input type="search" placeholder="Search by category name" [ngModel]="ls.searchText()" (ngModelChange)="ls.onSearch($event)" aria-label="Search categories" />
      </nz-input-group>
      <ng-template #searchIcon><span nz-icon nzType="search" nzTheme="outline"></span></ng-template>
    </div>

    <section class="list-card">
      <nz-table [nzData]="ls.rows()" [nzLoading]="ls.loading()" [nzFrontPagination]="false" [nzTotal]="ls.total()" [nzPageIndex]="ls.page()" [nzPageSize]="ls.pageSize" [nzShowSizeChanger]="false" [nzNoResult]="empty" (nzQueryParams)="onQuery($event)">
        <thead><tr><th>Category</th><th nzWidth="200px">Parent</th><th nzWidth="130px">Status</th><th nzWidth="140px"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          @for (c of ls.rows(); track c._id) {
            <tr class="clickable-row" (click)="selected.set(c)">
              <td><div class="who">
                @if (c.image?.[0]) { <img class="thumb" [src]="c.image![0]" alt="" loading="lazy" /> } @else { <span class="thumb ph" aria-hidden="true"><span nz-icon nzType="picture" nzTheme="outline"></span></span> }
                <div><div class="cell-title">{{ c.title }}</div>@if (c.showOnHomepage) { <div class="cell-sub">On homepage</div> }</div></div></td>
              <td>{{ parentLabel(c) }}</td>
              <td><app-badge [tone]="c.isActive ? 'ok' : 'neutral'">{{ c.isActive ? 'Active' : 'Inactive' }}</app-badge></td>
              <td><app-row-actions [edit]="['/categories', c._id, 'edit']" (view)="selected.set(c)" (remove)="remove(c)" /></td>
            </tr>
          }
        </tbody>
      </nz-table>
      <ng-template #empty><nz-empty nzNotFoundImage="simple" [nzNotFoundContent]="ls.failed() ? 'Could not load categories' : ls.search() ? 'No categories match your search' : 'No categories yet'" /></ng-template>
    </section>

    <app-record-drawer [open]="!!selected()" [heading]="selected()?.title ?? ''" [fields]="fields()" (closed)="selected.set(null)" />
  `,
  styles: `
    .who { display: flex; align-items: center; gap: 12px; } .thumb { width: 52px; height: 40px; border-radius: 8px; object-fit: cover; background: var(--bp-bg); flex: none; }
    .ph { display: grid; place-items: center; color: var(--bp-muted); font-size: 18px; }
  `,
})
export class CategoriesList {
  private readonly api = inject(Api);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly ls = listState<CategoryDoc>({
    fetch: (q) => this.api.categoryRes.list(q.page, 10, { search: q.search }).pipe(map((r) => ({ items: r.result.categories, total: r.result.totalCount }))),
  });
  protected readonly selected = signal<CategoryDoc | null>(null);
  protected readonly subtitle = computed(() => (this.ls.loading() && !this.ls.rows().length ? 'Loading…' : `${this.ls.total()} categor${this.ls.total() === 1 ? 'y' : 'ies'}`));

  /** Parent names come from one full read, so a parent on another page still resolves (the legacy list only knew the current page). */
  private readonly names = liveQuery('category:names', () => this.api.categoryRes.list(1, 500).pipe(map((r) => Object.fromEntries(r.result.categories.map((c) => [c._id, c.title])))), 300_000);

  protected parentLabel(c: CategoryDoc): string {
    const p = c.parentId;
    if (!p) return 'Main category';
    if (typeof p === 'object') return p.title;
    const n = this.names();
    return n.state === 'ready' ? (n.value[p] ?? '—') : '…';
  }

  protected readonly fields = computed<RecordField[]>(() => {
    const c = this.selected();
    if (!c) return [];
    return [
      { label: 'Title', value: c.title }, { label: 'Parent category', value: this.parentLabel(c) },
      { label: 'Short description', value: c.shortDescription }, { label: 'Description', value: c.description },
      { label: 'Show on homepage', value: c.showOnHomepage ? 'Yes' : 'No' }, { label: 'Status', value: c.isActive ? 'Active' : 'Inactive' },
      { label: 'Images', images: c.image ?? [], value: c.image?.length ? undefined : 'No images' },
    ];
  });

  protected onQuery(p: NzTableQueryParams): void { this.ls.onPage(p.pageIndex); }

  protected remove(c: CategoryDoc): void {
    confirmDelete(this.modal, {
      title: 'Delete this category?',
      content: `"${c.title}" will be deleted.`,
      okText: 'Delete category',
      run: () => this.api.categoryRes.remove(c._id),
      onDone: () => { this.notify.success('Success', 'Category deleted successfully'); this.ls.afterDelete(); },
      onError: (m) => this.notify.error('Error', m),
    });
  }
}
