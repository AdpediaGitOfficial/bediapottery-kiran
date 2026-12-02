import { Component, HostListener, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTimePickerModule } from 'ng-zorro-antd/time-picker';
import { Api } from '../../core/api/api';
import { OpeningHourPayload } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { formatTime12Padded, parseTimeString } from '../../core/time';
import { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { FormPage } from '../../shared/form-page';
import { StatusToggle } from '../../shared/status-toggle';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

@Component({
  selector: 'app-opening-hours-form',
  imports: [ReactiveFormsModule, NzSelectModule, NzTimePickerModule, NzNotificationModule, FormPage, StatusToggle],
  template: `
    <app-form-page [heading]="isEdit() ? 'Edit opening hours' : 'Add opening hours'" backLink="/opening-hours" backLabel="All opening hours" [saveLabel]="isEdit() ? 'Save changes' : 'Create'"
      [loading]="loading()" [failed]="failed()" [saving]="saving()" (save)="submit()">
      <div [formGroup]="form">
        <label class="fld"><span class="lbl">Title</span><input class="inp" formControlName="title" placeholder="Opening Hours" /></label>
        <div class="fgrid2">
          <div class="fld"><span class="lbl req">From day</span><nz-select formControlName="startDay" nzPlaceHolder="Select day" [class.bad]="bad('startDay')">@for (d of days; track d) { <nz-option [nzLabel]="d" [nzValue]="d" /> }</nz-select>@if (bad('startDay')) { <em class="err">Start day is required</em> }</div>
          <div class="fld"><span class="lbl req">To day</span><nz-select formControlName="endDay" nzPlaceHolder="Select day" [class.bad]="bad('endDay')">@for (d of days; track d) { <nz-option [nzLabel]="d" [nzValue]="d" /> }</nz-select>@if (bad('endDay')) { <em class="err">End day is required</em> }</div>
          <div class="fld"><span class="lbl req">Opens</span><nz-time-picker formControlName="openTime" nzFormat="hh:mm a" [nzUse12Hours]="true" />@if (bad('openTime')) { <em class="err">Opening time is required</em> }</div>
          <div class="fld"><span class="lbl req">Closes</span><nz-time-picker formControlName="closeTime" nzFormat="hh:mm a" [nzUse12Hours]="true" />@if (bad('closeTime')) { <em class="err">Closing time is required</em> }</div>
        </div>
        <div class="fld"><span class="lbl">Status</span><app-status-toggle formControlName="isActive" /></div>
        <p class="hint">For a single day, choose the same day in both boxes.</p>
      </div>
    </app-form-page>
  `,
  styles: `nz-select, nz-time-picker { width: 100%; } .bad { border-color: var(--bp-bad); }`,
})
export class OpeningHoursForm implements HasUnsavedChanges {
  private readonly api = inject(Api);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly notify = inject(NzNotificationService);
  private readonly cache = inject(DataCache);

  readonly id = input<string>();
  protected readonly isEdit = computed(() => !!this.id());
  protected readonly days = DAYS;
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  private saved = false;

  protected readonly form = this.fb.group({
    title: ['Opening Hours'],
    startDay: this.fb.control<string | null>(null, Validators.required),
    endDay: this.fb.control<string | null>(null, Validators.required),
    openTime: this.fb.control<Date | null>(null, Validators.required),
    closeTime: this.fb.control<Date | null>(null, Validators.required),
    isActive: [true],
  });

  constructor() {
    queueMicrotask(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      this.api.openingHoursRes.get(id).subscribe({
        next: (r) => {
          const d = r.result;
          if (!d) return this.fail();
          // "Monday - Friday" is stored as one string; split it back into the two pickers.
          const [start, end] = (d.days ?? '').split('-').map((p) => p.trim());
          this.form.patchValue({ title: d.title, startDay: start || null, endDay: end || null, openTime: parseTimeString(d.openTime), closeTime: parseTimeString(d.closeTime), isActive: d.isActive });
          this.form.markAsPristine();
          this.loading.set(false);
        },
        error: () => this.fail(),
      });
    });
  }

  private fail(): void { this.notify.error('Error', 'Failed to load data'); this.failed.set(true); this.loading.set(false); }
  protected bad(name: string): boolean { const c = this.form.get(name); return !!c && c.invalid && (c.touched || c.dirty); }

  canLeave(): boolean { return this.saved || this.saving() || !this.form.dirty; }
  unsavedChangesMessage(): string { return 'These opening hours have unsaved changes. Leave and discard them?'; }
  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(e: BeforeUnloadEvent): void { if (!this.canLeave()) { e.preventDefault(); e.returnValue = true; } }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const payload: OpeningHourPayload = {
      title: v.title ?? '',
      days: `${v.startDay} - ${v.endDay}`,
      openTime: formatTime12Padded(v.openTime),
      closeTime: formatTime12Padded(v.closeTime),
      isActive: !!v.isActive,
    };
    const id = this.id();
    this.saving.set(true);
    (id ? this.api.openingHoursRes.update(id, payload) : this.api.openingHoursRes.create(payload)).subscribe({
      next: () => { this.saved = true; this.cache.invalidate(); this.notify.success('Success', id ? 'Updated successfully' : 'Created successfully'); void this.router.navigate(['/opening-hours']); },
      error: (err) => { this.saving.set(false); this.notify.error('Error', err?.error?.message || (id ? 'Update failed' : 'Create failed')); },
    });
  }
}
