import { Component, HostListener, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { map } from 'rxjs';
import { Api } from '../../core/api/api';
import { FaqPayload } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { liveQuery } from '../../core/data/live-query';
import { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { FormPage } from '../../shared/form-page';
import { StatusToggle } from '../../shared/status-toggle';

@Component({
  selector: 'app-faq-form',
  imports: [ReactiveFormsModule, NzSelectModule, NzNotificationModule, FormPage, StatusToggle],
  template: `
    <app-form-page [heading]="isEdit() ? 'Edit FAQ' : 'Add FAQ'" backLink="/faqs" backLabel="All FAQs" [saveLabel]="isEdit() ? 'Save changes' : 'Add FAQ'"
      [loading]="loading()" [failed]="failed()" [saving]="saving()" (save)="submit()">
      <div [formGroup]="form">
        <label class="fld"><span class="lbl req">Question</span><input class="inp" formControlName="question" placeholder="e.g. What should I wear?" [class.bad]="bad('question')" />@if (bad('question')) { <em class="err">Question is required</em> }</label>
        <label class="fld"><span class="lbl req">Answer</span><textarea class="inp" rows="5" formControlName="answer" [class.bad]="bad('answer')"></textarea>@if (bad('answer')) { <em class="err">Answer is required</em> }</label>
        <div class="fgrid2">
          <div class="fld"><span class="lbl req">Category</span>
            <nz-select formControlName="category"><nz-option nzValue="general" nzLabel="General" />@for (c of categories(); track c.value) { <nz-option [nzValue]="c.value" [nzLabel]="c.label" /> }</nz-select></div>
          <div class="fld"><span class="lbl">Status</span><app-status-toggle formControlName="isActive" /></div>
        </div>
      </div>
    </app-form-page>
  `,
})
export class FaqForm implements HasUnsavedChanges {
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

  protected readonly form = this.fb.group({
    question: ['', Validators.required], answer: ['', Validators.required], category: ['general', Validators.required], isActive: [true],
  });

  private readonly cats = liveQuery('faq:categories', () => this.api.categories().pipe(map((r) => r.result.categories ?? [])), 300_000);
  protected readonly categories = computed(() => { const c = this.cats(); return c.state === 'ready' ? c.value.map((x) => ({ value: x.slug ?? x.title, label: x.title })) : []; });

  constructor() {
    queueMicrotask(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      this.api.faqRes.get(id).subscribe({
        next: (r) => {
          const d = r.result;
          if (!d) return this.fail();
          this.form.patchValue({ question: d.question, answer: d.answer, category: d.category || 'general', isActive: d.isActive });
          this.form.markAsPristine();
          this.loading.set(false);
        },
        error: () => this.fail(),
      });
    });
  }

  private fail(): void { this.notify.error('Error', 'Failed to load FAQ'); this.failed.set(true); this.loading.set(false); }
  protected bad(name: string): boolean { const c = this.form.get(name); return !!c && c.invalid && (c.touched || c.dirty); }

  canLeave(): boolean { return this.saved || this.saving() || !this.form.dirty; }
  unsavedChangesMessage(): string { return 'This FAQ has unsaved changes. Leave and discard them?'; }
  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(e: BeforeUnloadEvent): void { if (!this.canLeave()) { e.preventDefault(); e.returnValue = true; } }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const payload: FaqPayload = { question: v.question ?? '', answer: v.answer ?? '', category: v.category ?? 'general', isActive: !!v.isActive };
    const id = this.id();
    this.saving.set(true);
    (id ? this.api.faqRes.update(id, payload) : this.api.faqRes.create(payload)).subscribe({
      next: () => { this.saved = true; this.cache.invalidate(); this.notify.success('Success', id ? 'FAQ updated successfully' : 'FAQ added successfully'); void this.router.navigate(['/faqs']); },
      error: (err) => { this.saving.set(false); this.notify.error('Error', err?.error?.message || (id ? 'Failed to update FAQ' : 'Failed to add FAQ')); },
    });
  }
}
