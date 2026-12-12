/**
 * Removing documents with a way back. A document leaves the library at once (every screen and tab), and the toast's
 * Undo puts it back exactly as it was: notes, place in the list and stored file.
 *
 * Removals made while the toast still offers Undo join it ("Removed 2 files"), and one Undo puts them all back: a
 * removal is never made final by the next one. The stored files, their page texts and their copies in the library
 * folder are only deleted when the toast goes without Undo (dismissed, replaced by another toast, the student leaves
 * the screen or the page). A page closed before that is done leaves them listed in AppState.removing, and the next
 * page load's sweep deletes them (sorting.ts sweepOrphanData).
 */
import { forgetPreview } from '../components/DocPreview';
import { plural } from '../lib/dates';
import { actions, type TakenDoc } from './store';
import { keepStoredFiles } from './sorting';
import { showToast } from './ui';
import type { Doc } from './types';

interface Removal {
  taken: TakenDoc;
  onUndo?: (doc: Doc) => void;
}

/** The removals one toast can undo, oldest first. */
interface Batch {
  removals: Removal[];
  /** Lets the sweep near stored files again (sorting.ts keepStoredFiles). */
  letGo: () => void;
  /** Undone, made final, or handed over to the toast of a later removal. */
  over: boolean;
}

/** The batch whose toast is on screen now, if any. */
let showing: Batch | null = null;

function undo(batch: Batch) {
  if (batch.over) return;
  batch.over = true;
  if (showing === batch) showing = null;
  batch.letGo();
  // Newest first: each goes back to the place it had when it was taken out, and the oldest one's onUndo runs last
  // (Sort Review moves focus to it).
  for (const { taken, onUndo } of [...batch.removals].reverse()) {
    if (actions.putBack(taken)) onUndo?.(taken.doc);
    else void actions.purgeDoc(taken.doc.id);
  }
}

function makeFinal(batch: Batch) {
  if (batch.over) return;
  batch.over = true;
  if (showing === batch) showing = null;
  void Promise.all(
    batch.removals.map(({ taken }) => {
      forgetPreview(taken.doc.id);
      return actions.purgeDoc(taken.doc.id);
    }),
  ).finally(batch.letGo);
}

export function removeWithUndo(id: string, { onUndo }: { onUndo?: (doc: Doc) => void } = {}): Doc | null {
  // Asked for before the document goes, so another tab's sweep is held off from the start.
  const joining = showing && !showing.over ? showing : null;
  const letGo = joining?.letGo ?? keepStoredFiles();
  const taken = actions.takeDoc(id);
  if (!taken) {
    if (!joining) letGo();
    return null;
  }
  const batch: Batch = { removals: [...(joining?.removals ?? []), { taken, onUndo }], letGo, over: false };
  // The earlier toast is replaced below: its removals carry on in this one instead of being made final.
  if (joining) joining.over = true;
  showing = batch;
  const n = batch.removals.length;
  showToast({
    text: n === 1 ? `Removed ${taken.doc.fileName}` : `Removed ${plural(n, 'file')}`,
    actionLabel: 'Undo',
    onAction: () => undo(batch),
    onExpire: () => makeFinal(batch),
  });
  return taken.doc;
}
