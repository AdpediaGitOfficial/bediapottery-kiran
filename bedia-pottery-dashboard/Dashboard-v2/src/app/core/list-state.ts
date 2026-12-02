import { DestroyRef, Signal, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, catchError, combineLatest, debounceTime, map, Observable, of, switchMap, tap } from 'rxjs';
import { DataCache } from './data/data-cache';

export interface ListQuery { page: number; search: string; filter: string }

/**
 * URL-driven server-paged list: `?search=&page=&<filterParam>=` is the single source of truth, so a view can be bookmarked,
 * and it reloads quietly when the global refresh button / auto-refresh fires. Call from an injection context (a field initialiser).
 */
export function listState<T>(cfg: { pageSize?: number; filterParam?: string; fetch: (q: ListQuery) => Observable<{ items: T[]; total: number }> }) {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const cache = inject(DataCache);
  const destroy = inject(DestroyRef);
  const pageSize = cfg.pageSize ?? 10;

  const params = toSignal(route.queryParamMap, { requireSync: true });
  const page: Signal<number> = computed(() => Math.max(1, Number(params().get('page')) || 1));
  const search = computed(() => params().get('search') ?? '');
  const filter = computed(() => (cfg.filterParam ? (params().get(cfg.filterParam) ?? '') : ''));
  const searchText = signal(params().get('search') ?? '');

  const rows = signal<T[]>([]);
  const total = signal(0);
  const loading = signal(true);
  const failed = signal(false);
  const typing$ = new Subject<string>();

  const go = (queryParams: Record<string, string | number | undefined>) =>
    void router.navigate([], { relativeTo: route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });

  combineLatest([toObservable(page), toObservable(search), toObservable(filter), toObservable(cache.version)])
    .pipe(
      tap(() => loading.set(true)),
      switchMap(([p, s, f]) => cfg.fetch({ page: p, search: s, filter: f }).pipe(map((r) => r as { items: T[]; total: number } | null), catchError(() => of(null)))),
      takeUntilDestroyed(destroy),
    )
    .subscribe((r) => {
      failed.set(!r);
      rows.set(r?.items ?? []);
      total.set(r?.total ?? 0);
      loading.set(false);
    });

  typing$.pipe(debounceTime(350), takeUntilDestroyed(destroy)).subscribe((v) => go({ search: v.trim() || undefined, page: undefined }));

  return {
    pageSize, page, search, filter, searchText, rows, total, loading, failed,
    onSearch(v: string) { searchText.set(v ?? ''); typing$.next(v ?? ''); },
    onFilter(v: string | null) { if (cfg.filterParam) go({ [cfg.filterParam]: v || undefined, page: undefined }); },
    onPage(p: number) { if (p !== page()) go({ page: p > 1 ? p : undefined }); },
    /** After a delete: step back a page if the last row of a later page is gone, otherwise reload. */
    afterDelete() { if (rows().length === 1 && page() > 1) go({ page: page() - 1 > 1 ? page() - 1 : undefined }); else cache.invalidate(); },
  };
}
