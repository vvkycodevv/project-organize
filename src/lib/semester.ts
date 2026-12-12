/** The semester fields' words and rules, shared by Setup step 1 and the Semester card in Settings. */
import { MAX_WEEKS, parseDisplayDate, readDate, SEMESTER_YEARS, weeksUntil } from './dates';

/** Testers read "Semester" as a count of semesters done: the name field says what it wants. */
export const SEMESTER_NAME_LABEL = 'Semester name';
export const SEMESTER_NAME_HINT = "The semester you're in now, not how many you've done";
export const SEMESTER_NAME_ERROR = 'Enter the name of your semester, for example Autumn 2026.';

/** The last day of the semester as typed, read against the start date as typed. */
export type EndReading =
  | { kind: 'blank' }
  | { kind: 'error'; error: string }
  /** A real date; `weeks` is null while the start date can't be read, so there is nothing to count from. */
  | { kind: 'date'; weeks: number | null };

export function readSemesterEnd(start: string, end: string): EndReading {
  const v = end.trim();
  if (!v) return { kind: 'blank' };
  const last = readDate(v, SEMESTER_YEARS);
  if (last.iso === null) return { kind: 'error', error: last.error };
  const first = parseDisplayDate(start, SEMESTER_YEARS);
  if (!first) return { kind: 'date', weeks: null };
  if (last.iso < first) return { kind: 'error', error: 'The end date is before the start date.' };
  const weeks = weeksUntil(first, last.iso);
  if (weeks > MAX_WEEKS) return { kind: 'error', error: `That makes ${weeks} weeks. A semester can have up to ${MAX_WEEKS}.` };
  return { kind: 'date', weeks };
}
