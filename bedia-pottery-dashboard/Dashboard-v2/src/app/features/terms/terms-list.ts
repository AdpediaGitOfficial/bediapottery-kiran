import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableModule, NzTableQueryParams } from 'ng-zorro-antd/table';
import { map } from 'rxjs';
import { Api } from '../../core/api/api';
import { TermsDoc } from '../../core/api/models';
import { listState } from '../../core/list-state';
import { Badge } from '../../shared/badge';
import { confirmDelete } from '../../shared/confirm-delete';
import { PageHeader } from '../../shared/page-header';
import { RecordDrawer, RecordField } from '../../shared/record-drawer';
import { RowActions } from '../../shared/row-actions';

/** Plain-text preview of stored HTML for the list. */
const plain = (html: string) => (html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

@Component({
  selector: 'app-terms-list',
  imports: [RouterLink, NzTableModule, NzButtonModule, NzIconModule, NzEmptyModule, NzModalModule, NzNotificationModule, PageHeader, Badge, RowActions, RecordDrawer],
  template: `
    <app-page-header title="Terms & conditions" [subtitle]="subtitle()">
      <a nz-button nzType="primary" routerLink="/terms/new"><span nz-icon nzType="plus" nzTheme="outline"></span>Add terms</a>
    </app-page-header>

    <section class="list-card">
      <nz-table [nzData]="ls.rows()" [nzLoading]="ls.loading()" [nzFrontPagination]="false" [nzTotal]="ls.total()" [nzPageIndex]="ls.page()" [nzPageSize]="ls.pageSize" [nzShowSizeChanger]="false" [nzNoResult]="empty" (nzQueryParams)="onQuery($event)">
        <thead><tr><th nzWidth="260px">Title</th><th>Content</th><th nzWidth="130px">Status</th><th nzWidth="140px"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          @for (t of ls.rows(); track t._id) {
            <tr class="clickable-row" (click)="selected.set(t)">
              <td class="cell-title">{{ t.title }}</td>
              <td><div class="cell-sub clamp2">{{ preview(t) }}</div></td>
              <td><app-badge [tone]="t.isActive ? 'ok' : 'neutral'">{{ t.isActive ? 'Active' : 'Inactive' }}</app-badge></td>
              <td><app-row-actions [edit]="['/terms', t._id, 'edit']" (view)="selected.set(t)" (remove)="remove(t)" /></td>
            </tr>
          }
        </tbody>
      </nz-table>
      <ng-template #empty><nz-empty nzNotFoundImage="simple" [nzNotFoundContent]="ls.failed() ? 'Could not load terms & conditions' : 'No terms & conditions yet'" /></ng-template>
    </section>

    <app-record-drawer [open]="!!selected()" [heading]="selected()?.title ?? ''" [fields]="fields()" (closed)="selected.set(null)" />
  `,
})
export class TermsList {
  private readonly api = inject(Api);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly ls = listState<TermsDoc>({
    fetch: (q) => this.api.termsRes.list(q.page, 10).pipe(map((r) => ({ items: r.result.termsAndConditions, total: r.result.totalCount }))),
  });
  protected readonly selected = signal<TermsDoc | null>(null);
  protected readonly subtitle = computed(() => (this.ls.loading() && !this.ls.rows().length ? 'Loading…' : `${this.ls.total()} record${this.ls.total() === 1 ? '' : 's'}`));
  protected readonly preview = (t: TermsDoc) => plain(t.content);

  protected readonly fields = computed<RecordField[]>(() => {
    const t = this.selected();
    return t ? [{ label: 'Title', value: t.title }, { label: 'Status', value: t.isActive ? 'Active' : 'Inactive' }, { label: 'Content', value: t.content, html: true }] : [];
  });

  protected onQuery(p: NzTableQueryParams): void { this.ls.onPage(p.pageIndex); }

  protected remove(t: TermsDoc): void {
    confirmDelete(this.modal, {
      title: 'Delete this record?',
      content: `"${t.title}" will be deleted.`,
      okText: 'Delete',
      run: () => this.api.termsRes.remove(t._id),
      onDone: () => { this.notify.success('Success', 'Deleted successfully'); this.ls.afterDelete(); },
      onError: (m) => this.notify.error('Error', m || 'Failed to delete'),
    });
  }
}
