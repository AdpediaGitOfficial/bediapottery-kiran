const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as YYYY-MM-DD (never toISOString(), which shifts the day in UAE time). */
export const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseYmd = (s: string): Date => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const todayYmd = (): string => ymd(new Date());

export const addDays = (s: string, n: number): string => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};

/** "10:30 AM", "2:00 PM" or "14:00" → minutes since midnight (unparseable → sorted last). */
export const minutesOfDay = (t: string | undefined): number => {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec((t ?? '').trim());
  if (!m) return 99_999;
  let h = Number(m[1]);
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return h * 60 + Number(m[2]);
};

export const weekdayShort = (s: string): string => parseYmd(s).toLocaleDateString('en-GB', { weekday: 'short' });
export const dayMonth = (s: string): string => parseYmd(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * A calendar day as YYYY-MM-DD, read off the local clock. A string from the API ("2026-09-25" or "2026-09-25T00:00:00.000Z")
 * is already a day, so its date part is taken verbatim; re-parsing it as an instant would shift it by the timezone.
 */
export const dateOnly = (value: Date | string): string => {
  if (typeof value === 'string') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    if (m) return m[1];
  }
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? '' : ymd(d);
};
