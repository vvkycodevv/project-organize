import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { ModuleChip } from '../../components/ModuleChip';
import { Owl } from '../../components/Owl/Owl';
import { SegmentedToggle } from '../../components/ViewToggle';
import { fmtDate, plural } from '../../lib/dates';
import { writeNotesToLibrary } from '../../lib/library';
import { actions } from '../../state/store';
import type { Doc, Note } from '../../state/types';
import { showToast } from '../../state/ui';
import { readDraft, writeDraft } from './drafts';
import { downloadText, noteItemId, notesMarkdown, sortedNotes, type NotesAsk } from './notes';
import { DocMenu } from './shared';
import { Icon } from '../../components/Icon';

type Scope = 'page' | 'all';

const optionsId = (noteId: string) => `note-options-${noteId}`;

/** Longest linked passage, the ellipsis included (the passage input has the same maxLength). */
const QUOTE_MAX = 240;

/** A long passage is cut at a word and ends in "…", so it never stops mid-word without a sign. */
function shortQuote(text: string): string {
  if (text.length <= QUOTE_MAX) return text;
  const cut = text.slice(0, QUOTE_MAX - 1);
  return `${(/\s/.test(text[QUOTE_MAX - 1]) ? cut : cut.replace(/\s+\S*$/, '')).trimEnd()}…`;
}

/**
 * The part of the current selection that lies on the page's own text (the PDF text layer or a text page),
 * or '' when none of it does. A drag that runs past the page is trimmed to the page, so marker digits,
 * the page number and the notes panel's own words never become a linked passage.
 */
function pageSelection(): string {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
  const host = document.querySelector('.viewer__stage .textLayer, .viewer__stage .text-page:not(.text-page--empty)');
  const range = sel.getRangeAt(0);
  if (!host || !range.intersectsNode(host)) return '';
  const page = document.createRange();
  page.selectNodeContents(host);
  if (range.compareBoundaryPoints(Range.START_TO_START, page) > 0) page.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, page) < 0) page.setEnd(range.endContainer, range.endOffset);
  if (page.collapsed) return '';
  // Read through the selection, which keeps the page's line breaks as spaces; the highlight shrinks to the page.
  sel.removeAllRanges();
  sel.addRange(page);
  return sel.toString();
}

/** True when all of `el` shows: inside the window and inside every box around it that clips (the page's scroller).
 *  Its scroll margin counts as part of it (a note's keeps room for its focus ring). */
function fullyInView(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const box = { top: rect.top - (parseFloat(style.scrollMarginTop) || 0), bottom: rect.bottom + (parseFloat(style.scrollMarginBottom) || 0) };
  let top = 0;
  let bottom = window.innerHeight;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowY === 'visible') continue;
    const clip = p.getBoundingClientRect();
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
  }
  return box.top >= top - 1 && box.bottom <= bottom + 1;
}

/** Notes Panel from 2.11 Document Notes (44:2380) and its empty state 2.11e (46:2411). Styles: DocumentViewer.css. */
export function NotesPanel({
  doc,
  page,
  pins,
  showPins,
  onGoToPage,
  ask,
  onAsked,
}: {
  doc: Doc;
  page: number;
  pins: Map<string, number>;
  /** Numbered pins only where the page draws the matching markers (demo pages). */
  showPins: boolean;
  onGoToPage: (p: number) => void;
  /** Set when the panel was opened to write a note or to show one: done once, then onAsked() clears it. */
  ask: NotesAsk | null;
  onAsked: () => void;
}) {
  const [scope, setScope] = useState<Scope>('all');
  // Unsaved text is kept per document (drafts.ts), so hiding the panel or leaving the viewer keeps it.
  const [saved] = useState(() => readDraft(doc.id));
  const [draft, setDraft] = useState(saved.text);
  const [quote, setQuote] = useState<string | null>(saved.quote);
  const [quotePage, setQuotePage] = useState<number | null>(saved.quotePage);
  const [quoteEditing, setQuoteEditing] = useState(saved.quoteEditing);
  const [editing, setEditing] = useState(saved.editing && doc.notes.some((n) => n.id === saved.editing?.id) ? saved.editing : null);
  const selectionRef = useRef('');
  const composerRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  // Counts the student's Edit choices: each one puts focus in the note's text box with the cursor after the text,
  // so typing adds to the note. Not on mount, so an edit restored from a draft does not take focus.
  const [editRequest, setEditRequest] = useState(0);
  const draftId = useId();

  useEffect(() => {
    if (!ask) return;
    // A frame later: arriving from another screen, the shell first scrolls the new screen to the top and focuses it.
    const frame = requestAnimationFrame(() => {
      onAsked();
      const note = ask === 'compose' ? null : document.getElementById(noteItemId(ask.note));
      const target = ask === 'compose' ? composerRef.current : note;
      // Stacked under the viewer (narrower windows) the panel opens below the fold: bring the composer or the note
      // up. Beside the viewer the composer is already in view, and the page stays where it is, header and all.
      if (target && !fullyInView(target)) target.scrollIntoView({ block: 'nearest' });
      (ask === 'compose' ? draftRef.current : note)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [ask, onAsked]);

  useEffect(() => {
    const el = editRef.current;
    if (!editRequest || !el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    // The textarea alone would leave Cancel and Save below the notes list's fold when the last note is edited.
    // Their row (with the caret line just above it) always fits, even when the note is taller than the list.
    const actions = el.closest('.viewer-notes__edit')?.querySelector<HTMLElement>('.viewer-notes__edit-actions');
    const list = el.closest<HTMLElement>('.viewer-notes__list');
    if (!actions) return;
    if (list && getComputedStyle(list).overflowY !== 'visible') {
      // Beside the viewer the list scrolls on its own: scroll only the list, so the page stays where it is
      // (scrollIntoView would also move the page on shorter windows). 6px leaves room for the focus rings.
      const over = actions.getBoundingClientRect().bottom + 6 - (list.getBoundingClientRect().bottom - list.clientTop);
      if (over > 0) list.scrollTop += over;
    } else actions.scrollIntoView({ block: 'nearest' });
  }, [editRequest]);

  useEffect(() => {
    writeDraft(doc.id, { text: draft, quote, quotePage, quoteEditing, editing });
  }, [doc.id, draft, quote, quotePage, quoteEditing, editing]);

  // A note being edited that was deleted meanwhile (another tab) has nothing left to edit.
  if (editing && !doc.notes.some((n) => n.id === editing.id)) setEditing(null);

  const all = sortedNotes(doc);
  const list = scope === 'all' ? all : all.filter((n) => n.page === page);
  // A linked passage belongs to the page it was picked or typed on, even after paging on. Until the typed
  // passage has text the note is about the page on screen. The chip, the label and add() all use this.
  const notePage = quote?.trim() && quotePage ? quotePage : page;

  const clearQuote = () => {
    setQuote(null);
    setQuotePage(null);
    setQuoteEditing(false);
  };

  const add = () => {
    const text = draft.trim();
    // Figma shows "Add note" enabled on an empty composer: with nothing typed it just puts the cursor there.
    if (!text) {
      draftRef.current?.focus();
      return;
    }
    actions.addNote(doc.id, { page: notePage, quote: quote?.trim() || undefined, text });
    setDraft('');
    clearQuote();
    draftRef.current?.focus();
  };

  const linkHighlight = () => {
    // Demo documents draw placeholder lines with no text to select: the student types the passage.
    const picked = doc.hasFile ? (selectionRef.current || pageSelection()).replace(/\s+/g, ' ').trim() : '';
    selectionRef.current = '';
    if (picked) {
      setQuote(shortQuote(picked));
      setQuotePage(page);
      setQuoteEditing(false);
    } else {
      // Typing a passage: its page is set when the first text goes in (the student may page on first).
      setQuote((q) => q ?? '');
      setQuoteEditing(true);
    }
  };

  /** Leaves note editing and puts focus back on that note's "..." button (not on the page body). */
  const stopEditing = (noteId: string) => {
    document.getElementById(optionsId(noteId))?.focus();
    setEditing(null);
  };

  /**
   * A note's "Page N". Stacked under the viewer (narrower windows) the page can be off screen above the notes, so the
   * viewer comes into view from its top, where the page starts.
   */
  const goToPage = (p: number) => {
    onGoToPage(p);
    const stage = document.querySelector<HTMLElement>('.viewer__stage');
    if (stage && !fullyInView(stage)) stage.closest('.viewer__panel')?.scrollIntoView({ block: 'start' });
  };

  const exportMd = () => {
    const md = notesMarkdown(doc);
    const base = doc.title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'notes';
    downloadText(`${base}.notes.md`, md);
    void writeNotesToLibrary(doc, md).then((saved) =>
      showToast({ text: saved ? 'Notes exported and saved next to the file' : 'Notes exported as .md' }),
    );
  };

  const saveEdit = () => {
    if (!editing || !editing.text.trim()) return;
    actions.updateNote(doc.id, editing.id, editing.text.trim());
    stopEditing(editing.id);
  };

  const onNoteMenu = (n: Note, action: string) => {
    if (action === 'edit') {
      // Choosing Edit again on the note being edited keeps the text typed so far.
      if (editing?.id !== n.id) setEditing({ id: n.id, text: n.text });
      setEditRequest((r) => r + 1);
    } else if (action === 'delete') {
      actions.deleteNote(doc.id, n.id);
      if (editing?.id === n.id) setEditing(null);
      showToast({ text: 'Note deleted' }, 4000);
      draftRef.current?.focus();
    }
  };

  return (
    <aside className="viewer-notes" aria-labelledby="viewer-notes-title">
      <div className="viewer-notes__header">
        <h2 id="viewer-notes-title" className="viewer-notes__title">
          Notes
        </h2>
        {/* A plain span's aria-label is ignored, so the spoken count is visually hidden text. */}
        <span className="viewer-notes__count">
          <span aria-hidden="true">{doc.notes.length}</span>
          <span className="visually-hidden">{plural(doc.notes.length, 'note')}</span>
        </span>
        <span className="viewer-notes__spacer" />
        <SegmentedToggle<Scope>
          label="Show notes for"
          className="segmented--small viewer-notes__scope"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'page', label: 'This page' },
            { value: 'all', label: 'All pages' },
          ]}
        />
      </div>

      <div className="viewer-notes__composer" ref={composerRef} onClick={(e) => e.target === e.currentTarget && draftRef.current?.focus()}>
        <label htmlFor={draftId} className="visually-hidden">
          Note about page {notePage}
        </label>
        <textarea
          id={draftId}
          ref={draftRef}
          className="viewer-notes__input"
          rows={1}
          value={draft}
          placeholder="Write a note about this page"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              add();
            }
          }}
        />
        {quote !== null && (
          <div className="viewer-notes__quote viewer-notes__quote--draft">
            <span className="viewer-notes__quote-bar" aria-hidden="true" />
            {quoteEditing ? (
              <input
                className="viewer-notes__quote-input"
                value={quote}
                autoFocus
                maxLength={QUOTE_MAX}
                aria-label="Passage to link to this note"
                placeholder="Type or paste the passage you want to link"
                onChange={(e) => {
                  const next = e.target.value;
                  if (!quote.trim() && next.trim()) setQuotePage(page);
                  setQuote(next);
                }}
                onBlur={() => quote.trim() && setQuoteEditing(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (quote.trim()) setQuoteEditing(false);
                    draftRef.current?.focus();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    clearQuote();
                    draftRef.current?.focus();
                  }
                }}
              />
            ) : (
              <button type="button" className="viewer-notes__quote-text" onClick={() => setQuoteEditing(true)} aria-label={`Linked passage: ${quote}. Edit`}>
                "{quote}"
              </button>
            )}
            <button
              type="button"
              className="viewer-notes__quote-remove"
              aria-label="Remove linked highlight"
              onClick={() => {
                clearQuote();
                draftRef.current?.focus();
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        <div className="viewer-notes__composer-actions">
          <ModuleChip label={`Page ${notePage}`} color="var(--color-text-muted)" />
          <button
            type="button"
            className="viewer-notes__link"
            onPointerDown={() => {
              selectionRef.current = doc.hasFile ? pageSelection() : '';
            }}
            onClick={linkHighlight}
          >
            <Icon name="plus" />
            Link highlight
          </button>
          <span className="viewer-notes__spacer" />
          <Button variant="primary" onClick={add}>
            Add note
          </Button>
        </div>
      </div>

      {doc.notes.length === 0 ? (
        <div className="viewer-notes__empty">
          <Owl mood="idle" size={96} />
          <p className="viewer-notes__empty-title">No notes on this file yet</p>
          <p className="viewer-notes__empty-text">Write a note above, or select a passage on the page to link it. Notes are saved with this document.</p>
        </div>
      ) : (
        <ul className="viewer-notes__list" aria-label={scope === 'all' ? 'Notes on all pages' : `Notes on page ${page}`}>
          {list.length === 0 && (
            <li className="viewer-notes__none">
              No notes on page {page} yet.{' '}
              <button type="button" className="viewer-notes__none-link" onClick={() => setScope('all')}>
                Show all pages
              </button>
            </li>
          )}
          {list.map((n) => {
            const pin = pins.get(n.id);
            const isEditing = editing?.id === n.id;
            // Focusable from script only: a note linked from Details or Search takes focus when it is brought into view.
            return (
              <li key={n.id} id={noteItemId(n.id)} className="viewer-notes__note" tabIndex={-1}>
                <div className="viewer-notes__meta">
                  {showPins && pin !== undefined && (
                    <span className="viewer-notes__pin">
                      <span aria-hidden="true">{pin}</span>
                      <span className="visually-hidden">Highlight {pin}</span>
                    </span>
                  )}
                  {n.page ? (
                    <button type="button" className="viewer-notes__page" onClick={() => goToPage(n.page!)} aria-label={`Go to page ${n.page}`}>
                      Page {n.page}
                    </button>
                  ) : (
                    <span className="viewer-notes__page">Whole document</span>
                  )}
                  <span className="viewer-notes__spacer" />
                  <span className="viewer-notes__date">{fmtDate(n.createdAt)}</span>
                  <DocMenu
                    align="end"
                    trigger="..."
                    triggerClass="viewer-notes__more"
                    triggerId={optionsId(n.id)}
                    triggerLabel={noteOptionsLabel(n)}
                    menuLabel={noteOptionsLabel(n)}
                    items={[
                      { value: 'edit', label: 'Edit' },
                      { value: 'delete', label: 'Delete', danger: true },
                    ]}
                    onSelect={(v) => onNoteMenu(n, v)}
                  />
                </div>
                {n.quote && (
                  <div className="viewer-notes__quote">
                    <span className="viewer-notes__quote-bar" aria-hidden="true" />
                    <p className="viewer-notes__quote-copy">"{n.quote}"</p>
                  </div>
                )}
                {isEditing ? (
                  <div className="viewer-notes__edit">
                    <textarea
                      ref={editRef}
                      className="viewer-notes__edit-input"
                      aria-label="Edit note"
                      value={editing.text}
                      onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          saveEdit();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          stopEditing(n.id);
                        }
                      }}
                    />
                    <div className="viewer-notes__edit-actions">
                      <Button size="sm" variant="ghost" onClick={() => stopEditing(n.id)}>
                        Cancel
                      </Button>
                      <Button size="sm" variant="primary" disabled={!editing.text.trim()} onClick={saveEdit}>
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="viewer-notes__text">{n.text}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="viewer-notes__footer">
        <span>Saved with this document</span>
        <span className="viewer-notes__spacer" />
        <button type="button" className="viewer-notes__export" disabled={!doc.notes.length} onClick={exportMd}>
          Export as .md
        </button>
      </div>
    </aside>
  );
}

/** "Options for note on page 2: Ask about the …", so each note's "..." button has its own name. */
function noteOptionsLabel(n: Note): string {
  const text = n.text.replace(/\s+/g, ' ').trim();
  const snippet = text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text;
  return `Options for note on ${n.page ? `page ${n.page}` : 'the whole document'}: ${snippet}`;
}
