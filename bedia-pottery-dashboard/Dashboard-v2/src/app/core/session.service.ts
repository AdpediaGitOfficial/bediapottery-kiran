import { Injectable, computed, signal } from '@angular/core';

/**
 * The session is stored under the SAME key and with the SAME shape as the legacy dashboard
 * (`localStorage.currentUser` = the `result` of POST /auth/login), so both dashboards can share a login.
 */
export interface CurrentUser {
  token: string;
  role?: string;
  user?: { name?: string; email?: string; role?: string };
  [key: string]: unknown;
}

const STORAGE_KEY = 'currentUser';
// The live data has a single admin role value: 'admin'. 'administrator' is tolerated for forward-compat.
const ADMIN_ROLES = ['admin', 'administrator'];

function readStored(): CurrentUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as CurrentUser) : null;
    return parsed && typeof parsed.token === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function decodeJwt(token: string): { exp?: number; role?: string; email?: string } {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload));
  } catch {
    return {};
  }
}

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly current = signal<CurrentUser | null>(readStored());

  readonly user = this.current.asReadonly();
  readonly token = computed(() => this.current()?.token ?? null);

  readonly role = computed(() => {
    const u = this.current();
    if (!u) return null;
    return u.role ?? u.user?.role ?? decodeJwt(u.token).role ?? null;
  });

  readonly isAdmin = computed(() => {
    const u = this.current();
    if (!u) return false;
    const exp = decodeJwt(u.token).exp;
    if (exp && exp * 1000 < Date.now()) return false;
    return ADMIN_ROLES.includes((this.role() ?? '').toLowerCase());
  });

  readonly displayName = computed(() => {
    const u = this.current();
    return u?.user?.name || u?.user?.email || (u ? decodeJwt(u.token).email : '') || 'Admin';
  });

  readonly email = computed(() => {
    const u = this.current();
    return u?.user?.email || (u ? decodeJwt(u.token).email : '') || '';
  });

  set(user: CurrentUser): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    this.current.set(user);
  }

  clear(): void {
    localStorage.removeItem(STORAGE_KEY);
    this.current.set(null);
  }
}
