import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Button, ButtonLink } from '../components/Button';
import { DocPreview } from '../components/DocPreview';
import { Input } from '../components/Input';
import { ModuleChip } from '../components/ModuleChip';
import { ModuleSelect } from '../components/ModuleSelect';
import { NewModuleDialog } from '../components/NewModuleDialog';
import { Owl } from '../components/Owl/Owl';
import { DATE_FORMAT_HINT, fmtDate, parseDisplayDate, plural, readDate, weekOfMost } from '../lib/dates';
import { writeToLibrary } from '../lib/library';
import { kindLabel, plainMarkdownLine } from '../lib/sorter';
import { dateNote, reasonForDate, titleNote } from './doc/reason';
import { removeWithUndo } from '../state/removal';
import { useSorting, type SortJob } from '../state/sorting';
import { actions, docById, findModule, getState, moduleColor, suggestedDocs, unsortedDocs, useAppState, DEFAULT_SETTINGS } from '../state/store';
import { owlNotSure, showToast, useCornerOwl } from '../state/ui';
import { revealFiled } from '../app/dropFlow';
import type { AppState, Doc, Module, ModuleGuess } from '../state/types';
import './SortReview.css';

/** What the student has typed in a row, before it is saved. */
type Draft = { module: string | null; date: string; title: string };
type Values = Pick<Doc, 'module' | 'date' | 'title'>;

/**
 * Did the sorter find the date (in the name or text, from a week number, or the file date)?
 * Documents sorted before the source was recorded count as found when the date is not the drop day.
 */
function hasFoundDate(doc: Doc): boolean {
  return doc.dateSource ? doc.dateSource !== 'drop' : doc.date !== doc.droppedAt;
}

function initialDraft(doc: Doc): Draft {
  if (doc.module) return { module: doc.module, date: fmtDate(doc.date), title: doc.title };
  // Unsorted rows start with the date the owl found. The field stays blank when it only had the drop day (Figma 2.7).
  return { module: null, date: hasFoundDate(doc) ? fmtDate(doc.date) : '', title: doc.title };
}

/** The usual double-click time (Windows and macOS default). */
const DOUBLE_CLICK_MS = 500;

const fileId = (docId: string) => `sort-review-file-${docId}`;
const selectId = (docId: string) => `sort-review-module-${docId}`;
const dateId = (docId: string) => `sort-review-date-${docId}`;
const confirmId = (docId: string) => `sort-review-confirm-${docId}`;

/**
 * Latest drop day first, and within a day in the order the files were dropped, as on the Drop page and in Figma.
 * addedAt follows the drop order (set from the drop, not from when reading finished), so the order is the same
 * after a reload or another drop; the position in the drop list only breaks ties.
 */
function reviewOrder(jobs: SortJob[]) {
  const pos = new Map(jobs.map((j, i) => [j.docId, i]));
  return (a: Doc, b: Doc) =>
    b.droppedAt.localeCompare(a.droppedAt) || a.addedAt - b.addedAt || (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1);
}

/**
 * Where the date in the row's field came from ("Week 9, from W09 in the file name"), while the field still shows
 * what the owl found; nothing once the student types another date.
 */
function dateHint(doc: Doc, draft: Draft): string | null {
  const shown = draft.date.trim();
  if (!initialDraft(doc).date) return !shown && doc.dateSource === 'drop' ? 'No date found in the file' : null;
  return parseDisplayDate(shown) === doc.date ? dateNote(doc) : null;
}

/** Where the title came from ("Taken from page 1. You can rename it."), until the student renames it. */
function titleHint(doc: Doc, draft: Draft): string | null {
  return draft.title.trim() === doc.title ? titleNote(doc) : null;
}

/** A date is needed once the row has a module (suggested rows always have one). */
function dateError(draft: Draft): string | null {
  const text = draft.date.trim();
  if (!text) return draft.module ? 'Add a date as dd/mm/yyyy.' : null;
  // A date in the right shape that can't be (31/02/2026, 10/11/0026) says what to fix.
  const { error } = readDate(text);
  return error === DATE_FORMAT_HINT ? 'Use the format dd/mm/yyyy.' : error;
}

type Missing = 'module' | 'date' | 'both';
function missingOf(draft: Draft): Missing | null {
  const noModule = !draft.module;
  const noDate = !parseDisplayDate(draft.date);
  return noModule && noDate ? 'both' : noModule ? 'module' : noDate ? 'date' : null;
}
const NEEDS: Record<Missing, string> = { module: 'a module', date: 'a date', both: 'a module and a date' };

/** "kickoff_W03.md still needs a date", "3 files still need a module", "2 files still need a module or a date". */
function stillNeeds(waiting: { doc: Doc; missing: Missing }[]): string {
  if (waiting.length === 1) return `${waiting[0].doc.fileName} still needs ${NEEDS[waiting[0].missing]}`;
  // One wording for all only when every file lacks the same thing; otherwise name both.
  const kinds = new Set(waiting.map((w) => w.missing));
  const what = kinds.size === 1 ? NEEDS[waiting[0].missing] : 'a module or a date';
  return `${waiting.length} files still need ${what}`;
}

/** Scanned files have no text layer, and scanner / phone names give them away. */
function kindText(doc: Doc): string {
  if (doc.kind === 'PDF' && (!doc.firstText || /^(scan|img|image|photo|dsc|pxl)[\s_-]?\d/i.test(doc.fileName))) return 'Scanned PDF';
  return kindLabel(doc.kind);
}

/** The owl's best guess among the modules that are still active. */
function activeGuesses(state: AppState, doc: Doc): ModuleGuess[] {
  return doc.guesses.filter((g) => {
    const m = findModule(state, g.code);
    return !!m && !m.archived;
  });
}

function focusModuleSelect(docId: string) {
  const el = document.getElementById(selectId(docId)) as (HTMLSelectElement & { showPicker?: () => void }) | null;
  if (!el) return;
  el.focus();
  try {
    el.showPicker?.();
  } catch {
    // showPicker needs a user gesture and is not available everywhere; focus is enough.
  }
}

/** 2.7 Sort Review (144:2721) and 2.7e Sort Review / All clear (144:2735). */
export function SortReview() {
  const state = useAppState();
  const order = reviewOrder(useSorting().jobs);
  const suggested = suggestedDocs(state).sort(order);
  const unsorted = unsortedDocs(state).sort(order);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The row whose "New module…" dialog is open. */
  const [newFor, setNewFor] = useState<string | null>(null);
  // Filing or removing takes the focused row away; focus then moves to the row that takes its place, or to All clear.
  const focusAfterFiling = useRef<string | null>(null);
  /** When Remove last removed a file (the click's timeStamp). */
  const removedAt = useRef(-Infinity);
  const [filedHere, setFiledHere] = useState(false);
  useEffect(() => {
    const id = focusAfterFiling.current;
    if (!id) return;
    focusAfterFiling.current = null;
    document.getElementById(id)?.focus();
  });

  useCornerOwl(unsorted.length ? 'confused' : 'idle', unsorted.length ? owlNotSure(unsorted.length) : 'Drop files on me');

  if (!suggested.length && !unsorted.length) return <AllClear focusHeading={filedHere} />;

  const draftOf = (doc: Doc) => {
    const d = drafts[doc.id] ?? initialDraft(doc);
    // A module renamed or removed since it was picked (maybe in another tab) can't be filed to: pick again.
    return d.module && !state.modules.some((m) => m.code === d.module) ? { ...d, module: null } : d;
  };
  const patch = (doc: Doc, p: Partial<Draft>) => setDrafts((d) => ({ ...d, [doc.id]: { ...(d[doc.id] ?? initialDraft(doc)), ...p } }));
  const touch = (id: string) => setTouched((t) => (t[id] ? t : { ...t, [id]: true }));

  // Rows in page order: Suggested above Unsorted.
  const rows = [...suggested, ...unsorted];
  // Before the student picks a row the preview shows the first unsorted file with no row highlight, as in Figma.
  const selected = rows.find((d) => d.id === selectedId) ?? unsorted[0] ?? suggested[0];
  const modulesFor = (draft: Draft) => state.modules.filter((m) => !m.archived || m.code === draft.module);

  /** Values to store for a row, or null when the row is not complete yet. */
  const resolve = (doc: Doc, d: Draft = draftOf(doc)): Values | null => {
    const iso = parseDisplayDate(d.date);
    if (!d.module || !iso) return null;
    return { module: d.module, date: iso, title: d.title.trim() || doc.title };
  };

  const forget = (ids: string[]) => {
    setDrafts((d) => {
      const next = { ...d };
      for (const id of ids) delete next[id];
      return next;
    });
  };

  const store = (doc: Doc, values: Values) => {
    // The owl's reason no longer applies once the student chose the module ("You filed it in …").
    if (!doc.module) actions.updateDoc(doc.id, { ...values, confirmed: true, isNew: true, reason: '' });
    else actions.confirmDoc(doc.id, values.module !== doc.module ? { ...values, reason: '' } : { ...values, reason: reasonForDate(doc, values.date) });
    void writeToLibrary({ ...doc, ...values, confirmed: true });
  };

  /**
   * Before rows are filed or removed: the next row stays selected and gets focus (the one after, else the one
   * before), on its Confirm or module picker after filing, on its file name after a removal.
   */
  const moveOnFrom = (ids: string[], to: 'action' | 'file' = 'action') => {
    const gone = new Set(ids);
    const at = rows.findIndex((d) => gone.has(d.id));
    const next = rows.slice(at + 1).find((d) => !gone.has(d.id)) ?? rows.slice(0, at).reverse().find((d) => !gone.has(d.id));
    if (next) {
      setSelectedId(next.id);
      focusAfterFiling.current = to === 'file' ? fileId(next.id) : next.module ? confirmId(next.id) : selectId(next.id);
    }
    setFiledHere(true);
  };

  /**
   * Remove: the file leaves the library (not only this list). The toast's Undo puts it back in its place, with
   * what was typed in its row, and focus returns to it. The next row slides up at once, so the second click of a
   * double-click would land on its Remove: that click is ignored (and a removal made while Undo is still offered
   * joins the same Undo, removal.ts).
   */
  const removeRow = (doc: Doc, e: MouseEvent) => {
    if (e.detail > 1 || e.timeStamp - removedAt.current < DOUBLE_CLICK_MS) return;
    removedAt.current = e.timeStamp;
    moveOnFrom([doc.id], 'file');
    removeWithUndo(doc.id, {
      onUndo: (d) => {
        setSelectedId(d.id);
        focusAfterFiling.current = fileId(d.id);
      },
    });
  };

  /** Point at what is missing: the module picker, else the date field with its message. */
  const showMissing = (doc: Doc, draft: Draft) => {
    touch(doc.id);
    setSelectedId(doc.id);
    if (!draft.module) focusModuleSelect(doc.id);
    else document.getElementById(dateId(doc.id))?.focus();
  };

  /** Save, Confirm and "Put in": file the row, or show what it still needs. */
  const fileRow = (doc: Doc, change: Partial<Draft> = {}) => {
    const draft = { ...draftOf(doc), ...change };
    const values = resolve(doc, draft);
    if (!values) {
      if (change.module) patch(doc, change);
      showMissing(doc, draft);
      return;
    }
    moveOnFrom([doc.id]);
    store(doc, values);
    revealFiled([values.module]);
    forget([doc.id]);
    showToast({ text: `Filed to ${values.module} > ${fmtDate(values.date)} > ${values.title}`, actionLabel: 'View', actionTo: `/doc/${doc.id}` });
  };

  const putInTopGuess = (doc: Doc) => {
    const top = activeGuesses(state, doc)[0];
    if (!top) {
      setSelectedId(doc.id);
      focusModuleSelect(doc.id);
      return;
    }
    fileRow(doc, { module: top.code });
  };

  const confirmAll = () => {
    // A suggested row with a broken date, or whose module was renamed or removed, blocks everything,
    // so nothing is filed with a date or module the student did not mean.
    const broken = suggested.find((doc) => !resolve(doc));
    if (broken) {
      const draft = draftOf(broken);
      if (!draft.module) showToast({ text: `${broken.fileName} needs a module` });
      showMissing(broken, draft);
      return;
    }
    const filed: Doc[] = [];
    const waiting: { doc: Doc; missing: Missing }[] = [];
    for (const doc of rows) {
      const values = resolve(doc);
      if (values) filed.push(doc);
      else waiting.push({ doc, missing: missingOf(draftOf(doc)) ?? 'both' });
    }
    if (!waiting.length) setFiledHere(true);
    const patches: Record<string, Partial<Doc>> = {};
    for (const doc of filed.filter((d) => d.module)) {
      const values = resolve(doc)!;
      patches[doc.id] = values.module !== doc.module ? { ...values, reason: '' } : { ...values, reason: reasonForDate(doc, values.date) };
    }
    // "View" opens the Timeline on the week of the values just filed (dates edited in the rows count).
    const week = weekOfMost(
      filed.map((doc) => resolve(doc)!),
      state.settings.semesterStart,
      state.settings.semesterWeeks,
    );
    actions.confirmAll(patches);
    for (const doc of filed) {
      const values = resolve(doc)!;
      if (!doc.module) actions.updateDoc(doc.id, { ...values, confirmed: true, isNew: true, reason: '' });
      void writeToLibrary({ ...doc, ...values, confirmed: true });
    }
    revealFiled(filed.map((doc) => resolve(doc)!.module));
    forget(filed.map((d) => d.id));
    if (waiting.length) {
      for (const { doc } of waiting) touch(doc.id);
      const need = stillNeeds(waiting);
      showToast({ text: filed.length ? `${plural(filed.length, 'file')} filed · ${need}` : need });
      showMissing(waiting[0].doc, draftOf(waiting[0].doc));
    } else if (filed.length) {
      showToast({ text: `${plural(filed.length, 'file')} filed`, actionLabel: 'View', actionTo: '/timeline', ...(week ? { actionState: { week } } : {}) });
    }
  };

  // The preview follows the row the student clicks or edits, or whose file name they press (the keyboard way),
  // not keyboard focus passing through other rows, so its buttons act on the row the student chose.
  const rowProps = (doc: Doc) => ({
    onClick: () => setSelectedId(doc.id),
    onPatch: (p: Partial<Draft>) => {
      patch(doc, p);
      setSelectedId(doc.id);
    },
    onTouch: () => touch(doc.id),
    onSubmit: (e: FormEvent) => {
      e.preventDefault();
      fileRow(doc);
    },
    onNew: () => {
      setSelectedId(doc.id);
      setNewFor(doc.id);
    },
    onRemove: (e: MouseEvent) => removeRow(doc, e),
  });
  const newForDoc = rows.find((d) => d.id === newFor);

  return (
    <div className="page sort-review">
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Sort Review</h1>
          <p className="page-header__sub">Quick check before they get filed</p>
        </div>
        <Button variant="primary" onClick={confirmAll}>
          Confirm all
        </Button>
      </header>

      <div className="sort-review__split">
        <div className="sort-review__list">
          {suggested.length > 0 && (
            <section className="sort-review__group" aria-labelledby="sort-review-suggested">
              <h2 id="sort-review-suggested" className="sort-review__group-title">
                Suggested ({suggested.length})
              </h2>
              <div className="sort-review__labels" aria-hidden="true">
                <span className="sort-review__file">File</span>
                <span className="sort-review__module">Module</span>
                <span className="sort-review__date">Date</span>
                <span className="sort-review__title">Title</span>
                <span className="sort-review__actions" />
              </div>
              {suggested.map((doc) => (
                <ReviewRow
                  key={doc.id}
                  doc={doc}
                  draft={draftOf(doc)}
                  modules={modulesFor(draftOf(doc))}
                  selected={doc.id === selectedId}
                  previewed={doc.id === selected?.id}
                  showErrors={!!touched[doc.id]}
                  {...rowProps(doc)}
                />
              ))}
            </section>
          )}

          {unsorted.length > 0 && (
            <section className="sort-review__group" aria-labelledby="sort-review-unsorted">
              <h2 id="sort-review-unsorted" className="sort-review__group-title">
                Unsorted ({unsorted.length})
              </h2>
              {!suggested.length && (
                <div className="sort-review__labels" aria-hidden="true">
                  <span className="sort-review__file">File</span>
                  <span className="sort-review__module">Module</span>
                  <span className="sort-review__date">Date</span>
                  <span className="sort-review__title">Title</span>
                  <span className="sort-review__actions" />
                </div>
              )}
              {unsorted.map((doc) => (
                <ReviewRow
                  key={doc.id}
                  doc={doc}
                  draft={draftOf(doc)}
                  modules={modulesFor(draftOf(doc))}
                  selected={doc.id === selectedId}
                  previewed={doc.id === selected?.id}
                  showErrors={!!touched[doc.id]}
                  unsorted
                  suggestion={activeGuesses(state, doc)[0]?.code}
                  onPut={() => putInTopGuess(doc)}
                  {...rowProps(doc)}
                />
              ))}
            </section>
          )}

          <FilingPreview state={state} docs={rows} draftOf={draftOf} />
        </div>

        {selected && (
          <FilePreview
            key={selected.id}
            doc={selected}
            draftModule={draftOf(selected).module}
            state={state}
            onConfirm={() => fileRow(selected)}
            onPut={() => putInTopGuess(selected)}
            onPick={() => {
              setSelectedId(selected.id);
              focusModuleSelect(selected.id);
            }}
          />
        )}
      </div>

      <NewModuleDialog
        open={!!newFor}
        onClose={() => setNewFor(null)}
        description={newForDoc ? `${newForDoc.fileName} goes in it` : 'Files you drop can be sorted into it'}
        onAdded={(m) => {
          // The new module is picked in the row, as picking an existing one would; focus returns to that picker.
          const doc = docById(getState(), newFor ?? undefined);
          if (doc) patch(doc, { module: m.code });
        }}
      />
    </div>
  );
}

type RowProps = {
  doc: Doc;
  draft: Draft;
  modules: Module[];
  selected: boolean;
  /** Shown in the preview: the selected row, or the first unsorted one before the student picks a row. */
  previewed: boolean;
  unsorted?: boolean;
  /** The owl's best guess for an unsorted row, offered as "Put in X" under the module picker. */
  suggestion?: string;
  showErrors: boolean;
  onPatch: (p: Partial<Draft>) => void;
  onTouch: () => void;
  onClick: () => void;
  onPut?: () => void;
  onSubmit: (e: FormEvent) => void;
  /** "New module…" in the module picker. */
  onNew: () => void;
  onRemove: (e: MouseEvent) => void;
};

/** Review Row (44:1256 suggested, 44:1276 unsorted). Enter in any field confirms the row. */
function ReviewRow({
  doc,
  draft,
  modules,
  selected,
  previewed,
  unsorted,
  suggestion,
  showErrors,
  onPatch,
  onTouch,
  onClick,
  onPut,
  onSubmit,
  onNew,
  onRemove,
}: RowProps) {
  const error = showErrors ? dateError(draft) : null;
  const errId = `sort-review-date-err-${doc.id}`;
  const dateNoteText = error ? null : dateHint(doc, draft);
  const dateNoteId = `sort-review-date-note-${doc.id}`;
  const titleNoteText = titleHint(doc, draft);
  const titleNoteId = `sort-review-title-note-${doc.id}`;
  const offer = unsorted && suggestion && !draft.module && onPut ? suggestion : null;
  return (
    <form
      className={`sort-review__row${unsorted ? ' sort-review__row--unsorted' : ''}${selected ? ' sort-review__row--selected' : ''}`}
      onClick={onClick}
      onSubmit={onSubmit}
      noValidate
    >
      {/* The keyboard way to choose the row for the preview; the click reaches the row's own handler. */}
      <button
        type="button"
        id={fileId(doc.id)}
        className="sort-review__file"
        title={doc.fileName}
        aria-label={`Show ${doc.fileName} in the preview`}
        aria-current={previewed || undefined}
      >
        {doc.fileName}
      </button>
      <div className="sort-review__module">
        <ModuleSelect
          id={selectId(doc.id)}
          look="chip"
          modules={modules}
          value={draft.module}
          onChange={(code) => onPatch({ module: code })}
          onNew={onNew}
          placeholder="Pick a module"
          aria-label={`Module for ${doc.fileName}`}
        />
        {offer && (
          <button
            type="button"
            className="sort-review__put"
            aria-label={`Put in ${offer}: ${doc.fileName}`}
            onClick={(e: MouseEvent) => {
              // Filing moves the selection on; the row's own click handler must not pull it back.
              e.stopPropagation();
              onPut!();
            }}
          >
            Put in {offer}
          </button>
        )}
      </div>
      <div className="sort-review__date">
        <Input
          id={dateId(doc.id)}
          value={draft.date}
          placeholder="dd/mm/yyyy"
          autoComplete="off"
          aria-label={`Date for ${doc.fileName}`}
          aria-describedby={error ? errId : dateNoteText ? dateNoteId : undefined}
          invalid={!!error}
          onChange={(e) => onPatch({ date: e.target.value })}
          onBlur={onTouch}
        />
        {error && (
          <span className="sort-review__error" id={errId} role="alert">
            {error}
          </span>
        )}
        {dateNoteText && (
          <span className="sort-review__note" id={dateNoteId}>
            {dateNoteText}
          </span>
        )}
      </div>
      <div className="sort-review__title">
        <Input
          value={draft.title}
          aria-label={`Title for ${doc.fileName}`}
          aria-describedby={titleNoteText ? titleNoteId : undefined}
          autoComplete="off"
          onChange={(e) => onPatch({ title: e.target.value })}
        />
        {titleNoteText && (
          <span className="sort-review__note" id={titleNoteId}>
            {titleNoteText}
          </span>
        )}
      </div>
      <div className="sort-review__actions">
        {/* Always enabled: pressing it with something missing points at the field that needs it. */}
        <Button type="submit" variant="secondary" className="sort-review__action" id={unsorted ? undefined : confirmId(doc.id)}>
          {unsorted ? 'Save' : 'Confirm'}
        </Button>
        <button
          type="button"
          className="sort-review__remove"
          aria-label={`Remove ${doc.fileName} from your library`}
          title="Remove from your library"
          onClick={(e: MouseEvent) => {
            // Removing moves the selection on; the row's own click handler must not pull it back.
            e.stopPropagation();
            onRemove(e);
          }}
        >
          Remove
        </button>
      </div>
    </form>
  );
}

/** Filing Preview (66:2481): Module > Date > Title for every row, as it will land in the library. */
function FilingPreview({ state, docs, draftOf }: { state: AppState; docs: Doc[]; draftOf: (d: Doc) => Draft }) {
  const libraryFolder = state.settings.libraryLabel !== DEFAULT_SETTINGS.libraryLabel ? state.settings.libraryLabel : null;
  // Only real files are saved in the folder. Demo documents have no file, so they are never written there.
  const withFile = docs.filter((d) => d.hasFile).length;
  const where = !libraryFolder
    ? ', kept in this browser'
    : !withFile
      ? ', kept in this browser (demo documents have no file)'
      : withFile < docs.length
        ? `, also saved in ${libraryFolder}, except demo documents`
        : `, also saved in ${libraryFolder}`;
  return (
    <section className="sort-review__filing" aria-labelledby="sort-review-filing">
      <div className="sort-review__filing-head">
        <h2 id="sort-review-filing" className="sort-review__filing-title">
          Where they'll be filed
        </h2>
        <p className="sort-review__filing-sub">
          Module {'>'} Date {'>'} Title
          {where}
        </p>
      </div>
      <ul className="sort-review__paths">
        {docs.map((doc) => {
          const d = draftOf(doc);
          if (!d.module) {
            return (
              <li key={doc.id} className="sort-review__path sort-review__path--waiting">
                {doc.fileName} waits here until you pick a module
              </li>
            );
          }
          const iso = parseDisplayDate(d.date);
          return (
            <li key={doc.id} className="sort-review__path">
              <span
                className="sort-review__path-code"
                style={{ color: `color-mix(in oklab, ${moduleColor(state, d.module)} var(--module-text-mix, 100%), black)` }}
              >
                {d.module}
              </span>
              <span className="sort-review__path-sep" aria-hidden="true">
                {'>'}
              </span>
              <span className={`sort-review__path-date${iso ? '' : ' sort-review__path-date--missing'}`}>{iso ? fmtDate(iso) : 'dd/mm/yyyy'}</span>
              <span className="sort-review__path-sep" aria-hidden="true">
                {'>'}
              </span>
              <span className="sort-review__path-name">
                {(d.title.trim() || doc.title) + '.' + doc.kind.toLowerCase()}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** File Preview (63:2438): what the owl saw on page 1 and where it thinks the file belongs. */
function FilePreview({
  doc,
  draftModule,
  state,
  onConfirm,
  onPut,
  onPick,
}: {
  doc: Doc;
  draftModule: string | null;
  state: AppState;
  onConfirm: () => void;
  onPut: () => void;
  onPick: () => void;
}) {
  const guesses = activeGuesses(state, doc);
  const top = guesses[0];
  // The module the student picked in the row wins: the file is saved as "Where they'll be filed" shows it,
  // like the row's own button (the row also stops offering "Put in" then). A suggested file already in
  // the owl's module is confirmed, not "put in" the module it is in.
  const own = !!draftModule && draftModule !== top?.code;
  const confirm = own || (!!doc.module && (!top || draftModule === top.code));
  const confirmLabel = doc.module ? 'Confirm' : 'Save';
  // Once the row has a module (the owl's guess or one the student picked), the student picks another one.
  const another = !!top || !!draftModule;
  const firstText = doc.kind === 'MD' && doc.firstText ? plainMarkdownLine(doc.firstText) : doc.firstText;
  return (
    <aside className="sort-review__preview" aria-label={`Preview of ${doc.fileName}`}>
      <div className="sort-review__preview-head">
        <h2 className="sort-review__preview-name" title={doc.fileName}>
          {doc.fileName}
        </h2>
        <p className="sort-review__preview-meta">
          {kindText(doc)} · {plural(doc.pages, 'page')} · dropped {fmtDate(doc.droppedAt)}
        </p>
      </div>
      <div className="sort-review__stage">
        <div className="sort-review__paper">
          <DocPreview doc={doc} page={1} showPageNumber={false} highlights={doc.highlights ?? (doc.firstText ? [1, 2] : [])} />
        </div>
      </div>
      {(firstText || guesses.length > 0) && (
        <div className="sort-review__detected">
          {firstText && (
            <>
              <p className="sort-review__label">Text I found on page 1</p>
              <p className="sort-review__quote">"{firstText}"</p>
            </>
          )}
          {guesses.length > 0 && (
            <>
              <p className="sort-review__label">Could be</p>
              <div className="sort-review__guesses">
                {guesses.map((g, i) => (
                  <ModuleChip
                    key={g.code}
                    code={g.code}
                    label={`${Math.round(g.score * 100)}%`}
                    color={moduleColor(state, g.code)}
                    className={i === 0 ? 'sort-review__guess--top' : undefined}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <div className="sort-review__preview-actions">
        {confirm ? (
          <Button variant="primary" onClick={onConfirm} aria-label={`${confirmLabel} ${doc.fileName}`}>
            {confirmLabel}
          </Button>
        ) : (
          top && (
            <Button variant="primary" onClick={onPut} aria-label={`Put in ${top.code}: ${doc.fileName}`}>
              Put in {top.code}
            </Button>
          )
        )}
        <Button variant="secondary" onClick={onPick} aria-label={another ? `Pick another module for ${doc.fileName}` : `Pick a module for ${doc.fileName}`}>
          {another ? 'Pick another' : 'Pick a module'}
        </Button>
      </div>
    </aside>
  );
}

/** 2.7e Sort Review / All clear (144:2735). */
function AllClear({ focusHeading = false }: { focusHeading?: boolean }) {
  // When the last row was just filed, focus lands on the heading instead of dropping to the page.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  return (
    <div className="page sort-review sort-review--clear">
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Sort Review</h1>
          <p className="page-header__sub">Nothing waiting right now</p>
        </div>
      </header>
      <div className="sort-review__clear">
        <Owl mood="happy" size={160} />
        <h2 className="sort-review__clear-title" ref={heading} tabIndex={-1}>
          All clear
        </h2>
        <p className="sort-review__clear-text">Every file found its module, and any I can't place will wait here</p>
        <ButtonLink variant="secondary" to="/dashboard">
          Go to dashboard
        </ButtonLink>
      </div>
    </div>
  );
}
