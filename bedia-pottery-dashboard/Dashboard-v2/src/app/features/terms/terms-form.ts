import { Component, HostListener, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { Api } from '../../core/api/api';
import { TermsPayload } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { FormPage } from '../../shared/form-page';
import { StatusToggle } from '../../shared/status-toggle';

@Component({
  selector: 'app-terms-form',
  imports: [ReactiveFormsModule, NzNotificationModule, FormPage, StatusToggle],
  template: `
    <app-form-page [heading]="isEdit() ? 'Edit terms & conditions' : 'Add terms & conditions'" backLink="/terms" backLabel="All terms & conditions" [saveLabel]="isEdit() ? 'Save changes' : 'Create'"
      [loading]="loading()" [failed]="failed()" [saving]="saving()" (save)="submit()">
      <div [formGroup]="form">
        <label class="fld"><span class="lbl req">Title</span><input class="inp" formControlName="title" placeholder="e.g. Booking terms" [class.bad]="bad('title')" />@if (bad('title')) { <em class="err">Title is required</em> }</label>
        <label class="fld"><span class="lbl req">Content</span>
          <textarea class="inp mono" rows="14" formControlName="content" [class.bad]="bad('content')"></textarea>
          <p class="hint">Plain text or HTML, e.g. &lt;p&gt;…&lt;/p&gt; and &lt;ul&gt;&lt;li&gt;…&lt;/li&gt;&lt;/ul&gt;. It is shown on the website exactly as saved.</p>
          @if (bad('content')) { <em class="err">Content is required</em> }</label>
        <div class="fld"><span class="lbl">Status</span><app-status-toggle formControlName="isActive" /></div>
      </div>
    </app-form-page>
  `,
  styles: `.mono { font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-size: 13px; line-height: 1.5; }`,
})
export class TermsForm implements HasUnsavedChanges {
  private readonly api = inject(Api);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly notify = inject(NzNotificationService);
  private readonly cache = inject(DataCache);

  readonly id = input<string>();
  protected readonly isEdit = computed(() => !!this.id());
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  private saved = false;

  protected readonly form = this.fb.group({ title: ['', Validators.required], content: ['', Validators.required], isActive: [true] });

  constructor() {
    queueMicrotask(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      this.api.termsRes.get(id).subscribe({
        next: (r) => {
          const d = r.result;
          if (!d) return this.fail();
          this.form.patchValue({ title: d.title, content: d.content, isActive: d.isActive });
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
  unsavedChangesMessage(): string { return 'These terms have unsaved changes. Leave and discard them?'; }
  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(e: BeforeUnloadEvent): void { if (!this.canLeave()) { e.preventDefault(); e.returnValue = true; } }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const payload: TermsPayload = { title: v.title ?? '', content: v.content ?? '', isActive: !!v.isActive };
    const id = this.id();
    this.saving.set(true);
    (id ? this.api.termsRes.update(id, payload) : this.api.termsRes.create(payload)).subscribe({
      next: () => { this.saved = true; this.cache.invalidate(); this.notify.success('Success', id ? 'Updated successfully' : 'Terms & Conditions created successfully'); void this.router.navigate(['/terms']); },
      error: (err) => { this.saving.set(false); this.notify.error('Error', err?.error?.message || (id ? 'Failed to update' : 'Failed to create')); },
    });
  }
}
