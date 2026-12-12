/**
 * Unsaved notes per document: the composer text, its linked passage and a note being edited.
 * They live in sessionStorage (this tab, survives a reload), so closing the notes panel, opening
 * another document or "Edit details" never throws typed text away. A memory copy covers browsers
 * that block storage.
 *
 * A draft belongs to the library it was typed in. A new library (sign-in, demo link) reuses document ids,
 * so a draft kept for another library is never shown: it is thrown away when read, even when the
 * library was replaced in another tab while this one was closed or reloading.
 */
import { getState } from '../../state/store';

export type NoteDraft = {
  text: string;
  quote: string | null;
  /** Page the linked passage was picked or typed on (the note is saved there). */
  quotePage: number | null;
  /** Which match of the passage on its page was picked (see Note.quoteAt); null once it is typed or edited. */
  quoteAt: number | null;
  quoteEditing: boolean;
  editing: { id: string; text: string } | null;
};

export const EMPTY_DRAFT: NoteDraft = { text: '', quote: null, quotePage: null, quoteAt: null, quoteEditing: false, editing: null };

const PREFIX = 'nameless:note-draft:';
const KEY = (docId: string) => `${PREFIX}${docId}`;
/** The memory copy, with the library it was typed in (sessionStorage keeps it as a `library` field). */
const memory = new Map<string, { library: string; draft: NoteDraft }>();

const isEmpty = (d: NoteDraft) => !d.text.trim() && !d.quote?.trim() && !d.editing;

/** Throw away a document's draft (emptied, or kept for another library). */
function forget(docId: string) {
  memory.delete(docId);
  try {
    sessionStorage.removeItem(KEY(docId));
  } catch {
    // nothing stored
  }
}

export function readDraft(docId: string): NoteDraft {
  const library = getState().libraryId;
  try {
    const raw = sessionStorage.getItem(KEY(docId));
    if (raw) {
      const d = JSON.parse(raw) as Partial<NoteDraft> & { library?: unknown };
      if (d.library !== library) {
        forget(docId);
        return EMPTY_DRAFT;
      }
      return {
        text: typeof d.text === 'string' ? d.text : '',
        quote: typeof d.quote === 'string' ? d.quote : null,
        quotePage: typeof d.quotePage === 'number' ? d.quotePage : null,
        quoteAt: typeof d.quoteAt === 'number' ? d.quoteAt : null,
        quoteEditing: d.quoteEditing === true,
        editing: d.editing && typeof d.editing.id === 'string' && typeof d.editing.text === 'string' ? d.editing : null,
      };
    }
  } catch {
    // storage blocked or a broken entry: fall back to this page's memory
  }
  const kept = memory.get(docId);
  if (kept?.library === library) return kept.draft;
  if (kept) forget(docId);
  return EMPTY_DRAFT;
}

export function writeDraft(docId: string, d: NoteDraft) {
  if (isEmpty(d)) return forget(docId);
  const library = getState().libraryId;
  memory.set(docId, { library, draft: d });
  try {
    sessionStorage.setItem(KEY(docId), JSON.stringify({ ...d, library }));
  } catch {
    // kept in memory
  }
}

/** Whether a document has unsaved note text (to say so when the panel is closed). */
export function hasDraft(docId: string): boolean {
  return !isEmpty(readDraft(docId));
}

/** Forget every draft (a new library or a sign-out, see resetSession in state/account.ts). */
export function clearNoteDrafts() {
  memory.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(PREFIX)) sessionStorage.removeItem(k);
    }
  } catch {
    // nothing stored
  }
}
