import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiResponse } from './models';

export type ListResult<K extends string, T> = Record<K, T[]> & { totalCount: number };

/**
 * The five calls every simple content screen uses, for one path prefix:
 *   GET    <prefix>/adminAll?page&limit&…   → { <listKey>: T[], totalCount }
 *   GET    <prefix>/:id
 *   POST   <prefix>
 *   PUT    <prefix>/:id
 *   DELETE <prefix>/:id
 * Each instance maps 1:1 to rows of Dashboard/API_CONTRACT.md.
 */
export class Resource<T, CreateBody, ListKey extends string, UpdateBody = CreateBody> {
  constructor(private readonly http: HttpClient, private readonly base: string, private readonly path: string) {}

  private url(suffix = ''): string { return `${this.base}/${this.path}${suffix}`; }

  list(page: number, limit: number, params: Record<string, string | undefined> = {}): Observable<ApiResponse<ListResult<ListKey, T>>> {
    let p = new HttpParams().set('page', String(page)).set('limit', String(limit));
    for (const [k, v] of Object.entries(params)) if (v) p = p.set(k, v);
    return this.http.get<ApiResponse<ListResult<ListKey, T>>>(this.url('/adminAll'), { params: p });
  }
  get(id: string): Observable<ApiResponse<T>> { return this.http.get<ApiResponse<T>>(this.url(`/${encodeURIComponent(id)}`)); }
  create(body: CreateBody): Observable<ApiResponse<unknown>> { return this.http.post<ApiResponse<unknown>>(this.url(), body); }
  update(id: string, body: UpdateBody): Observable<ApiResponse<unknown>> { return this.http.put<ApiResponse<unknown>>(this.url(`/${encodeURIComponent(id)}`), body); }
  remove(id: string): Observable<ApiResponse<unknown>> { return this.http.delete<ApiResponse<unknown>>(this.url(`/${encodeURIComponent(id)}`)); }
}
