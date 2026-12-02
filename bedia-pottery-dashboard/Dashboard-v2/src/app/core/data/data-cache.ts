import { Injectable, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

/** Runs at most `max` tasks at once so a busy screen can never flood the API. */
class Limiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  constructor(private readonly max: number) {}

  run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.active++;
        task()
          .then(resolve, reject)
          .finally(() => {
            this.active--;
            this.queue.shift()?.();
          });
      };
      if (this.active < this.max) start();
      else this.queue.push(start);
    });
  }
}

interface Entry {
  value: unknown;
  at: number;
  stale: boolean;
}

/**
 * Read-through cache for GET requests (the dashboard never caches writes).
 *
 * - Stale-while-revalidate: a cached value is emitted immediately, then a fresh one if it is stale or expired.
 * - Identical in-flight requests are shared.
 * - At most 4 requests run at once.
 * - `invalidate()` marks everything stale and bumps `version`, which live queries watch to re-fetch.
 */
@Injectable({ providedIn: 'root' })
export class DataCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly limiter = new Limiter(4);

  readonly version = signal(0);
  readonly lastUpdated = signal<number | null>(null);
  readonly pending = signal(0);

  get<T>(key: string, fetch: () => Observable<T>, ttlMs = 60_000): Observable<T> {
    return new Observable<T>((sub) => {
      const hit = this.entries.get(key);
      const fresh = !!hit && !hit.stale && Date.now() - hit.at < ttlMs;
      if (hit) sub.next(hit.value as T);
      if (fresh) {
        sub.complete();
        return undefined;
      }
      let live = true;
      this.load<T>(key, fetch).then(
        (v) => {
          if (live) {
            sub.next(v);
            sub.complete();
          }
        },
        (e) => live && sub.error(e),
      );
      return () => {
        live = false;
      };
    });
  }

  invalidate(): void {
    for (const e of this.entries.values()) e.stale = true;
    this.version.update((v) => v + 1);
  }

  private load<T>(key: string, fetch: () => Observable<T>): Promise<T> {
    let p = this.inflight.get(key) as Promise<T> | undefined;
    if (!p) {
      this.pending.update((n) => n + 1);
      p = this.limiter
        .run(() => firstValueFrom(fetch()))
        .then((v) => {
          this.entries.set(key, { value: v, at: Date.now(), stale: false });
          this.lastUpdated.set(Date.now());
          return v;
        })
        .finally(() => {
          this.inflight.delete(key);
          this.pending.update((n) => n - 1);
        });
      this.inflight.set(key, p);
    }
    return p;
  }
}
