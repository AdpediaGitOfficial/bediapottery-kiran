import { Component, input, output } from '@angular/core';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';

export interface RecordField {
  label: string;
  value?: string | null;
  /** Render `value` as HTML (Angular sanitises it). */
  html?: boolean;
  images?: string[];
}

/** Read-only side panel for a list row, so viewing a record needs no page change. */
@Component({
  selector: 'app-record-drawer',
  imports: [NzDrawerModule],
  template: `
    <nz-drawer [nzVisible]="open()" [nzWidth]="520" nzPlacement="right" [nzTitle]="heading()" (nzOnClose)="closed.emit()" [nzMaskClosable]="true">
      <ng-container *nzDrawerContent>
        <dl>
          @for (f of fields(); track f.label) {
            <dt>{{ f.label }}</dt>
            <dd>
              @if (f.images?.length) { <div class="imgs">@for (u of f.images!; track $index) { <img [src]="u" alt="" /> }</div> }
              @else if (f.html && f.value) { <div class="html" [innerHTML]="f.value"></div> }
              @else { <span class="pre">{{ f.value || '—' }}</span> }
            </dd>
          }
        </dl>
        <ng-content />
      </ng-container>
    </nz-drawer>
  `,
  styles: `
    dl { margin: 0; } dt { margin-top: 16px; color: var(--bp-muted); font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; } dt:first-child { margin-top: 0; }
    dd { margin: 4px 0 0; } .pre { white-space: pre-wrap; word-break: break-word; } .html { word-break: break-word; }
    .imgs { display: flex; flex-wrap: wrap; gap: 10px; } .imgs img { width: 120px; height: 84px; object-fit: cover; border-radius: 8px; border: 1px solid var(--bp-line); }
  `,
})
export class RecordDrawer {
  readonly open = input(false);
  readonly heading = input('');
  readonly fields = input<RecordField[]>([]);
  readonly closed = output<void>();
}
