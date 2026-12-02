import { CanDeactivateFn } from '@angular/router';

/** A screen that holds work worth warning about before the admin navigates away. */
export interface HasUnsavedChanges {
  canLeave(): boolean;
  unsavedChangesMessage?(): string;
}

/** Blocks leaving a form that still holds unsaved input (these long forms are easy to lose to a mis-click). */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) => {
  if (!component || typeof component.canLeave !== 'function' || component.canLeave()) return true;
  return confirm(component.unsavedChangesMessage?.() ?? 'You have unsaved changes on this page. Leave and discard them?');
};
