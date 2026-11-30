/**
 * The drop flow from the Figma key frames:
 * 1 Drag over: page dims, dashed border, owl slides to the centre, hungry.
 * 2 Eating: files fly into the mouth, chew loop runs while sorting.
 * 3 Sorted: owl shrinks back to its corner, toast says where files went,
 *   new files are highlighted; unsortable files link to Sort Review.
 */
import { isCurrent, libraryToken, sortFiles, type BatchResult, type LibraryToken, type SortJob } from '../state/sorting';
import { getUi, overrideOwl, owlNotSure, setUi, showToast, type Toast } from '../state/ui';
import { getState } from '../state/store';
import type { Doc } from '../state/types';
import { kindFromName } from '../lib/extract';
import { plural, semesterWeek } from '../lib/dates';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pages with their own drop handling (e.g. the Drop documents screen) register here. */
let pageHandler: ((files: File[]) => void) | null = null;
export function setPageDropHandler(fn: ((files: File[]) => void) | null) {
  pageHandler = fn;
}
export function getPageDropHandler() {
  return pageHandler;
}

/**
 * Skipped files by cause: read fine but not stored (`noRoom` when the browser was full for every one of
 * them), and not read at all (unreadable, empty or not supported).
 */
function skips(errors: SortJob[]) {
  const notStored = errors.filter((j) => j.storage);
  const unread = errors.filter((j) => !j.storage);
  return { notStored, unread, noRoom: notStored.length > 0 && notStored.every((j) => j.storage === 'full') };
}

/** One file by its name, more by their count. */
const named = (jobs: SortJob[]) => (jobs.length === 1 ? jobs[0].fileName : plural(jobs.length, 'file'));

/**
 * The semester week holding most of the files just filed (ties go to the latest), so "View" opens the
 * Timeline on them. Null when none of them falls inside the semester.
 */
function weekOfMost(docs: Doc[]): number | null {
  const { semesterStart, semesterWeeks } = getState().settings;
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

export function summarise(r: BatchResult): Required<Pick<Toast, 'text' | 'actionLabel' | 'actionTo'>> & Pick<Toast, 'actionState'> {
  const toFolder = getState().settings.unplaceable === 'folder';
  const counts = new Map<string, number>();
  for (const d of r.sorted) counts.set(d.module!, (counts.get(d.module!) ?? 0) + 1);
  const where = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code, n]) => `${n} to ${code}`)
    .join(', ');
  const parts: string[] = [];
  if (r.sorted.length) parts.push(`${plural(r.sorted.length, 'file')} sorted · ${where}`);
  if (r.review.length) {
    parts.push(toFolder ? `${r.review.length} went to Unsorted` : `${r.review.length} ${r.review.length === 1 ? 'needs' : 'need'} a module`);
  }
  // Files the browser could not keep were read fine: say so, instead of blaming the files.
  const { notStored, unread, noRoom } = skips(r.errors);
  if (notStored.length) parts.push(`${named(notStored)} not stored${noRoom ? ' · browser storage is full' : ''}`);
  if (unread.length) parts.push(`${named(unread)} skipped`);
  const back = r.restored ?? [];
  if (back.length) parts.push(back.length === 1 ? `${back[0].fileName} brought back` : `${plural(back.length, 'file')} brought back`);
  const dupes = r.duplicates ?? [];
  if (dupes.length) {
    const where = dupes[0].module ?? (toFolder ? 'Unsorted' : 'Sort Review');
    parts.push(dupes.length === 1 ? `${dupes[0].fileName} is already in ${where}` : `${dupes.length} already in your library`);
  }
  if (!parts.length) parts.push('Nothing to sort');
  const text = parts.join(' · ');
  // Only one file, and it was already there (or was brought back): open the document it matches.
  const known = [...back, ...dupes];
  if (known.length === 1 && !r.docs.length && !r.errors.length && known[0].docId) return { text, actionLabel: 'Open', actionTo: `/doc/${known[0].docId}` };
  // Review when something waits for a module; the Drop page whenever a file was skipped (it says
  // why); the Unsorted list (Sort Review) when files only went there; else the timeline, on their week.
  if (r.review.length && !toFolder) return { text, actionLabel: 'Review', actionTo: '/review' };
  if (r.errors.length) return { text, actionLabel: 'Details', actionTo: '/drop' };
  if (r.review.length && !r.sorted.length) return { text, actionLabel: 'Review', actionTo: '/review' };
  const week = weekOfMost(r.sorted);
  return { text, actionLabel: 'View', actionTo: '/timeline', ...(week ? { actionState: { week } } : {}) };
}

let busy = false;
const queue: File[][] = [];
/** The library the current meal belongs to. A sign-out or new sign-in abandons the meal. */
let mealToken: LibraryToken | null = null;

/** Phase 2 + 3: eat the files, sort them, then report. Files dropped mid-meal are queued. */
export async function eatFiles(files: File[]) {
  if (!files.length) return;
  if (busy && mealToken && isCurrent(mealToken)) {
    queue.push(files);
    setUi((ui) => ({ overlayKinds: [...ui.overlayKinds, ...files.map((f) => kindFromName(f.name) ?? 'FILE')] }));
    return;
  }
  // A meal left over from the previous library is dropped with its queue; this one starts afresh.
  queue.length = 0;
  busy = true;
  const token = (mealToken = libraryToken());
  /** Still this meal, for this library? Otherwise stop quietly: nothing reaches the next student. */
  const ours = () => {
    if (mealToken === token && isCurrent(token)) return true;
    if (mealToken === token) {
      busy = false;
      queue.length = 0;
      if (getUi().overlay === 'eating') setUi({ overlay: 'none', overlayKinds: [] });
    }
    return false;
  };
  let batch: File[] | undefined = files;
  let last: BatchResult | undefined;
  let first = true;
  while (batch) {
    const kinds = batch.map((f) => kindFromName(f.name) ?? 'FILE');
    setUi({ overlay: 'eating', overlayKinds: kinds });
    const started = performance.now();
    const result = await sortFiles(batch, { minMs: 500, stagger: 120, keepNew: !first });
    if (!ours()) return;
    first = false;
    // Let every file fly in and the chew loop play at least once.
    const minEat = 1300 + Math.min(batch.length, 6) * 160;
    const left = minEat - (performance.now() - started);
    if (left > 0) await wait(left);
    if (!ours()) return;
    last = last ? merge(last, result) : result;
    batch = queue.shift();
  }
  setUi({ overlay: 'none', overlayKinds: [] });
  busy = false;

  const result = last!;
  const said = summarise(result);
  // Dropped on the viewer of the document it would open: that page already shows it, so no Open.
  const here = window.location.hash.replace(/^#/, '').split('?')[0];
  showToast(here === said.actionTo ? { text: said.text } : said);
  const toFolder = getState().settings.unplaceable === 'folder';
  const waiting = toFolder ? 0 : result.review.length;
  const parked = toFolder ? result.review.length : 0;
  const skipped = result.errors.length;
  const { notStored, unread, noRoom } = skips(result.errors);
  const kept = notStored.length;
  const unreadable = unread.length;
  const filed = result.sorted.length;
  const had = result.duplicates.length;
  const back = result.restored.length;
  const done = filed + parked + back;
  // The owl says what really happened: it never claims "All sorted" when a file was skipped, and it
  // only blames the files it couldn't read, not the ones the browser had no room (or no permission) to keep.
  const notKept = noRoom ? `I had no room for ${kept}` : `I couldn't keep ${kept}`;
  // A sentence per cause, after "Filed 2." or on its own when both causes are there.
  const lostSome = [kept ? `${notKept}.` : '', unreadable ? `I couldn't read ${unreadable}.` : ''].filter(Boolean).join(' ');
  const lostAll =
    kept && unreadable
      ? lostSome
      : kept
        ? noRoom
          ? `There's no room left to keep ${kept === 1 ? 'that one' : 'those'}`
          : `Hmm, I couldn't keep ${kept === 1 ? 'that one' : `those ${kept} files`}`
        : unreadable === 1
          ? "Hmm, I can't read that one"
          : `Hmm, I couldn't read those ${unreadable} files`;
  if (waiting && !filed) overrideOwl('confused', owlNotSure(waiting));
  else if (waiting) overrideOwl('sorted', `Yum. ${plural(waiting, 'file')} still need${waiting === 1 ? 's' : ''} you.`);
  else if (skipped && !done) overrideOwl('confused', lostAll);
  else if (skipped) overrideOwl('sorted', `Filed ${done}. ${lostSome}`);
  else if (back && !filed && !parked) overrideOwl('sorted', back === 1 ? 'I put it back where it belongs' : 'I put them back where they belong');
  else if (had && !filed && !parked) overrideOwl('idle', had === 1 ? 'I already have that one' : 'I already have those');
  else if (had) overrideOwl('sorted', `Filed ${done}. I already had ${had}.`);
  else if (parked && !filed) overrideOwl('sorted', `Filed ${parked === 1 ? 'it' : 'them'} in Unsorted for now`);
  else if (parked) overrideOwl('sorted', `Yum. ${parked} went to Unsorted.`);
  else overrideOwl('sorted', 'Yum. All sorted.');
  return result;
}

function merge(a: BatchResult, b: BatchResult): BatchResult {
  return {
    batch: b.batch,
    docs: [...a.docs, ...b.docs],
    sorted: [...a.sorted, ...b.sorted],
    review: [...a.review, ...b.review],
    errors: [...a.errors, ...b.errors],
    duplicates: [...a.duplicates, ...b.duplicates],
    restored: [...a.restored, ...b.restored],
  };
}

/** Called by the shell when files are dropped anywhere on the window. */
export function handleWindowDrop(files: File[]) {
  if (pageHandler) {
    setUi({ overlay: 'none' });
    pageHandler(files);
    return;
  }
  void eatFiles(files);
}

