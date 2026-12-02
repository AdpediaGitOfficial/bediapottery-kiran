# Enterprise admin dashboard: plan

Mock: `docs/mockups/index.html` (static; run `python3 -m http.server 4310` from `Dashboard-v2/`, open `/docs/mockups/index.html`).
Rule that governs everything: **frozen API contract** (`../Dashboard/API_CONTRACT.md`). Frontend-only. Nothing here changes the backend.

## 1. Goal
Run the studio from one screen: see what needs attention today, act on it in one or two clicks, and understand the business without a spreadsheet.

## 2. Findings from the real data (aggregates only, 2026-12-01 dump)
| Fact | Design consequence |
|---|---|
| 303 live bookings, AED 175,906 paid, average order AED 659 | Small data: browser-side aggregation is safe |
| 36 bookings (12%) stuck in "pending payment", only 2 with an expired hold | "Needs attention" strip; one-click view + bulk clean-up |
| Oct 162 bookings → Nov 86 (−47%), but average order +25% | Period comparison on every KPI |
| Sat+Sun = 45% of sessions, Mon = 5%, median lead time 1 day | Schedule view and "quiet day" nudges |
| 17 group bookings of 12+ people are the biggest tickets | Group-size insight, capacity on schedule |
| 4% repeat customers (11 of 253) | Retention insight |
| Option titles contain duplicates ("Air-Dry Clay" vs "Air-Dry Clay ") | Normalise (trim, case) before grouping |
| Only 5 of 392 bookings use clay tracking so far | Pipeline board is new; keep it simple |
| Admin role value is `admin` | Never gate UI on `administrator` |

## 3. Where data comes from (no new endpoints)
- **API**: used directly (bookings list/detail, tracking actions, blocked-times, reviews, workshops, dashboard stats).
- **API+**: computed in the browser from existing endpoints. Key trick: **a count is a list request with `limit=1`; read `totalCount`.** Every saved-view tab, alert and badge is one tiny GET with the filters the legacy list already sends (`bookingStatus`, `paymentStatus`, `trackingStatus`, `startDate`, `endDate`, `search`).
- **NEW** (needs backend, optional, never required): audit trail, payment-method split, cohort retention, automatic reminders.

Data layer rules: one `Api` class; a cache with stale-while-revalidate (60 s); max 4 requests in flight; 60 s polling only while the tab is visible; analytics window defaults to the last 90 days and pages with `limit=100`.

## 4. Feature backlog (priority order)
| # | Feature | Source | Clicks saved |
|---|---|---|---|
| P0 | Data layer: cache, count helper, URL-synced filters, auto-refresh | API+ | n/a |
| P0 | Command palette (⌘K): jump to a booking, view or action | API | 4 → 1 |
| P0 | Command center: attention strip, KPIs with comparison, today board, next 7 days | API+ | 4 → 1 per alert |
| P1 | Bookings 2.0: saved-view tabs with live counts, row quick actions (call, WhatsApp, email), booking drawer, bulk select | API | open page → drawer |
| P1 | Booking detail and tracking actions (port from legacy `booking-detail`) | API | same calls |
| P1 | Schedule: week grid with seats sold and blocked times; click an empty slot to block | API+ | ~6 → 2 |
| P2 | Pottery pipeline board; drag a card to change its tracking status | API | 3 → 1 drag |
| P2 | Insights: weekday × slot heatmap, monthly revenue, group size, lead time, repeat rate, plain-English callouts | API+ | n/a |
| P2 | Print today's run sheet; client-side CSV export of any filtered list | API+ | n/a |
| P3 | Remaining legacy screens redesigned: Workshops (autosave draft, duplicate), Categories, FAQs, Terms, Reviews, Opening hours, Change password | API | n/a |
| P3 | Dark mode, keyboard shortcuts, mobile layouts | n/a | n/a |

## 5. Phases (one developer, rough)
A foundation 3 d → B command center 3 d → C bookings 2.0 and detail 4 d → D schedule and pipeline 4 d → E insights 3 d. Legacy screen ports run in parallel, about 8–10 d. Every phase ships behind the existing "Soon" placeholder routes and is verified against the mock API before touching staging.

## 5b. Status
**ALL LEGACY SCREENS NOW PORTED (simpler version complete).** Reviews: list with paging in the URL, Google sync (POST /reviews/sync {}), hide/show toggle (PUT /reviews/:id {isActive}), delete with confirm, avatar fallback to an initial. Change password: PUT /auth/change-password {email, oldPassword, newPassword}; the email is the stored login's, falling back to the token's; client rules (8+ characters, confirmation must match) and server errors shown inline. Intentionally not ported: Gallery, Packages, Payments, user list/upcoming/expired (legacy leftovers). Next, after client approval: the parity pass (see memory/mock).

**Content screens done (Categories, FAQs, Terms & conditions, Opening hours):** URL-driven lists (search/filter/page in the address), read-only side panel on row click (categories, FAQs, terms), create/edit forms with the legacy payloads, delete with confirm and the server's error message shown (e.g. a category still used by workshops). Shared pieces: `core/api/resource.ts` (standard 5-call resource), `core/list-state.ts`, `shared/form-page.ts`, `shared/status-toggle.ts`, `shared/row-actions.ts`, `shared/record-drawer.ts`, `shared/confirm-delete.ts`. Notes: category create never sends `parentId` (legacy behaviour), so Parent is offered on edit only; opening-hours times use the zero-padded "09:30 AM" format (workshops use "9:30 AM"); FAQ category is the category slug or "general"; terms content is a plain text area holding HTML (legacy's rich-text editor was already commented out).

**Block slots done:** custom month calendar (blocked days marked, past days disabled), preset slots and All slots, from/to pickers (15-minute steps), five fixed reasons, the legacy client-side checks and messages (end after start, no overlap, no second all-slots block), Unblock with confirm, plus an "Upcoming blocks" list. Same requests as legacy: GET `/studio/blocked-times?from&to` (previous month start to month-after-next end), POST `{date, startTime, endTime, reason}` or `{date, allSlots: true, reason}`, DELETE `/studio/blocked-times/:id`. The Command center counts refresh after a change.

**Workshops done (Phase C+):** list (search, pagination in the URL, delete with confirm), detail view, and the four-step create/edit form (Basics, Media, Pricing, Schedule) with the legacy payload, validation problem list, upload rules (4 MB images, 50 MB video), clay-type title auto-fill, homepage toggle rule, unsaved-changes guard. Edit round-trip verified: saving with only a title change leaves every other field identical. Improvement over legacy with the same payload: closure dates can now be ADDED (legacy could only remove). Not ported: nothing from legacy; the old `workshop-edit` component was dead code (routes used the add form).

**Phase C done (simpler version, ready for client review):** booking drawer (opens from a row or ⌘K; `?open=<id>` in the URL), saved-view tabs with live counts (All, Today, Next 7 days, Needs payment, Ready to collect, Delayed), row quick actions (call, WhatsApp, email), and the legacy tracking actions ported with the same bodies and confirm dialogs (complete workshop and send link, save item codes, painting, delayed with note, ready, collected, discard, Air-Dry collected, copy tracking link). Not included by decision: removing or changing unpaid bookings (view-only), bulk select. The home page stays the simpler Phase A version; the richer "mock parity" home is the NEXT phase, after client approval.

**Phase A done** (data layer, URL-synced filters, Command center with the four alerts, ⌘K palette, live refresh). Phases B–E pending. Deviations from the mock: today's board shows guests per slot (no seat capacity yet); the gift alert scans all bookings because the list has no gift filter.

## 6. Verify on the real API before building (needs an admin login; read-only)
1. Does `GET /workshop/bookings/all?limit=100` (and 500) work, and how fast?
2. Does `search` match phone numbers, or only booking number and name?
3. Does each booking include `giftValidity`, `holdExpiresAt` and `tracking.history`?
4. Does `GET /workshop/adminAll` include slot `capacity` (12 and 25 seen in the data)?
5. Exact bodies for `tracking/start`, `tracking/status`, `tracking/item-codes`, `collected` (copy from `legacy-src/.../booking-detail`).
6. Do `/dashboard/chart/new-users` and `/reviews/adminAll` return what the legacy screens read?
7. **Do `startDate`/`endDate` filter by session date (`bookingDate`) or by creation date?** The Command center's Today board, Next 7 days and 30-day comparisons assume session date. If it is creation date, those three widgets need to filter client-side over a wider fetch.

## 7. Safety and quality gates
- No new endpoints, no changed payloads; each API call maps to a row in `API_CONTRACT.md`.
- Dev builds cannot write to the production API (interceptor guard).
- Destructive actions keep the legacy rules (confirmed, collected and tracked bookings are never removable) and always ask first.
- Brand: `--bp-brand` tokens and official logo only (see memory: brand guidelines).
- Each screen has loading, empty and error states, keyboard access and AA contrast.

## 8. Decisions needed from the owner
- Which alerts matter most (unpaid, ready to collect, delayed, gift expiry, quiet days)?
- DECIDED (2026-12-01): unpaid bookings are **view-only first**. The "Needs payment" alert and saved view only list and filter; no removal or status change from the new screens. The legacy delete flow (with its existing safety rules) stays the only way to remove bookings until the owner asks otherwise. In the Bookings mock, the bulk bar's "Remove" button is therefore out of phase 1.
- Who else will use the dashboard (one admin today)? Roles would need a backend change and stay out of scope.
