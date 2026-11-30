/**
 * Unsaved notes per document: the composer text, its linked passage and a note being edited.
 * They live in sessionStorage (this tab, survives a reload), so closing the notes panel, opening
 * another document or "Edit details" never throws typed text away. A memory copy covers browsers
 * that block storage.
 */
export type NoteDraft = {
  text: string;
  quote: string | null;
  /** Page the linked passage was picked or typed on (the note is saved there). */
  quotePage: number | null;
  quoteEditing: boolean;
  editing: { id: string; text: string } | null;
};

export const EMPTY_DRAFT: NoteDraft = { text: '', quote: null, quotePage: null, quoteEditing: false, editing: null };

const PREFIX = 'nameless:note-draft:';
const KEY = (docId: string) => `${PREFIX}${docId}`;
const memory = new Map<string, NoteDraft>();

const isEmpty = (d: NoteDraft) => !d.text.trim() && !d.quote?.trim() && !d.editing;

export function readDraft(docId: string): NoteDraft {
  try {
    const raw = sessionStorage.getItem(KEY(docId));
    if (raw) {
      const d = JSON.parse(raw) as Partial<NoteDraft>;
      return {
        text: typeof d.text === 'string' ? d.text : '',
        quote: typeof d.quote === 'string' ? d.quote : null,
        quotePage: typeof d.quotePage === 'number' ? d.quotePage : null,
        quoteEditing: d.quoteEditing === true,
        editing: d.editing && typeof d.editing.id === 'string' && typeof d.editing.text === 'string' ? d.editing : null,
      };
    }
  } catch {
    // storage blocked or a broken entry: fall back to this page's memory
  }
  return memory.get(docId) ?? EMPTY_DRAFT;
}

export function writeDraft(docId: string, d: NoteDraft) {
  if (isEmpty(d)) memory.delete(docId);
  else memory.set(docId, d);
  try {
    if (isEmpty(d)) sessionStorage.removeItem(KEY(docId));
    else sessionStorage.setItem(KEY(docId), JSON.stringify(d));
  } catch {
    // kept in memory
  }
}

/** Whether a document has unsaved note text (to say so when the panel is closed). */
export function hasDraft(docId: string): boolean {
  return !isEmpty(readDraft(docId));
}

/** Forget every draft: a new library (sign-in, demo link) reuses document ids, so old text must not show up there. */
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
