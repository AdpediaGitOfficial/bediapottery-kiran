import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTableModule, NzTableQueryParams } from 'ng-zorro-antd/table';
import { map } from 'rxjs';
import { Api } from '../../core/api/api';
import { Faq } from '../../core/api/models';
import { liveQuery } from '../../core/data/live-query';
import { listState } from '../../core/list-state';
import { Badge } from '../../shared/badge';
import { confirmDelete } from '../../shared/confirm-delete';
import { PageHeader } from '../../shared/page-header';
import { RecordDrawer, RecordField } from '../../shared/record-drawer';
import { RowActions } from '../../shared/row-actions';

@Component({
  selector: 'app-faqs-list',
  imports: [FormsModule, RouterLink, NzTableModule, NzInputModule, NzSelectModule, NzButtonModule, NzIconModule, NzEmptyModule, NzModalModule, NzNotificationModule, PageHeader, Badge, RowActions, RecordDrawer],
  template: `
    <app-page-header title="FAQs" [subtitle]="subtitle()">
      <a nz-button nzType="primary" routerLink="/faqs/new"><span nz-icon nzType="plus" nzTheme="outline"></span>Add FAQ</a>
    </app-page-header>

    <div class="list-filters">
      <nz-input-group class="search" [nzPrefix]="searchIcon">
        <input nz-input type="search" placeholder="Search by question or category" [ngModel]="ls.searchText()" (ngModelChange)="ls.onSearch($event)" aria-label="Search FAQs" />
      </nz-input-group>
      <ng-template #searchIcon><span nz-icon nzType="search" nzTheme="outline"></span></ng-template>
      <nz-select class="cat" [ngModel]="ls.filter() || null" (ngModelChange)="ls.onFilter($event)" nzAllowClear nzPlaceHolder="Filter by category" aria-label="Filter by category">
        <nz-option nzValue="general" nzLabel="General" />
        @for (c of categories(); track c.value) { <nz-option [nzValue]="c.value" [nzLabel]="c.label" /> }
      </nz-select>
    </div>

    <section class="list-card">
      <nz-table [nzData]="ls.rows()" [nzLoading]="ls.loading()" [nzFrontPagination]="false" [nzTotal]="ls.total()" [nzPageIndex]="ls.page()" [nzPageSize]="ls.pageSize" [nzShowSizeChanger]="false" [nzNoResult]="empty" (nzQueryParams)="onQuery($event)">
        <thead><tr><th>Question</th><th nzWidth="170px">Category</th><th nzWidth="130px">Status</th><th nzWidth="140px"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          @for (f of ls.rows(); track f._id) {
            <tr class="clickable-row" (click)="selected.set(f)">
              <td><div class="cell-title">{{ f.question }}</div><div class="cell-sub clamp2">{{ f.answer }}</div></td>
              <td>{{ categoryLabel(f.category) }}</td>
              <td><app-badge [tone]="f.isActive ? 'ok' : 'neutral'">{{ f.isActive ? 'Active' : 'Inactive' }}</app-badge></td>
              <td><app-row-actions [edit]="['/faqs', f._id, 'edit']" (view)="selected.set(f)" (remove)="remove(f)" /></td>
            </tr>
          }
        </tbody>
      </nz-table>
      <ng-template #empty><nz-empty nzNotFoundImage="simple" [nzNotFoundContent]="ls.failed() ? 'Could not load FAQs' : ls.search() || ls.filter() ? 'No FAQs match these filters' : 'No FAQs yet'" /></ng-template>
    </section>

    <app-record-drawer [open]="!!selected()" [heading]="'FAQ'" [fields]="fields()" (closed)="selected.set(null)" />
  `,
  styles: `.cat { width: 220px; }`,
})
export class FaqsList {
  private readonly api = inject(Api);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly ls = listState<Faq>({
    filterParam: 'category',
    fetch: (q) => this.api.faqRes.list(q.page, 10, { search: q.search, category: q.filter }).pipe(map((r) => ({ items: r.result.faqs, total: r.result.totalCount }))),
  });
  protected readonly selected = signal<Faq | null>(null);
  protected readonly subtitle = computed(() => (this.ls.loading() && !this.ls.rows().length ? 'Loading…' : `${this.ls.total()} FAQ${this.ls.total() === 1 ? '' : 's'}`));

  /** The FAQ's category is stored as the category slug (or "general"). */
  private readonly cats = liveQuery('faq:categories', () => this.api.categories().pipe(map((r) => r.result.categories ?? [])), 300_000);
  protected readonly categories = computed(() => { const c = this.cats(); return c.state === 'ready' ? c.value.map((x) => ({ value: x.slug ?? x.title, label: x.title })) : []; });
  protected categoryLabel(slug?: string): string {
    if (!slug || slug === 'general') return 'General';
    return this.categories().find((c) => c.value === slug)?.label ?? slug;
  }

  protected readonly fields = computed<RecordField[]>(() => {
    const f = this.selected();
    return f ? [{ label: 'Question', value: f.question }, { label: 'Answer', value: f.answer }, { label: 'Category', value: this.categoryLabel(f.category) }, { label: 'Status', value: f.isActive ? 'Active' : 'Inactive' }] : [];
  });

  protected onQuery(p: NzTableQueryParams): void { this.ls.onPage(p.pageIndex); }

  protected remove(f: Faq): void {
    confirmDelete(this.modal, {
      title: 'Delete this FAQ?',
      content: `"${f.question}" will be deleted.`,
      okText: 'Delete FAQ',
      run: () => this.api.faqRes.remove(f._id),
      onDone: () => { this.notify.success('Success', 'FAQ deleted successfully'); this.ls.afterDelete(); },
      onError: (m) => this.notify.error('Error', m || 'Failed to delete FAQ'),
    });
  }
}
