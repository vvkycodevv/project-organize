/** Dates are stored as ISO yyyy-mm-dd strings and shown as dd/mm/yyyy (Swiss format, as in Figma). */

const DAY = 86_400_000;

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Parse "dd/mm/yyyy" (also accepts dd.mm.yyyy and yyyy-mm-dd). Returns ISO or null. */
export function parseDisplayDate(text: string): string | null {
  const t = text.trim();
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) {
    const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    if (d.getDate() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1) return null;
    return toISO(d);
  }
  m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getDate() !== Number(m[3]) || d.getMonth() !== Number(m[2]) - 1) return null;
    return toISO(d);
  }
  return null;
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

/** Whole number of semester weeks, 1 to 30; null when it isn't one. */
export function parseWeeks(v: string): number | null {
  const n = Number(v.trim());
  return v.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 30 ? n : null;
}
