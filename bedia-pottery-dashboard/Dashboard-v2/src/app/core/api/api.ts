import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, of, switchMap } from 'rxjs';
import { HttpEvent } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { CurrentUser } from '../session.service';
import { Resource } from './resource';
import { ApiResponse, BlockedTime, CategoryCreatePayload, CategoryDoc, CategoryUpdatePayload, Faq, FaqPayload, GoogleReview, OpeningHour, OpeningHourPayload, TermsDoc, TermsPayload, BlockedTimePayload, Booking, BookingDetail, BookingFilters, Category, ClayType, DailyCount, DashboardStats, Paged, TrackingStatus, Workshop, WorkshopPayload, RescheduleOptions, ReschedulePayload, RescheduleResult } from './models';

/**
 * The ONE place that talks to the backend. Each method maps 1:1 to a row of
 * Dashboard/API_CONTRACT.md. Do not add endpoints here that the legacy dashboard did not use.
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  // Content screens (each is the standard five-call resource) -----------------
  readonly categoryRes = new Resource<CategoryDoc, CategoryCreatePayload, 'categories', CategoryUpdatePayload>(this.http, this.base, 'category');
  readonly faqRes = new Resource<Faq, FaqPayload, 'faqs'>(this.http, this.base, 'faq');
  readonly termsRes = new Resource<TermsDoc, TermsPayload, 'termsAndConditions'>(this.http, this.base, 'terms-and-conditions');
  /** Reviews: list, status toggle (PUT {isActive}) and delete. Create is never used by the dashboard. */
  readonly reviewRes = new Resource<GoogleReview, never, 'googleReviews', { isActive: boolean }>(this.http, this.base, 'reviews');
  readonly openingHoursRes = new Resource<OpeningHour, OpeningHourPayload, 'openingHours'>(this.http, this.base, 'opening-hours');

  // Auth ----------------------------------------------------------------
  /** POST /auth/login → result is stored whole as `currentUser`. */
  login(email: string, password: string): Observable<ApiResponse<CurrentUser>> {
    return this.http.post<ApiResponse<CurrentUser>>(`${this.base}/auth/login`, { email, password });
  }

  // Dashboard -----------------------------------------------------------
  /** GET /dashboard/stats */
  dashboardStats(): Observable<ApiResponse<DashboardStats>> {
    return this.http.get<ApiResponse<DashboardStats>>(`${this.base}/dashboard/stats`);
  }

  /** GET /dashboard/chart/new-users */
  newUsersChart(): Observable<ApiResponse<DailyCount[]>> {
    return this.http.get<ApiResponse<DailyCount[]>>(`${this.base}/dashboard/chart/new-users`);
  }

  // Bookings ------------------------------------------------------------
  /** GET /workshop/bookings/all?page&limit&<filters> — undefined/empty filters are omitted, like the legacy client. */
  bookings(page: number, limit: number, filters: BookingFilters = {}): Observable<ApiResponse<Paged<Booking>>> {
    let params = new HttpParams().set('page', String(page)).set('limit', String(limit));
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<ApiResponse<Paged<Booking>>>(`${this.base}/workshop/bookings/all`, { params });
  }

  /** GET /workshop/workshop-booking/:id */
  booking(id: string): Observable<ApiResponse<BookingDetail>> {
    return this.http.get<ApiResponse<BookingDetail>>(`${this.base}/workshop/workshop-booking/${encodeURIComponent(id)}`);
  }

  // Item tracking: the four actions the legacy booking-detail page used, with the same bodies. Several email the customer.
  /** POST /workshop/bookings/:id/tracking/start  { itemCodes } — "Complete workshop": saves codes, emails the tracking link. */
  trackingStart(id: string, itemCodes: string[]): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/workshop/bookings/${encodeURIComponent(id)}/tracking/start`, { itemCodes });
  }

  /** POST /workshop/bookings/:id/tracking/item-codes  { itemCodes } */
  trackingItemCodes(id: string, itemCodes: string[]): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/workshop/bookings/${encodeURIComponent(id)}/tracking/item-codes`, { itemCodes });
  }

  /** POST /workshop/bookings/:id/tracking/status  { status, note? } — painting | delay | ready | collected | discarded. */
  trackingStatus(id: string, status: TrackingStatus, note?: string): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/workshop/bookings/${encodeURIComponent(id)}/tracking/status`, { status, note: note || undefined });
  }

  /** POST /workshop/bookings/:id/collected  {} — Air-Dry bookings only (nothing to track). */
  markCollected(id: string): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/workshop/bookings/${encodeURIComponent(id)}/collected`, {});
  }

  // Reviews & account ------------------------------------------------------
  /** POST /reviews/sync  {}: pulls the latest Google reviews into the studio's list. */
  syncReviews(): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/reviews/sync`, {});
  }

  /** PUT /auth/change-password  { email, oldPassword, newPassword }: the server looks the account up by `email`. */
  changePassword(email: string, oldPassword: string, newPassword: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.base}/auth/change-password`, { email, oldPassword, newPassword });
  }

  // Reschedule (admin only) ----------------------------------------------
  /** GET /workshop/bookings/:id/reschedule-options[?date=YYYY-MM-DD]: where the booking is now, and (with a date) every slot with a yes/no and why. */
  rescheduleOptions(id: string, date?: string): Observable<ApiResponse<RescheduleOptions>> {
    let params = new HttpParams();
    if (date) params = params.set('date', date);
    return this.http.get<ApiResponse<RescheduleOptions>>(`${this.base}/workshop/bookings/${encodeURIComponent(id)}/reschedule-options`, { params });
  }

  /** POST /workshop/bookings/:id/reschedule: moves a paid booking; the old time reopens on the website at once. */
  reschedule(id: string, payload: ReschedulePayload): Observable<ApiResponse<RescheduleResult>> {
    return this.http.post<ApiResponse<RescheduleResult>>(`${this.base}/workshop/bookings/${encodeURIComponent(id)}/reschedule`, payload);
  }

  // Block slots ----------------------------------------------------------
  /** GET /studio/blocked-times?from=YYYY-MM-DD&to=YYYY-MM-DD */
  blockedTimes(from: string, to: string): Observable<ApiResponse<BlockedTime[]>> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<ApiResponse<BlockedTime[]>>(`${this.base}/studio/blocked-times`, { params });
  }

  /** POST /studio/blocked-times */
  addBlockedTime(payload: BlockedTimePayload): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/studio/blocked-times`, payload);
  }

  /** DELETE /studio/blocked-times/:id ("Unblock": that time becomes bookable again). */
  deleteBlockedTime(id: string): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.base}/studio/blocked-times/${encodeURIComponent(id)}`);
  }

  // Workshops ------------------------------------------------------------
  /** GET /workshop/adminAll?page&limit&search */
  workshops(page: number, limit: number, search?: string): Observable<ApiResponse<{ workshops: Workshop[]; totalCount: number }>> {
    let params = new HttpParams().set('page', String(page)).set('limit', String(limit));
    if (search) params = params.set('search', search);
    return this.http.get<ApiResponse<{ workshops: Workshop[]; totalCount: number }>>(`${this.base}/workshop/adminAll`, { params });
  }

  /** GET /workshop/:id */
  workshop(id: string): Observable<ApiResponse<Workshop>> {
    return this.http.get<ApiResponse<Workshop>>(`${this.base}/workshop/${encodeURIComponent(id)}`);
  }

  /** POST /workshop */
  createWorkshop(payload: WorkshopPayload): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.base}/workshop`, payload);
  }

  /** PUT /workshop/:id */
  updateWorkshop(id: string, payload: WorkshopPayload): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.base}/workshop/${encodeURIComponent(id)}`, payload);
  }

  /** DELETE /workshop/:id */
  deleteWorkshop(id: string): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.base}/workshop/${encodeURIComponent(id)}`);
  }

  /** GET /category/all: active categories for the workshop form. */
  categories(): Observable<ApiResponse<{ categories: Category[] }>> {
    return this.http.get<ApiResponse<{ categories: Category[] }>>(`${this.base}/category/all`);
  }

  /** GET /clay-type/all */
  clayTypes(): Observable<ApiResponse<{ clayTypes: ClayType[] }>> {
    return this.http.get<ApiResponse<{ clayTypes: ClayType[] }>>(`${this.base}/clay-type/all`);
  }

  /** POST /upload?location=<folder>&watermark=<bool>  multipart field "files" → result: string[] of stored URLs. Emits progress events. */
  upload(files: File[], location: string, watermark = false): Observable<HttpEvent<ApiResponse<string[]>>> {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    return this.http.post<ApiResponse<string[]>>(`${this.base}/upload?location=${encodeURIComponent(location)}&watermark=${watermark}`, form, {
      reportProgress: true,
      observe: 'events',
    });
  }

  /** How many bookings match: the same list request with limit=1, reading `totalCount`. Cheap and conflict-free. */
  bookingCount(filters: BookingFilters = {}): Observable<number> {
    return this.bookings(1, 1, filters).pipe(map((r) => r.result.totalCount));
  }

  /**
   * Every booking matching the filters, fetched page by page. Keeps paging until it has `totalCount` rows,
   * so it still works if the server caps `limit` below `pageSize`. `maxPages` bounds the work.
   */
  allBookings(filters: BookingFilters = {}, pageSize = 100, maxPages = 10): Observable<Booking[]> {
    const step = (page: number, acc: Booking[]): Observable<Booking[]> =>
      this.bookings(page, pageSize, filters).pipe(
        switchMap((res) => {
          const all = [...acc, ...res.result.data];
          const done = res.result.data.length === 0 || all.length >= res.result.totalCount || page >= maxPages;
          return done ? of(all) : step(page + 1, all);
        }),
      );
    return step(1, []);
  }
}
