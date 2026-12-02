import { Component, HostListener, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { Api } from '../../core/api/api';
import { Category, CategoryCreatePayload, CategoryUpdatePayload } from '../../core/api/models';
import { DataCache } from '../../core/data/data-cache';
import { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { FormPage } from '../../shared/form-page';
import { StatusToggle } from '../../shared/status-toggle';
import { UploadButton } from '../../shared/upload-button';

@Component({
  selector: 'app-category-form',
  imports: [ReactiveFormsModule, NzSelectModule, NzIconModule, NzNotificationModule, FormPage, StatusToggle, UploadButton],
  template: `
    <app-form-page [heading]="isEdit() ? 'Edit category' : 'Add category'" [subtitle]="isEdit() ? currentTitle() : ''" backLink="/categories" backLabel="All categories"
      [saveLabel]="isEdit() ? 'Save changes' : 'Create category'" [loading]="loading()" [failed]="failed()" [saving]="saving()" [busy]="uploading()" (save)="submit()">
      <div [formGroup]="form">
        <div class="fgrid2">
          <label class="fld"><span class="lbl req">Title</span><input class="inp" formControlName="title" placeholder="e.g. Wheel" [class.bad]="bad('title')" />
            @if (bad('title')) { <em class="err">Title is required (at least 3 characters)</em> }</label>
          @if (isEdit()) {
            <div class="fld"><span class="lbl">Parent category</span>
              <nz-select formControlName="parentId" nzAllowClear nzPlaceHolder="Main category">@for (c of parents(); track c._id) { <nz-option [nzLabel]="c.title" [nzValue]="c._id" /> }</nz-select></div>
          }
        </div>
        <label class="fld"><span class="lbl">Short description</span><input class="inp" formControlName="shortDescription" placeholder="One line shown on category cards" /></label>
        <label class="fld"><span class="lbl">Description</span><textarea class="inp" rows="4" formControlName="description"></textarea></label>
        <div class="fgrid2">
          <div class="fld"><span class="lbl">Status</span><app-status-toggle formControlName="isActive" /></div>
          <label class="fld chk"><span class="lbl">Homepage</span><span class="row"><input type="checkbox" formControlName="showOnHomepage" /> Show on homepage</span></label>
        </div>

        <div class="fld"><span class="lbl">Images</span>
          <div class="tiles">
            @for (u of images(); track u; let i = $index) {
              <div class="tile"><img [src]="u" alt="Category image {{ i + 1 }}" /><button type="button" class="x" (click)="removeImage(i)" [attr.aria-label]="'Remove image ' + (i + 1)"><span nz-icon nzType="close" nzTheme="outline"></span></button></div>
            }
          </div>
          <app-upload-button label="Add images" location="categories" [multiple]="true" (uploaded)="addImages($event)" (busyChange)="uploading.set($event)" />
        </div>
      </div>
    </app-form-page>
  `,
  styles: `
    .row { display: flex; gap: 8px; align-items: center; font-weight: 400; padding-top: 6px; }
    .tiles { display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 8px; } .tile { position: relative; width: 130px; } .tile img { width: 130px; height: 90px; object-fit: cover; border-radius: 10px; border: 1px solid var(--bp-line); display: block; }
    .x { position: absolute; top: -8px; right: -8px; display: grid; place-items: center; width: 24px; height: 24px; border: 0; border-radius: 50%; background: var(--bp-ink); color: #fff; cursor: pointer; font-size: 11px; }
  `,
})
export class CategoryForm implements HasUnsavedChanges {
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
  protected readonly uploading = signal(false);
  protected readonly currentTitle = signal('');
  protected readonly parents = signal<Category[]>([]);
  protected readonly images = signal<string[]>([]);
  private saved = false;
  private touched = signal(false);

  protected readonly form = this.fb.group({
    title: ['', [Validators.required, Validators.minLength(3)]],
    parentId: this.fb.control<string | null>(null),
    shortDescription: [''],
    description: [''],
    isActive: [true],
    showOnHomepage: [false],
  });

  constructor() {
    queueMicrotask(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      // A category cannot be its own parent.
      this.api.categories().subscribe((r) => this.parents.set((r.result?.categories ?? []).filter((c) => c._id !== id)));
      this.api.categoryRes.get(id).subscribe({
        next: (r) => {
          const c = r.result;
          if (!c) return this.fail('Category not found');
          this.currentTitle.set(c.title);
          this.form.patchValue({
            title: c.title,
            // parentId arrives populated as {_id, title}; the dropdown works with id strings.
            parentId: c.parentId && typeof c.parentId === 'object' ? c.parentId._id : (c.parentId ?? null),
            description: c.description ?? '', shortDescription: c.shortDescription ?? '', isActive: c.isActive, showOnHomepage: c.showOnHomepage ?? false,
          });
          this.images.set(c.image ?? []);
          this.form.markAsPristine();
          this.loading.set(false);
        },
        error: () => this.fail('Failed to load category'),
      });
    });
  }

  private fail(msg: string): void { this.notify.error('Error', msg); this.failed.set(true); this.loading.set(false); }

  protected bad(name: string): boolean { const c = this.form.get(name); return !!c && c.invalid && (c.touched || c.dirty); }
  protected addImages(urls: string[]): void { this.images.update((l) => [...l, ...urls]); this.touched.set(true); }
  protected removeImage(i: number): void { this.images.update((l) => l.filter((_, k) => k !== i)); this.touched.set(true); }

  canLeave(): boolean { return this.saved || this.saving() || (!this.form.dirty && !this.touched()); }
  unsavedChangesMessage(): string { return 'This category has unsaved changes. Leave and discard them?'; }
  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(e: BeforeUnloadEvent): void { if (!this.canLeave()) { e.preventDefault(); e.returnValue = true; } }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const base: CategoryCreatePayload = {
      title: v.title ?? '', description: v.description ?? '', shortDescription: v.shortDescription ?? '', isActive: !!v.isActive, image: this.images(), showOnHomepage: !!v.showOnHomepage,
    };
    const id = this.id();
    this.saving.set(true);
    // Same bodies as the legacy screens: create never carried a parent; update does.
    const req = id ? this.api.categoryRes.update(id, { ...base, parentId: v.parentId ?? null } as CategoryUpdatePayload) : this.api.categoryRes.create(base);
    req.subscribe({
      next: () => {
        this.saved = true;
        this.cache.invalidate();
        this.notify.success('Success', id ? 'Category updated successfully!' : 'Category created successfully!');
        void this.router.navigate(['/categories']);
      },
      error: (err) => { this.saving.set(false); this.notify.error('Error', err?.error?.message || (id ? 'Failed to update category' : 'Failed to create category')); },
    });
  }
}
