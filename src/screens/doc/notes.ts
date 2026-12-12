/** Note helpers shared by the Document Viewer notes panel (2.11) and Document details (2.13). */
import type { Doc, Note } from '../../state/types';
import { fmtDate } from '../../lib/dates';

/** Reading order: by page (whole-document notes last), then by date, then as added. */
export function sortedNotes(doc: Doc): Note[] {
  return doc.notes
    .map((n, i) => ({ n, i }))
    .sort((a, b) => (a.n.page ?? 1e9) - (b.n.page ?? 1e9) || a.n.createdAt.localeCompare(b.n.createdAt) || a.i - b.i)
    .map((x) => x.n);
}

/** Notes with a linked highlight get a numbered pin (1, 2, 3...) in reading order. */
export function pinNumbers(doc: Doc): Map<string, number> {
  const pins = new Map<string, number>();
  let k = 0;
  for (const n of sortedNotes(doc)) if (n.quote) pins.set(n.id, ++k);
  return pins;
}

/**
 * Where highlights sit on the placeholder page (text-line indexes of PaperPage).
 * Slot 1 and 2 are the two highlights from Figma 2.11 (lines 1-2 and 7-8).
 */
const SLOTS: number[][] = [
  [1, 2],
  [7, 8],
  [12, 13],
  [16, 17],
  [19, 20],
];

/** The placeholder lines of a demo page that show one note's highlight (none when it has no slot there). */
export function noteSlotLines(doc: Doc, noteId: string): number[] {
  const note = doc.notes.find((n) => n.id === noteId);
  if (!note?.quote || !note.page) return [];
  const i = sortedNotes(doc)
    .filter((n) => n.quote && n.page === note.page)
    .findIndex((n) => n.id === noteId);
  return i >= 0 && i < SLOTS.length ? SLOTS[i] : [];
}

/** Highlights and numbered markers for one page of a document without a real file. */
export function pageAnnotations(doc: Doc, page: number, pins: Map<string, number>) {
  const highlights = new Set<number>(page === 1 ? (doc.highlights ?? []) : []);
  const markers: [number, string][] = [];
  sortedNotes(doc)
    .filter((n) => n.quote && n.page === page)
    .slice(0, SLOTS.length)
    .forEach((n, i) => {
      SLOTS[i].forEach((l) => highlights.add(l));
      markers.push([SLOTS[i][0], String(pins.get(n.id) ?? i + 1)]);
    });
  return { highlights: [...highlights], markers };
}

/**
 * What the notes panel does once it opens: put the cursor in the composer ("Take notes"), bring one note into
 * view (a note linked from Details or Search), or start a note on a passage selected on the page ("Add note to
 * selection": the passage and its page go in the composer, the cursor in the note). Deep links, Back and
 * Forward only open it.
 */
export type NotesAsk = 'compose' | { note: string } | { passage: { quote: string; at: number; page: number } };

/** Route state of a link that opens the notes panel (`/doc/:id?panel=notes`) and asks it for one of the above. */
export type NotesLinkState = { takeNotes?: true; showNote?: string };

export function notesAskFrom(state: unknown): NotesAsk | null {
  const s = (state ?? null) as NotesLinkState | null;
  if (typeof s?.showNote === 'string') return { note: s.showNote };
  return s?.takeNotes ? 'compose' : null;
}

/** The id of a note's item in the notes panel. */
export const noteItemId = (noteId: string) => `note-${noteId}`;

/** The most recent note (by date, then the one added last). */
export function latestNote(doc: Doc): Note | undefined {
  let best: Note | undefined;
  for (const n of doc.notes) if (!best || n.createdAt >= best.createdAt) best = n;
  return best;
}

/** Notes as Markdown, saved next to the file and offered as a download. */
export function notesMarkdown(doc: Doc): string {
  const lines = [`# ${doc.title}`, '', `${doc.module ?? 'Unsorted'} · ${fmtDate(doc.date)} · ${doc.fileName}`, ''];
  for (const n of sortedNotes(doc)) {
    lines.push(`## ${n.page ? `Page ${n.page}` : 'Whole document'} · ${fmtDate(n.createdAt)}`, '');
    if (n.quote) lines.push(`> ${n.quote.replace(/\n+/g, ' ')}`, '');
    lines.push(n.text, '');
  }
  return lines.join('\n');
}

export function downloadText(fileName: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
