#!/usr/bin/env node
/**
 * READ-ONLY check of the LIVE Bedia API, for the things the new dashboard assumes but could not verify.
 *
 *   node scripts/live-api-check.mjs
 *
 * - Signs in with the same call as the dashboard login (POST /auth/login). That is the ONLY non-GET request.
 *   Type your admin email and password when asked (the password is not shown). Nothing is stored.
 *   To skip the login, set BEDIA_TOKEN to a token you already have: BEDIA_TOKEN=... node scripts/live-api-check.mjs
 * - Everything else is a GET, sequential, ~0.15 s apart (about 100 requests in total). Nothing is created, changed or deleted.
 * - The output contains ONLY counts, yes/no results, field NAMES and value TYPES. No customer names, emails, phone numbers,
 *   booking numbers or ids are printed or saved. It is safe to share. The same result is saved to scripts/live-api-report.json.
 */
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const API = process.env.BEDIA_API || 'https://api.bediapottery.ae';
const REPORT = new URL('./live-api-report.json', import.meta.url);
const report = { checkedAt: new Date().toISOString(), api: API, checks: {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (v) => (typeof v === 'string' ? v.slice(0, 10) : null);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const keysOf = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).sort() : []);

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
    }
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
  });
}

async function login() {
  if (process.env.BEDIA_TOKEN) return process.env.BEDIA_TOKEN.trim();
  const email = await ask('Admin email: ');
  const password = await ask('Password (hidden): ', true);
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const j = await res.json().catch(() => ({}));
  const token = j?.result?.token;
  if (!res.ok || !token) throw new Error(`Login failed (HTTP ${res.status}).`);
  report.loginResultKeys = keysOf(j.result);
  return token;
}

let TOKEN = '';
/** The only request helper: GET with the bearer token. */
async function get(path) {
  await sleep(150);
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
const list = (path) => get(path).then((r) => ({ ...r, data: r.json?.result?.data ?? [], total: r.json?.result?.totalCount }));
const count = async (qs) => { const r = await list(`/workshop/bookings/all?page=1&limit=1&${qs}`); return r.status === 200 ? (r.total ?? null) : `HTTP ${r.status}`; };

function show(title, obj) {
  report.checks[title] = obj;
  console.log(`\n== ${title}`);
  console.log(JSON.stringify(obj, null, 2));
}

async function main() {
  TOKEN = await login();
  console.log('\nSigned in. Running read-only checks…');

  // A. Shape of the bookings list and what the new UI reads from it.
  const first = await list('/workshop/bookings/all?page=1&limit=10');
  const items = first.data;
  const sample = items[0] ?? {};
  show('A. bookings list shape', {
    http: first.status,
    resultKeys: keysOf(first.json?.result),
    totalCount: first.total,
    itemsReturnedForLimit10: items.length,
    itemKeys: keysOf(sample),
    workshopIdType: typeOf(sample.workshopId) + (sample.workshopId && typeof sample.workshopId === 'object' ? ` with keys ${keysOf(sample.workshopId).join(',')}` : ''),
    customerKeys: keysOf(sample.customer),
    hasIsDeletedField: 'isDeleted' in sample,
    hasCreatedAt: typeof sample.createdAt === 'string',
    hasGrandTotal: typeof sample.grandTotal,
    trackingKeys: keysOf(sample.tracking),
  });

  // B. Is a page size above 10 honoured?
  const big = await list('/workshop/bookings/all?page=1&limit=100');
  show('B. limit=100 honoured', { http: big.status, returned: big.data.length, expected: Math.min(100, big.total ?? 0), ok: big.data.length === Math.min(100, big.total ?? 0) });

  // C/D/E. Payment and booking status, alone and crossed.
  const pay = ['pending', 'paid', 'failed', 'refunded'];
  const book = ['pending', 'confirmed', 'cancelled', 'completed', 'collected'];
  const total = await count('');
  const byPay = {}; for (const p of pay) byPay[p] = await count(`paymentStatus=${p}`);
  const byBook = {}; for (const b of book) byBook[b] = await count(`bookingStatus=${b}`);
  const sumPay = Object.values(byPay).reduce((a, v) => a + (typeof v === 'number' ? v : 0), 0);
  show('C. payment status counts', { total, ...byPay, sumOfFour: sumPay, allCovered: sumPay === total });
  show('D. booking status counts', byBook);
  const matrix = {};
  for (const p of pay) for (const b of book) { const c = await count(`paymentStatus=${p}&bookingStatus=${b}`); if (c) matrix[`${p} + ${b}`] = c; }
  show('E. payment x booking status (only non-zero)', matrix);

  // F. Search by booking number, email and phone (values are taken from a real row but never printed).
  const row = items.find((b) => b.customer?.email && b.customer?.phone) ?? sample;
  const found = async (term) => { if (!term) return 'no sample value'; const r = await list(`/workshop/bookings/all?page=1&limit=10&search=${encodeURIComponent(term)}`); return r.status === 200 ? r.data.some((b) => b._id === row._id) : `HTTP ${r.status}`; };
  const digits = String(row.customer?.phone ?? '').replace(/\D/g, '');
  show('F. search finds the booking by', {
    bookingNumber: await found(row.bookingNumber),
    fullEmail: await found(row.customer?.email),
    phoneDigitsLast8: await found(digits.slice(-8)),
    fullPhoneAsStored: await found(row.customer?.phone),
    customerFirstName: await found(row.customer?.firstName),
  });

  // G. Do startDate / endDate filter by SESSION date or by CREATION date?
  const dated = (big.data.length ? big.data : items).find((b) => b.bookingDate && b.createdAt && day(b.bookingDate) !== day(b.createdAt));
  if (dated) {
    const d = day(dated.bookingDate);
    const bySession = await list(`/workshop/bookings/all?page=1&limit=100&startDate=${d}&endDate=${d}`);
    const allMatchSession = bySession.data.length > 0 && bySession.data.every((b) => day(b.bookingDate) === d);
    const includesTarget = bySession.data.some((b) => b._id === dated._id);
    const c = day(dated.createdAt);
    const byCreated = await list(`/workshop/bookings/all?page=1&limit=100&startDate=${c}&endDate=${c}`);
    const created = byCreated.data.length === 0 ? null : byCreated.data.every((b) => day(b.createdAt) === c);
    show('G. date filter meaning', {
      queryBySessionDay: { returned: bySession.data.length, everyRowHasThatSessionDay: allMatchSession, includesTheBooking: includesTarget },
      queryByCreationDay: { returned: byCreated.data.length, everyRowHasThatCreationDay: created },
      verdict: allMatchSession && created !== true ? 'startDate/endDate = SESSION date (what the new UI assumes)' : created === true && !allMatchSession ? 'startDate/endDate = CREATION date (the new UI assumes the opposite: tell Claude)' : 'unclear: send this block to Claude',
      singleDayInclusive: includesTarget,
    });
  } else show('G. date filter meaning', { note: 'no booking with different session and creation days found in the first 100' });

  // H. Soft-deleted bookings: does the list hide them? (The DB dump held 36 live + 89 soft-deleted unpaid bookings.)
  const pend = await list('/workshop/bookings/all?page=1&limit=100&paymentStatus=pending');
  show('H. unpaid list and soft-deleted rows', {
    unpaidTotal: pend.total,
    rowsExposeIsDeleted: pend.data.some((b) => 'isDeleted' in b),
    anyRowMarkedDeleted: pend.data.some((b) => b.isDeleted === true),
    hint: pend.total > 80 ? 'Count is large: the list probably INCLUDES soft-deleted bookings' : 'Count is small: soft-deleted bookings look hidden',
    unpaidAgeBuckets: (() => { const now = Date.now(); const o = { within7d: 0, within30d: 0, within90d: 0, older: 0 }; for (const b of pend.data) { const a = (now - Date.parse(b.createdAt)) / 864e5; if (a <= 7) o.within7d++; else if (a <= 30) o.within30d++; else if (a <= 90) o.within90d++; else o.older++; } return o; })(),
  });

  // I. Tracking filter values.
  const trk = {}; for (const t of ['none', 'created', 'drying', 'painting', 'firing', 'delay', 'ready', 'collected', 'discarded']) trk[t] = await count(`trackingStatus=${t}`);
  show('I. tracking status counts', trk);

  // J. Other endpoints the dashboard reads: status and the SHAPE only.
  const shape = async (name, path) => {
    const r = await get(path);
    const res = r.json?.result;
    const arrKey = res && !Array.isArray(res) ? Object.keys(res).find((k) => Array.isArray(res[k])) : null;
    const arr = Array.isArray(res) ? res : arrKey ? res[arrKey] : null;
    return [name, { http: r.status, success: r.json?.success, resultType: typeOf(res), resultKeys: keysOf(res), listKey: arrKey, listLength: arr?.length ?? null, firstItemKeys: arr?.[0] ? keysOf(arr[0]) : keysOf(res), firstItem_parentId_type: arr?.[0] && 'parentId' in arr[0] ? typeOf(arr[0].parentId) : undefined }];
  };
  const today = new Date(); const ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const others = {};
  for (const [n, p] of [
    ['categories', '/category/adminAll?page=1&limit=3'], ['workshops', '/workshop/adminAll?page=1&limit=3'], ['clayTypes', '/clay-type/all'],
    ['faqs', '/faq/adminAll?page=1&limit=3'], ['terms', '/terms-and-conditions/adminAll?page=1&limit=3'], ['openingHours', '/opening-hours/adminAll?page=1&limit=3'],
    ['reviews', '/reviews/adminAll?page=1&limit=3'], ['dashboardStats', '/dashboard/stats'], ['newUsersChart', '/dashboard/chart/new-users'],
    ['blockedTimes', `/studio/blocked-times?from=${ym}-01&to=${ym}-28`], ['deletableCount', '/workshop/bookings/deletable-count?paymentStatus=pending'],
  ]) { const [k, v] = await shape(n, p); others[k] = v; }
  show('J. other endpoints (shape only)', others);

  // K. One booking by id (field names only).
  const one = await get(`/workshop/workshop-booking/${encodeURIComponent(sample._id)}`);
  show('K. single booking shape', { http: one.status, resultKeys: keysOf(one.json?.result), trackingSummaryKeys: keysOf(one.json?.result?.trackingSummary) });

  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(`\nDone. Saved to ${REPORT.pathname}\nIt contains no customer data. Tell Claude it is ready, or paste the output.`);
}

main().catch((e) => { console.error('\nStopped:', e.message); process.exit(1); });
