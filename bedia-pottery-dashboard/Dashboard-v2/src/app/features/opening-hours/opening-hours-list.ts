import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzModalModule, NzModalService } from 'ng-zorro-antd/modal';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzTableModule, NzTableQueryParams } from 'ng-zorro-antd/table';
import { map } from 'rxjs';
import { Api } from '../../core/api/api';
import { OpeningHour } from '../../core/api/models';
import { listState } from '../../core/list-state';
import { Badge } from '../../shared/badge';
import { confirmDelete } from '../../shared/confirm-delete';
import { PageHeader } from '../../shared/page-header';
import { RowActions } from '../../shared/row-actions';

@Component({
  selector: 'app-opening-hours-list',
  imports: [RouterLink, NzTableModule, NzButtonModule, NzIconModule, NzEmptyModule, NzModalModule, NzNotificationModule, PageHeader, Badge, RowActions],
  template: `
    <app-page-header title="Opening hours" [subtitle]="subtitle()">
      <a nz-button nzType="primary" routerLink="/opening-hours/new"><span nz-icon nzType="plus" nzTheme="outline"></span>Add opening hours</a>
    </app-page-header>

    <section class="list-card">
      <nz-table [nzData]="ls.rows()" [nzLoading]="ls.loading()" [nzFrontPagination]="false" [nzTotal]="ls.total()" [nzPageIndex]="ls.page()" [nzPageSize]="ls.pageSize" [nzShowSizeChanger]="false" [nzNoResult]="empty" (nzQueryParams)="onQuery($event)">
        <thead><tr><th>Title</th><th nzWidth="240px">Days</th><th nzWidth="200px">Timing</th><th nzWidth="130px">Status</th><th nzWidth="110px"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          @for (o of ls.rows(); track o._id) {
            <tr>
              <td class="cell-title">{{ o.title }}</td>
              <td>{{ o.days }}</td>
              <td class="tabular">{{ o.openTime }} – {{ o.closeTime }}</td>
              <td><app-badge [tone]="o.isActive ? 'ok' : 'neutral'">{{ o.isActive ? 'Active' : 'Inactive' }}</app-badge></td>
              <td><app-row-actions [edit]="['/opening-hours', o._id, 'edit']" [canView]="false" (remove)="remove(o)" /></td>
            </tr>
          }
        </tbody>
      </nz-table>
      <ng-template #empty><nz-empty nzNotFoundImage="simple" [nzNotFoundContent]="ls.failed() ? 'Could not load opening hours' : 'No opening hours yet'" /></ng-template>
    </section>
  `,
  styles: `.tabular { white-space: nowrap; font-variant-numeric: tabular-nums; }`,
})
export class OpeningHoursList {
  private readonly api = inject(Api);
  private readonly modal = inject(NzModalService);
  private readonly notify = inject(NzNotificationService);

  protected readonly ls = listState<OpeningHour>({
    fetch: (q) => this.api.openingHoursRes.list(q.page, 10).pipe(map((r) => ({ items: r.result.openingHours ?? [], total: r.result.totalCount ?? 0 }))),
  });
  protected readonly subtitle = computed(() => (this.ls.loading() && !this.ls.rows().length ? 'Loading…' : `${this.ls.total()} record${this.ls.total() === 1 ? '' : 's'}`));

  protected onQuery(p: NzTableQueryParams): void { this.ls.onPage(p.pageIndex); }

  protected remove(o: OpeningHour): void {
    confirmDelete(this.modal, {
      title: 'Delete this record?',
      content: `"${o.title}" (${o.days}) will be deleted.`,
      okText: 'Delete',
      run: () => this.api.openingHoursRes.remove(o._id),
      onDone: () => { this.notify.success('Success', 'Deleted successfully'); this.ls.afterDelete(); },
      onError: (m) => this.notify.error('Error', m || 'Delete failed'),
    });
  }
}
