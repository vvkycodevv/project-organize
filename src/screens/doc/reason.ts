/**
 * The owl's reason for where it sorted a document ("…, so it went to ITPRB (dated 10/11/2026)."), kept true to the
 * document's date: Document details shows it, and Sort Review and Details drop its date part when the student sets
 * the date by hand.
 */
import { addDays, daysBetween, fmtDate, mondayOf, semesterWeek } from '../../lib/dates';
import type { Doc } from '../../state/types';

/**
 * The date part the owl adds to its reason (lib/sorter.ts decideDate): "(dated 10/11/2026)", "(it's from week 9)",
 * "(it's from calendar week 45)", "(dropped on …)", "(using the file date)", or "on 03/11/2026" in the demo library.
 */
const DATE_CLAUSE =
  / (?:\((?:dated|dropped on) (\d\d\/\d\d\/\d{4})\)|\(it's from (calendar )?week (\d+)\)|\(using the file date\)|on (\d\d\/\d\d\/\d{4}))\.$/;

/** The reason to keep when the date becomes `date`: a date set by hand drops the date part ("…, so it went to ITPRB."). */
export function reasonForDate(doc: Pick<Doc, 'reason' | 'date'>, date: string): string {
  return date === doc.date ? doc.reason : doc.reason.replace(DATE_CLAUSE, '.');
}

/** ISO calendar week (KW) of a date: the week of its Thursday, counted from the week that holds 4 January. */
function calendarWeek(iso: string): number {
  const thursday = addDays(mondayOf(iso), 3);
  return Math.floor(daysBetween(mondayOf(`${thursday.slice(0, 4)}-01-04`), thursday) / 7) + 1;
}

/**
 * The reason as shown. A date, semester week or calendar week it gives that no longer fits the document's date
 * (the date was set by hand since, here or in Sort Review) is left out, so the card never shows two different dates.
 */
export function shownReason(doc: Pick<Doc, 'reason' | 'date'>, semesterStart: string): string {
  return doc.reason.replace(DATE_CLAUSE, (clause, dated?: string, calendar?: string, week?: string, on?: string) => {
    const said = dated ?? on;
    if (said) return said === fmtDate(doc.date) ? clause : '.';
    if (week && calendar) return calendarWeek(doc.date) === Number(week) ? clause : '.';
    if (week && semesterStart) return semesterWeek(doc.date, semesterStart) === Number(week) ? clause : '.';
    return clause;
  });
}
