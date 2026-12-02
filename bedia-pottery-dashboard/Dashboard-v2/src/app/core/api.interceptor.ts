import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { SessionService } from './session.service';

const PRODUCTION_API_HOST = 'api.bediapottery.ae';

/**
 * - Adds `Authorization: Bearer <token>` exactly like the legacy dashboard.
 * - Sends credentials on writes (the legacy dashboard did for create/update/login).
 * - SAFETY: a non-production build can never write to the production API, even if misconfigured.
 * - A 401 from any call other than login ends the session.
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiUrl)) return next(req);

  const session = inject(SessionService);
  const router = inject(Router);
  const isRead = req.method === 'GET' || req.method === 'HEAD';

  if (!environment.production && !isRead && new URL(req.url).host === PRODUCTION_API_HOST) {
    return throwError(
      () => new HttpErrorResponse({ status: 0, url: req.url, error: { message: 'Blocked: development builds cannot write to the production API.' } }),
    );
  }

  const token = session.token();
  const cloned = req.clone({
    setHeaders: token ? { Authorization: `Bearer ${token}` } : {},
    withCredentials: !isRead,
  });

  return next(cloned).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !req.url.endsWith('/auth/login')) {
        session.clear();
        void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
      }
      return throwError(() => err);
    }),
  );
};
