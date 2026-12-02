/** Formats a Date as "9:30 AM". Built by hand: toLocaleTimeString can emit a narrow no-break space that the API never expects. */
export function formatTime12(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return '';
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const suffix = date.getHours() >= 12 ? 'PM' : 'AM';
  const hours = date.getHours() % 12 || 12;
  return `${hours}:${minutes} ${suffix}`;
}

/** Reads "9:30 AM" / "09:30 pm" / "14:00" back into a Date on 1 Jan 1970 (new Date('1970-01-01 9:30 AM') only parses in some browsers). */
export function parseTimeString(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^\s*(\d{1,2}):(\d{2})(?:[\s  ]*)([AaPp])?\.?[Mm]?\.?\s*$/.exec(value);
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]);
  const meridiem = m[3] ? m[3].toUpperCase() : '';
  if (minutes > 59 || hours > 23) return null;
  if (meridiem === 'P' && hours < 12) hours += 12;
  if (meridiem === 'A' && hours === 12) hours = 0;
  const date = new Date(1970, 0, 1, hours, minutes, 0, 0);
  return isNaN(date.getTime()) ? null : date;
}

/** "09:30 AM": the zero-padded hour format the opening-hours endpoint stores (workshops use "9:30 AM" instead; do not mix them). */
export function formatTime12Padded(value: Date | string | null | undefined): string {
  const t = formatTime12(value);
  return t ? t.replace(/^(\d):/, '0$1:') : '';
}
