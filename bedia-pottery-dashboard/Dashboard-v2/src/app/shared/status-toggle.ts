import { Component, forwardRef, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

/** Active / Inactive segmented control that works with reactive forms (`formControlName`). */
@Component({
  selector: 'app-status-toggle',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => StatusToggle), multi: true }],
  template: `
    <div class="seg" role="radiogroup" aria-label="Status">
      <button type="button" role="radio" [attr.aria-checked]="value() === true" [class.on]="value() === true" [disabled]="disabled()" (click)="set(true)">Active</button>
      <button type="button" role="radio" [attr.aria-checked]="value() === false" [class.on]="value() === false" [disabled]="disabled()" (click)="set(false)">Inactive</button>
    </div>
  `,
  styles: `
    .seg { display: inline-flex; border: 1px solid var(--bp-line-strong); border-radius: 9px; overflow: hidden; }
    button { border: 0; background: #fff; padding: 8px 18px; cursor: pointer; font: inherit; color: var(--bp-ink-2); } button.on { background: var(--bp-brand); color: #fff; } button:disabled { opacity: .6; cursor: not-allowed; }
  `,
})
export class StatusToggle implements ControlValueAccessor {
  protected readonly value = signal<boolean | null>(null);
  protected readonly disabled = signal(false);
  private onChange: (v: boolean) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(v: boolean | null): void { this.value.set(v); }
  registerOnChange(fn: (v: boolean) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(d: boolean): void { this.disabled.set(d); }

  protected set(v: boolean): void { this.value.set(v); this.onChange(v); this.onTouched(); }
}
