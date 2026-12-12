/**
 * The owl's reason for where it sorted a document ("…, so it went to ITPRB (dated 10/11/2026)."), kept true to the
 * document's date: Document details shows it, and Sort Review and Details drop its date part when the student sets
 * the date by hand.
 */
import { addDays, daysBetween, fmtDate, mondayOf, semesterWeek } from '../../lib/dates';
import type { Doc, Found } from '../../state/types';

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

/** Where in the file something was read, as the student would look for it: "page 1", "slide 2", "the file name". */
function placeOf(f: Found): string {
  switch (f.in) {
    case 'fileName':
      return 'the file name';
    case 'page':
      return `page ${f.page ?? 1}`;
    case 'slide':
      return `slide ${f.page ?? 1}`;
    case 'heading':
      return 'the first heading';
    case 'firstLine':
      return 'the first line';
    case 'frontMatter':
      return 'the title in the front matter';
  }
}

/** "Taken from page 1. You can rename it.": where the owl took the title from. Null when that is not known (older and demo documents). */
export function titleNote(doc: Pick<Doc, 'titleFound'>): string | null {
  return doc.titleFound ? `Taken from ${placeOf(doc.titleFound)}. You can rename it.` : null;
}

/**
 * Where the owl found the date, true to what lib/sorter.ts decideDate read: "From the file name", "From page 1",
 * "Week 9, from W09 in the file name", "Calendar week 45, from KW45 in the file name", "Day the file was last saved",
 * "Day you dropped it". Null when that is not known (older and demo documents) or the date was set by hand since.
 */
export function dateNote(doc: Pick<Doc, 'dateSource' | 'dateFound' | 'dateWeek' | 'date' | 'droppedAt'>): string | null {
  const f = doc.dateFound;
  // A week token is quoted as written when it is in the file name ("W09"); elsewhere the place is enough.
  const from = (found: Found) => (found.in === 'fileName' && found.text ? `${found.text} in the file name` : placeOf(found));
  switch (doc.dateSource) {
    case 'explicit':
      return f ? `From ${placeOf(f)}` : null;
    case 'week':
      return f && doc.dateWeek ? `Week ${doc.dateWeek}, from ${from(f)}` : null;
    case 'calendarWeek':
      return f ? `Calendar week ${calendarWeek(doc.date)}, from ${from(f)}` : null;
    case 'file':
      return 'Day the file was last saved';
    case 'drop':
      return doc.date === doc.droppedAt ? 'Day you dropped it' : null;
    default:
      return null;
  }
}
