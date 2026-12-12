/**
 * Removing a document with a way back. It leaves the library at once (every screen and tab), and the toast's Undo
 * puts it back exactly as it was: notes, place in the list and stored file. The stored file, its page texts and its
 * copy in the library folder are only deleted when the toast goes without Undo (dismissed, replaced by another
 * toast, the student leaves the screen or the page). A tab closed before that leaves the file behind for the
 * next page load's sweep (sorting.ts sweepOrphanData).
 */
import { forgetPreview } from '../components/DocPreview';
import { actions } from './store';
import { keepStoredFiles } from './sorting';
import { showToast } from './ui';
import type { Doc } from './types';

export function removeWithUndo(id: string, { onUndo }: { onUndo?: (doc: Doc) => void } = {}): Doc | null {
  const taken = actions.takeDoc(id);
  if (!taken) return null;
  const letGo = keepStoredFiles();
  showToast({
    text: `Removed ${taken.doc.fileName}`,
    actionLabel: 'Undo',
    onAction: () => {
      letGo();
      if (actions.putBack(taken)) onUndo?.(taken.doc);
      else void actions.purgeDoc(id);
    },
    onExpire: () => {
      void actions.purgeDoc(id).finally(letGo);
      forgetPreview(id);
    },
  });
  return taken.doc;
}
