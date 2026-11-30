import { useId, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { ModuleChip } from '../../components/ModuleChip';
import { Owl } from '../../components/Owl/Owl';
import { SegmentedToggle } from '../../components/ViewToggle';
import { fmtDate, plural } from '../../lib/dates';
import { writeNotesToLibrary } from '../../lib/library';
import { actions } from '../../state/store';
import type { Doc, Note } from '../../state/types';
import { showToast } from '../../state/ui';
import { downloadText, notesMarkdown, sortedNotes } from './notes';
import { DocMenu } from './shared';
import { Icon } from '../../components/Icon';

type Scope = 'page' | 'all';

/** Notes Panel from 2.11 Document Notes (44:2380) and its empty state 2.11e (46:2411). Styles: DocumentViewer.css. */
export function NotesPanel({ doc, page, pins, onGoToPage }: { doc: Doc; page: number; pins: Map<string, number>; onGoToPage: (p: number) => void }) {
  const [scope, setScope] = useState<Scope>('all');
  const [draft, setDraft] = useState('');
  const [quote, setQuote] = useState<string | null>(null);
  const [quoteEditing, setQuoteEditing] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const selectionRef = useRef('');
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const draftId = useId();

  const all = sortedNotes(doc);
  const list = scope === 'all' ? all : all.filter((n) => n.page === page);

  const add = () => {
    const text = draft.trim();
    // Figma shows "Add note" enabled on an empty composer: with nothing typed it just puts the cursor there.
    if (!text) {
      draftRef.current?.focus();
      return;
    }
    const q = quote?.trim();
    actions.addNote(doc.id, { page, quote: q || undefined, text });
    setDraft('');
    setQuote(null);
    setQuoteEditing(false);
    draftRef.current?.focus();
  };

  const linkHighlight = () => {
    const picked = (selectionRef.current || window.getSelection()?.toString() || '').replace(/\s+/g, ' ').trim();
    selectionRef.current = '';
    if (picked) {
      setQuote(picked.slice(0, 240));
      setQuoteEditing(false);
    } else {
      setQuote((q) => q ?? '');
      setQuoteEditing(true);
    }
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
    setEditing(null);
  };

  const onNoteMenu = (n: Note, action: string) => {
    if (action === 'edit') setEditing({ id: n.id, text: n.text });
    else if (action === 'delete') {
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

      <div className="viewer-notes__composer" onClick={(e) => e.target === e.currentTarget && draftRef.current?.focus()}>
        <label htmlFor={draftId} className="visually-hidden">
          Note about page {page}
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
                maxLength={240}
                aria-label="Passage to link to this note"
                placeholder="Type or paste the passage you want to link"
                onChange={(e) => setQuote(e.target.value)}
                onBlur={() => quote.trim() && setQuoteEditing(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (quote.trim()) setQuoteEditing(false);
                    draftRef.current?.focus();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setQuote(null);
                    setQuoteEditing(false);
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
                setQuote(null);
                setQuoteEditing(false);
                draftRef.current?.focus();
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        <div className="viewer-notes__composer-actions">
          <ModuleChip label={`Page ${page}`} color="var(--color-text-muted)" />
          <button
            type="button"
            className="viewer-notes__link"
            onPointerDown={() => {
              selectionRef.current = window.getSelection()?.toString() ?? '';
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
          <p className="viewer-notes__empty-text">Highlight a passage or write a note above to keep it next to the file</p>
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
            return (
              <li key={n.id} className="viewer-notes__note">
                <div className="viewer-notes__meta">
                  {pin !== undefined && (
                    <span className="viewer-notes__pin">
                      <span aria-hidden="true">{pin}</span>
                      <span className="visually-hidden">Highlight {pin}</span>
                    </span>
                  )}
                  {n.page ? (
                    <button type="button" className="viewer-notes__page" onClick={() => onGoToPage(n.page!)} aria-label={`Go to page ${n.page}`}>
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
                    triggerLabel="Note options"
                    menuLabel="Note options"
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
                      className="viewer-notes__edit-input"
                      aria-label="Edit note"
                      autoFocus
                      value={editing.text}
                      onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          saveEdit();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditing(null);
                        }
                      }}
                    />
                    <div className="viewer-notes__edit-actions">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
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
