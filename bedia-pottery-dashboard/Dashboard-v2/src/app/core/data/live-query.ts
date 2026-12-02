import { Signal, inject } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, catchError, map, of, scan, startWith, switchMap } from 'rxjs';
import { DataCache } from './data-cache';

export type Load<T> =
  | { state: 'loading' }
  | { state: 'error' }
  /** `stale` = a refresh failed and the last good value is still shown. */
  | { state: 'ready'; value: T; stale: boolean };

/**
 * A signal that loads `fetch()` through the cache and quietly re-loads whenever the cache is invalidated
 * (manual refresh, 60 s auto-refresh). Call from an injection context (a field initialiser).
 */
export function liveQuery<T>(key: string, fetch: () => Observable<T>, ttlMs = 60_000): Signal<Load<T>> {
  const cache = inject(DataCache);
  const initial: Load<T> = { state: 'loading' };

  const stream = toObservable(cache.version).pipe(
    switchMap(() =>
      cache.get(key, fetch, ttlMs).pipe(
        map((value): Load<T> => ({ state: 'ready', value, stale: false })),
        catchError(() => of<Load<T>>({ state: 'error' })),
      ),
    ),
    // A failed refresh must not wipe good data off the screen.
    scan((prev: Load<T>, next: Load<T>): Load<T> => (next.state === 'error' && prev.state === 'ready' ? { ...prev, stale: true } : next), initial),
    startWith(initial),
  );

  return toSignal(stream, { initialValue: initial });
}

export const valueOf = <T>(l: Load<T>): T | null => (l.state === 'ready' ? l.value : null);
