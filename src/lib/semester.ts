/** The semester fields' words and rules, shared by Setup step 1 and the Semester card in Settings. */
import { MAX_WEEKS, parseDisplayDate, readDate, SEMESTER_YEARS, weeksUntil } from './dates';

/** Testers read "Semester" as a count of semesters done: the name field says what it wants. */
export const SEMESTER_NAME_LABEL = 'Semester name';
export const SEMESTER_NAME_HINT = "The semester you're in now, not how many you've done";
export const SEMESTER_NAME_ERROR = 'Enter the name of your semester, for example Autumn 2026.';

/*
 * The app counts teaching weeks (W01 to W14, "Week 9 of 14"), so the semester's dates are lecture dates.
 * University calendars also give the official semester, which runs on through exams and holidays (an autumn
 * semester often ends on 31 January, six weeks after the last lecture): the date fields say which date they want.
 */
export const SEMESTER_START_HINT = 'The first day of lectures';
export const SEMESTER_START_ERROR = 'Enter the first day of lectures.';
export const SEMESTER_END_LABEL = 'Last day of lectures (optional)';

/**
 * Most semesters have 12 to 16 weeks of lectures, a break included. More weeks from two dates most likely
 * means an official semester date was given (Swiss autumn semesters: 14/09 to 31/01 makes 20).
 */
export const USUAL_MAX_WEEKS = 16;

/** What the line under the weeks says when the dates give more weeks than most semesters have. */
const LONG_CHECK = 'more than most semesters have. Use the first and last day of lectures, not the official semester dates.';
export const longSemesterNote = (weeks: number) => `That makes ${weeks} weeks, ${LONG_CHECK}`;
export const longSemesterAnnouncement = (weeks: number) => `Weeks in the semester set to ${weeks}, ${LONG_CHECK}`;

/** The last day of lectures as typed, read against the start date as typed. */
export type EndReading =
  | { kind: 'blank' }
  | { kind: 'error'; error: string }
  /**
   * A real date; `weeks` is null while the start date can't be read, so there is nothing to count from.
   * `long`: more weeks than a semester's lectures usually take (see USUAL_MAX_WEEKS), worth a second look.
   */
  | { kind: 'date'; weeks: number | null; long: boolean };

export function readSemesterEnd(start: string, end: string): EndReading {
  const v = end.trim();
  if (!v) return { kind: 'blank' };
  const last = readDate(v, SEMESTER_YEARS);
  if (last.iso === null) return { kind: 'error', error: last.error };
  const first = parseDisplayDate(start, SEMESTER_YEARS);
  if (!first) return { kind: 'date', weeks: null, long: false };
  if (last.iso < first) return { kind: 'error', error: 'The last day of lectures is before the start date.' };
  const weeks = weeksUntil(first, last.iso);
  if (weeks > MAX_WEEKS) return { kind: 'error', error: `That makes ${weeks} weeks. A semester can have up to ${MAX_WEEKS}.` };
  return { kind: 'date', weeks, long: weeks > USUAL_MAX_WEEKS };
}
