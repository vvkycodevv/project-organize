/** Dates are stored as ISO yyyy-mm-dd strings and shown as dd/mm/yyyy (Swiss format, as in Figma). */

const DAY = 86_400_000;

/**
 * A local date. `new Date(y, m, d)` reads years 0 to 99 as 1900 to 1999, so the year is set on its own.
 */
function localDate(y: number, monthIndex: number, day: number): Date {
  const d = new Date(2000, 0, 1);
  d.setFullYear(y, monthIndex, day);
  return d;
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return localDate(y, (m || 1) - 1, d || 1);
}

export function toISO(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export interface YearRange {
  min: number;
  max: number;
}
/** Years a document date can have. Anything else is a typo (0026 for 2026). */
export const DOC_YEARS: YearRange = { min: 1970, max: 2100 };
/** Years a semester can start in. */
export const SEMESTER_YEARS: YearRange = { min: 2000, max: 2100 };

export const DATE_FORMAT_HINT = 'Use the format dd/mm/yyyy, for example 14/09/2026.';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function daysInMonth(y: number, month: number): number {
  if (month === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Read a typed date: "dd/mm/yyyy" (also dd.mm.yyyy, dd-mm-yyyy and yyyy-mm-dd).
 * Returns the ISO date, or a short sentence that says what to fix.
 */
export function readDate(text: string, years: YearRange = DOC_YEARS): { iso: string; error: null } | { iso: null; error: string } {
  const t = text.trim();
  let y: string, mo: string, d: string;
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d+)$/);
  if (m) [, d, mo, y] = m;
  else if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, mo, d] = m;
  else return { iso: null, error: DATE_FORMAT_HINT };
  const fail = (error: string) => ({ iso: null, error });
  if (y.length !== 4) return fail('Write the year with 4 digits, for example 14/09/2026.');
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  if (year < years.min || year > years.max) return fail(`Check the year, for example ${new Date().getFullYear()}.`);
  if (month < 1 || month > 12) return fail('Check the month. It goes from 01 to 12.');
  const last = daysInMonth(year, month);
  if (day < 1 || day > last) return fail(`${MONTHS[month - 1]} ${year} has ${last} days. Check the day.`);
  return { iso: `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, error: null };
}

/** Parse "dd/mm/yyyy" (also accepts dd.mm.yyyy and yyyy-mm-dd). Returns ISO or null. */
export function parseDisplayDate(text: string, years: YearRange = DOC_YEARS): string | null {
  return readDate(text, years).iso;
}

/** What is wrong with a typed date, or null when it is a real date. */
export function dateError(text: string, years: YearRange = DOC_YEARS): string | null {
  return readDate(text, years).error;
}

export function addDays(iso: string, days: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return toISO(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / DAY);
}

export function mondayOf(iso: string): string {
  const d = parseISO(iso);
  const dow = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - dow);
  return toISO(d);
}

/** Semester week number (1-based) for a date; can be <1 or >weeks for dates outside the semester. */
export function semesterWeek(iso: string, semesterStart: string): number {
  const start = mondayOf(semesterStart);
  return Math.floor(daysBetween(start, iso) / 7) + 1;
}

/**
 * The semester week holding most of these dates (ties go to the latest), so a "View" after filing opens the
 * Timeline on the files just filed. Null without a semester start, or when none of them falls inside the semester.
 */
export function weekOfMost(docs: readonly { date: string }[], semesterStart: string, semesterWeeks: number): number | null {
  if (!semesterStart) return null;
  const weeks = semesterWeeks || 14;
  const count = new Map<number, number>();
  for (const d of docs) {
    const w = semesterWeek(d.date, semesterStart);
    if (w >= 1 && w <= weeks) count.set(w, (count.get(w) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [w, n] of count) {
    const top = best === null ? 0 : count.get(best)!;
    if (n > top || (n === top && w > best!)) best = w;
  }
  return best;
}

export function weekStart(week: number, semesterStart: string): string {
  return addDays(mondayOf(semesterStart), (week - 1) * 7);
}

export function weekRange(week: number, semesterStart: string): [string, string] {
  const s = weekStart(week, semesterStart);
  return [s, addDays(s, 6)];
}

/** Where today falls in the semester, as the main views say it: "Week 3 of 14", "Semester starts soon" or "Semester finished". */
export function semesterStatus(today: string, semesterStart: string, weeks: number): string {
  if (!semesterStart) return '';
  const w = semesterWeek(today, semesterStart);
  return w < 1 ? 'Semester starts soon' : w > weeks ? 'Semester finished' : `Week ${w} of ${weeks}`;
}

export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function dayOfWeek(iso: string): number {
  return (parseISO(iso).getDay() + 6) % 7;
}

export function todayISO(): string {
  return toISO(new Date());
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The most weeks a semester can have. */
export const MAX_WEEKS = 30;

/** Whole number of semester weeks, 1 to 30; null when it isn't one. */
export function parseWeeks(v: string): number | null {
  const n = Number(v.trim());
  return v.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= MAX_WEEKS ? n : null;
}

/**
 * How many weeks a semester has that runs from `semesterStart` to `lastDay` (ISO, not before the start):
 * the start date's week is week 1 and the last day's week counts too, as semesterWeek counts them.
 */
export function weeksUntil(semesterStart: string, lastDay: string): number {
  return semesterWeek(lastDay, semesterStart);
}
