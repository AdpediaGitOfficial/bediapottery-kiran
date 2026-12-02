import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { finalize } from 'rxjs';
import { Api } from '../../core/api/api';
import { SessionService } from '../../core/session.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, NzIconModule],
  template: `
    <main class="page">
      <section class="hero" aria-hidden="true">
        <div class="hero-in">
          <img class="logo" src="brand/logo-white.svg" alt="" />
          <div class="hero-copy">
            <h2>Run the studio,<br />not the spreadsheet.</h2>
            <p>Bookings, workshops and customer content — in one calm place.</p>
          </div>
        </div>
      </section>

      <section class="panel">
        <form class="card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <h1>Welcome back</h1>
          <p class="sub">Sign in to the Bedia Pottery admin.</p>

          @if (error()) {
            <div class="alert" role="alert"><span nz-icon nzType="close-circle" nzTheme="fill"></span>{{ error() }}</div>
          }

          <label for="email">Email</label>
          <div class="field" [class.invalid]="invalid('email')">
            <span nz-icon nzType="mail" nzTheme="outline"></span>
            <input id="email" type="email" formControlName="email" autocomplete="username" placeholder="you@bediapottery.ae" />
          </div>
          @if (invalid('email')) { <small class="err">Enter a valid email address.</small> }

          <label for="password">Password</label>
          <div class="field" [class.invalid]="invalid('password')">
            <span nz-icon nzType="lock" nzTheme="outline"></span>
            <input id="password" [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" placeholder="Your password" />
            <button type="button" class="eye" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
              <span nz-icon [nzType]="show() ? 'eye-invisible' : 'eye'" nzTheme="outline"></span>
            </button>
          </div>
          @if (invalid('password')) { <small class="err">Enter your password.</small> }

          <button class="submit" type="submit" [disabled]="loading()">{{ loading() ? 'Signing in…' : 'Sign in' }}</button>
        </form>
      </section>
    </main>
  `,
  styles: `
    .page { min-height: 100vh; display: grid; grid-template-columns: 1.05fr 1fr; }
    .hero { background: radial-gradient(1200px 640px at 8% 0%, #0f6155 0%, #08463d 48%, #042b25 100%); color: #fff; display: grid; align-content: space-between; padding: 56px; }
    .hero-in { max-width: 460px; display: contents; }
    .logo { width: min(100%, 420px); height: auto; display: block; }
    .hero-copy { max-width: 460px; }
    h2 { color: #fff; font-size: 38px; line-height: 1.12; font-weight: 650; }
    .hero p { color: rgba(255,255,255,.82); font-size: 16px; margin-top: 14px; }
    .panel { display: grid; place-items: center; padding: 32px; background: var(--bp-bg); }
    .card { width: 100%; max-width: 400px; display: grid; }
    h1 { font-size: 28px; font-weight: 650; }
    .sub { color: var(--bp-muted); margin: 6px 0 26px; }
    label { font-weight: 550; margin: 14px 0 6px; font-size: 13px; }
    .field { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 12px; background: var(--bp-surface); border: 1px solid var(--bp-line-strong); border-radius: 10px; color: var(--bp-muted); transition: border-color .15s, box-shadow .15s; }
    .field:focus-within { border-color: var(--bp-brand); box-shadow: 0 0 0 3px rgba(8,70,61,.16); }
    .field.invalid { border-color: var(--bp-bad); }
    input { flex: 1; border: 0; outline: 0; background: none; font: inherit; color: var(--bp-ink); min-width: 0; }
    .eye { border: 0; background: none; color: var(--bp-muted); cursor: pointer; padding: 4px; }
    .err { color: var(--bp-bad); margin-top: 4px; }
    .alert { display: flex; gap: 8px; align-items: center; padding: 10px 12px; margin-bottom: 4px; border-radius: 10px; background: var(--bp-bad-soft); color: var(--bp-bad); }
    .submit { margin-top: 24px; height: 46px; border: 0; border-radius: 10px; background: var(--bp-brand); color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
    .submit:hover:not(:disabled) { background: var(--bp-brand-strong); }
    .submit:disabled { opacity: .65; cursor: progress; }
    @media (max-width: 860px) { .page { grid-template-columns: 1fr; } .hero { display: none; } }
  `,
})
export class Login {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(Api);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly show = signal(false);
  private submitted = false;

  protected readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  constructor() {
    if (this.session.isAdmin()) void this.router.navigateByUrl('/dashboard');
  }

  protected invalid(name: 'email' | 'password'): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted);
  }

  protected submit(): void {
    this.submitted = true;
    this.error.set('');
    if (this.form.invalid) return this.form.markAllAsTouched();

    this.loading.set(true);
    const { email, password } = this.form.getRawValue();
    this.api
      .login(email.trim(), password)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (res) => {
          if (!res.success || !res.result?.token) return this.error.set('Sign-in failed. Please try again.');
          this.session.set(res.result);
          if (!this.session.isAdmin()) {
            this.session.clear();
            return this.error.set('This account does not have admin access.');
          }
          const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
          void this.router.navigateByUrl(returnUrl && returnUrl.startsWith('/') ? returnUrl : '/dashboard');
        },
        error: (err: HttpErrorResponse) =>
          this.error.set(err.status === 0 ? 'Cannot reach the server.' : err.error?.message || 'Incorrect email or password.'),
      });
  }
}
