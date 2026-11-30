/**
 * The drop flow from the Figma key frames:
 * 1 Drag over: page dims, dashed border, owl slides to the centre, hungry.
 * 2 Eating: files fly into the mouth, chew loop runs while sorting.
 * 3 Sorted: owl shrinks back to its corner, toast says where files went,
 *   new files are highlighted; unsortable files link to Sort Review.
 */
import { sortFiles, type BatchResult } from '../state/sorting';
import { getUi, overrideOwl, setUi, showToast } from '../state/ui';
import { getState } from '../state/store';
import { kindFromName } from '../lib/extract';
import { plural } from '../lib/dates';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pages with their own drop handling (e.g. the Drop documents screen) register here. */
let pageHandler: ((files: File[]) => void) | null = null;
export function setPageDropHandler(fn: ((files: File[]) => void) | null) {
  pageHandler = fn;
}
export function getPageDropHandler() {
  return pageHandler;
}

export function summarise(r: BatchResult): { text: string; actionLabel: string; actionTo: string } {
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
  if (r.errors.length) {
    parts.push(r.errors.length === 1 ? `${r.errors[0].fileName} skipped` : `${plural(r.errors.length, 'file')} skipped`);
  }
  if (!parts.length) parts.push('Nothing to sort');
  const text = parts.join(' · ');
  // Review when something waits for a module; the Drop page whenever a file was skipped (it says
  // why); the Unsorted list (Sort Review) when files only went there; else the timeline.
  if (r.review.length && !toFolder) return { text, actionLabel: 'Review', actionTo: '/review' };
  if (r.errors.length) return { text, actionLabel: 'Details', actionTo: '/drop' };
  if (r.review.length && !r.sorted.length) return { text, actionLabel: 'Show', actionTo: '/review' };
  return { text, actionLabel: 'View', actionTo: '/timeline' };
}

let busy = false;
const queue: File[][] = [];

/** Phase 2 + 3: eat the files, sort them, then report. Files dropped mid-meal are queued. */
export async function eatFiles(files: File[]) {
  if (!files.length) return;
  if (busy) {
    queue.push(files);
    setUi((ui) => ({ overlayKinds: [...ui.overlayKinds, ...files.map((f) => kindFromName(f.name) ?? 'FILE')] }));
    return;
  }
  busy = true;
  let batch: File[] | undefined = files;
  let last: BatchResult | undefined;
  let first = true;
  while (batch) {
    const kinds = batch.map((f) => kindFromName(f.name) ?? 'FILE');
    setUi({ overlay: 'eating', overlayKinds: kinds });
    const started = performance.now();
    const result = await sortFiles(batch, { minMs: 500, stagger: 120, keepNew: !first });
    first = false;
    // Let every file fly in and the chew loop play at least once.
    const minEat = 1300 + Math.min(batch.length, 6) * 160;
    const left = minEat - (performance.now() - started);
    if (left > 0) await wait(left);
    last = last ? merge(last, result) : result;
    batch = queue.shift();
  }
  setUi({ overlay: 'none', overlayKinds: [] });
  busy = false;

  const result = last!;
  showToast(summarise(result));
  const toFolder = getState().settings.unplaceable === 'folder';
  const waiting = toFolder ? 0 : result.review.length;
  const parked = toFolder ? result.review.length : 0;
  const skipped = result.errors.length;
  const filed = result.sorted.length;
  // The owl says what really happened: it never claims "All sorted" when a file was skipped.
  if (waiting && !filed) overrideOwl('confused', waiting === 1 ? 'Not sure where this one goes.\nHelp me out?' : 'Not sure where these go.\nHelp me out?');
  else if (waiting) overrideOwl('sorted', `Yum. ${plural(waiting, 'file')} still need${waiting === 1 ? 's' : ''} you`);
  else if (skipped && !filed && !parked) overrideOwl('confused', skipped === 1 ? "Hmm, I can't read that one" : `Hmm, I couldn't read those ${skipped} files`);
  else if (skipped) overrideOwl('sorted', `Filed ${filed + parked}. I couldn't read ${skipped}`);
  else if (parked && !filed) overrideOwl('sorted', `Filed ${parked === 1 ? 'it' : 'them'} in Unsorted for now`);
  else if (parked) overrideOwl('sorted', `Yum. ${parked} went to Unsorted`);
  else overrideOwl('sorted', 'Yum. All sorted');
  return result;
}

function merge(a: BatchResult, b: BatchResult): BatchResult {
  return {
    batch: b.batch,
    docs: [...a.docs, ...b.docs],
    sorted: [...a.sorted, ...b.sorted],
    review: [...a.review, ...b.review],
    errors: [...a.errors, ...b.errors],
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

export function isEating() {
  return busy || getUi().overlay === 'eating';
}
