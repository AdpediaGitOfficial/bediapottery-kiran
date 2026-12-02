import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionService } from './session.service';

/** Client-side convenience only: the server is the real authority on every request. */
export const authGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  if (session.isAdmin()) return true;
  session.clear();
  return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
