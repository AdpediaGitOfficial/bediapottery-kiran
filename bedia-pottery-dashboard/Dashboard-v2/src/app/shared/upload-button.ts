import { HttpEventType } from '@angular/common/http';
import { Component, inject, input, output, signal } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { Api } from '../core/api/api';
import { formatSize, validateImage, validateMedia } from './file-rules';

/**
 * File picker that validates against the legacy size/type rules, uploads immediately (so a bad file is reported
 * against the field that caused it) and emits the stored URLs. POST /upload?location=…&watermark=false.
 */
@Component({
  selector: 'app-upload-button',
  imports: [NzIconModule],
  template: `
    <label class="pick" [class.busy]="busy()">
      <span nz-icon nzType="upload" nzTheme="outline"></span>
      <span>{{ busy() ? 'Uploading ' + percent() + '%' : label() }}</span>
      <input type="file" [accept]="accept()" [multiple]="multiple()" [disabled]="busy()" (change)="onPick($event)" />
    </label>
    @if (busy()) { <span class="bar" aria-hidden="true"><i [style.width.%]="percent()"></i></span> }
    @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
  `,
  styles: `
    :host { display: block; }
    .pick { position: relative; display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border: 1px dashed var(--bp-line-strong); border-radius: 9px; background: var(--bp-surface); color: var(--bp-ink-2); font-size: 13px; font-weight: 500; cursor: pointer; }
    .pick:hover { border-color: var(--bp-brand); color: var(--bp-brand); } .pick.busy { cursor: progress; opacity: .8; }
    input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 0; } input:disabled { cursor: progress; }
    .pick:focus-within { outline: 2px solid var(--bp-brand); outline-offset: 2px; }
    .bar { display: block; width: 100%; max-width: 240px; height: 4px; margin-top: 6px; background: #e9eeec; border-radius: 99px; overflow: hidden; } .bar i { display: block; height: 100%; background: var(--bp-brand); transition: width .2s; }
    .err { margin: 6px 0 0; color: var(--bp-bad); font-size: 12.5px; }
  `,
})
export class UploadButton {
  private readonly api = inject(Api);

  readonly label = input('Choose file');
  /** 'image' (default) or 'media' (image or video). */
  readonly kind = input<'image' | 'media'>('image');
  readonly accept = input('image/*');
  readonly multiple = input(false);
  readonly location = input('workshops');

  /** Stored URLs of the files that were uploaded successfully. */
  readonly uploaded = output<string[]>();
  readonly busyChange = output<boolean>();

  protected readonly busy = signal(false);
  protected readonly percent = signal(0);
  protected readonly error = signal<string | null>(null);

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = ''; // lets the same file be re-picked after a failed attempt
    if (!files.length) return;
    this.error.set(null);

    for (const f of files) {
      const check = this.kind() === 'media' ? validateMedia(f) : validateImage(f);
      if (!check.valid) return this.error.set(`${f.name} (${formatSize(f.size)}): ${check.error}`);
    }

    this.setBusy(true);
    this.percent.set(0);
    this.api.upload(files, this.location(), false).subscribe({
      next: (e) => {
        if (e.type === HttpEventType.UploadProgress && e.total) this.percent.set(Math.round((100 * e.loaded) / e.total));
        if (e.type === HttpEventType.Response) {
          const urls = e.body?.result ?? [];
          this.setBusy(false);
          if (!urls.length) return this.error.set('Upload finished but returned no file. Please try again.');
          this.uploaded.emit(urls);
        }
      },
      error: (err) => {
        this.setBusy(false);
        this.error.set(err?.error?.message || 'Upload failed. Please try again.');
      },
    });
  }

  private setBusy(v: boolean): void {
    this.busy.set(v);
    this.busyChange.emit(v);
  }
}
