import { Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { NzNotificationModule, NzNotificationService } from 'ng-zorro-antd/notification';
import { Api } from '../../core/api/api';
import { SessionService } from '../../core/session.service';
import { FormPage } from '../../shared/form-page';

const passwordsMatch = (g: AbstractControl): ValidationErrors | null => {
  const a = g.get('newPassword')?.value;
  const b = g.get('confirmPassword')?.value;
  return a && b && a !== b ? { mismatch: true } : null;
};

@Component({
  selector: 'app-change-password',
  imports: [ReactiveFormsModule, NzNotificationModule, FormPage],
  template: `
    <app-form-page heading="Change password" subtitle="Use at least 8 characters. You stay signed in after changing it." backLink="/dashboard" backLabel="Command center" saveLabel="Update password" [saving]="saving()" (save)="submit()">
      <div [formGroup]="form" class="wrap">
        @if (serverError()) { <div class="alert" role="alert">{{ serverError() }}</div> }

        <label class="fld"><span class="lbl req">Current password</span>
          <input class="inp" [type]="show() ? 'text' : 'password'" formControlName="oldPassword" autocomplete="current-password" placeholder="Enter your current password" [class.bad]="bad('oldPassword')" />
          @if (bad('oldPassword')) { <em class="err">Current password is required</em> }</label>

        <label class="fld"><span class="lbl req">New password</span>
          <input class="inp" [type]="show() ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password" placeholder="Enter your new password" [class.bad]="bad('newPassword')" />
          @if (bad('newPassword')) { <em class="err">New password must be at least 8 characters</em> }</label>

        <label class="fld"><span class="lbl req">Confirm new password</span>
          <input class="inp" [type]="show() ? 'text' : 'password'" formControlName="confirmPassword" autocomplete="new-password" placeholder="Re-enter your new password" [class.bad]="bad('confirmPassword') || mismatch()" />
          @if (bad('confirmPassword')) { <em class="err">Please confirm your new password</em> }
          @else if (mismatch()) { <em class="err">Passwords do not match</em> }</label>

        <label class="show"><input type="checkbox" [checked]="show()" (change)="show.set(!show())" /> Show passwords</label>
      </div>
    </app-form-page>
  `,
  styles: `
    .wrap { max-width: 460px; } .alert { padding: 10px 12px; margin-bottom: 14px; border-radius: 10px; background: var(--bp-bad-soft); color: #8c2a24; }
    .show { display: inline-flex; gap: 8px; align-items: center; color: var(--bp-ink-2); font-size: 13px; cursor: pointer; }
  `,
})
export class ChangePassword {
  private readonly api = inject(Api);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly notify = inject(NzNotificationService);
  private readonly fb = inject(FormBuilder);

  protected readonly saving = signal(false);
  protected readonly show = signal(false);
  protected readonly serverError = signal('');

  protected readonly form = this.fb.nonNullable.group(
    { oldPassword: ['', Validators.required], newPassword: ['', [Validators.required, Validators.minLength(8)]], confirmPassword: ['', Validators.required] },
    { validators: passwordsMatch },
  );

  protected bad(name: string): boolean { const c = this.form.get(name); return !!c && c.invalid && (c.touched || c.dirty); }
  protected mismatch(): boolean { return this.form.hasError('mismatch') && !!this.form.get('confirmPassword')?.touched; }

  protected submit(): void {
    if (this.saving()) return;
    this.serverError.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    // The server finds the account by the email in the request body, so it must be present.
    const email = this.session.email();
    if (!email) return this.serverError.set('Your session has no email address. Please sign out and sign in again, then retry.');

    const { oldPassword, newPassword } = this.form.getRawValue();
    this.saving.set(true);
    this.api.changePassword(email, oldPassword, newPassword).subscribe({
      next: () => {
        this.saving.set(false);
        this.form.reset();
        this.notify.success('Success', 'Password changed successfully');
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.saving.set(false);
        this.serverError.set(err?.error?.message || 'Failed to change password');
      },
    });
  }
}
