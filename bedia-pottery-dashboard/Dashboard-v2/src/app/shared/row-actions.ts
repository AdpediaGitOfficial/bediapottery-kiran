import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';

/** View / Edit / Delete buttons for a list row. Clicks don't bubble to the row (which opens the view panel). */
@Component({
  selector: 'app-row-actions',
  imports: [RouterLink, NzIconModule, NzToolTipModule],
  template: `
    <div class="qa" (click)="$event.stopPropagation()" (keydown.enter)="$event.stopPropagation()">
      @if (canView()) { <button type="button" class="qb" (click)="view.emit()" aria-label="View" nz-tooltip nzTooltipTitle="View"><span nz-icon nzType="eye" nzTheme="outline"></span></button> }
      <a class="qb" [routerLink]="edit()" aria-label="Edit" nz-tooltip nzTooltipTitle="Edit"><span nz-icon nzType="edit" nzTheme="outline"></span></a>
      <button type="button" class="qb danger" (click)="remove.emit()" aria-label="Delete" nz-tooltip nzTooltipTitle="Delete"><span nz-icon nzType="delete" nzTheme="outline"></span></button>
    </div>
  `,
  styles: `
    .qa { display: flex; gap: 4px; justify-content: flex-end; }
    .qb { display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid var(--bp-line-strong); border-radius: 7px; background: #fff; color: var(--bp-ink-2); cursor: pointer; }
    .qb:hover { border-color: var(--bp-brand); color: var(--bp-brand); } .qb.danger:hover { border-color: var(--bp-bad); color: var(--bp-bad); }
  `,
})
export class RowActions {
  readonly edit = input.required<unknown[]>();
  readonly canView = input(true);
  readonly view = output<void>();
  readonly remove = output<void>();
}
