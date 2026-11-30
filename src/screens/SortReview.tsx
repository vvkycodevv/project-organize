import { useState, type FormEvent } from 'react';
import { Button, ButtonLink } from '../components/Button';
import { DocPreview } from '../components/DocPreview';
import { Input } from '../components/Input';
import { ModuleChip } from '../components/ModuleChip';
import { ModuleSelect } from '../components/ModuleSelect';
import { Owl } from '../components/Owl/Owl';
import { fmtDate, parseDisplayDate, plural } from '../lib/dates';
import { writeToLibrary } from '../lib/library';
import { kindLabel } from '../lib/sorter';
import { useSorting, type SortJob } from '../state/sorting';
import { actions, findModule, moduleColor, suggestedDocs, unsortedDocs, useAppState, useToday, DEFAULT_SETTINGS } from '../state/store';
import { showToast, useCornerOwl } from '../state/ui';
import type { AppState, Doc, Module } from '../state/types';
import './SortReview.css';

/** What the student has typed in a row, before it is saved. */
type Draft = { module: string | null; date: string; title: string };

function initialDraft(doc: Doc): Draft {
  return doc.module ? { module: doc.module, date: fmtDate(doc.date), title: doc.title } : { module: null, date: '', title: doc.title };
}

const selectId = (docId: string) => `sort-review-module-${docId}`;

/**
 * Latest drop day first, and within a day in the order the files were dropped, as on the Drop page and in Figma.
 * Files of the last batch keep their drop position (they finish reading in any order); older ones go by addedAt.
 */
function reviewOrder(jobs: SortJob[]) {
  const pos = new Map(jobs.map((j, i) => [j.docId, i]));
  return (a: Doc, b: Doc) =>
    b.droppedAt.localeCompare(a.droppedAt) || (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1) || a.addedAt - b.addedAt;
}

function dateError(draft: Draft, suggested: boolean): string | null {
  const text = draft.date.trim();
  if (!text) return suggested ? 'Add a date as DD/MM/YYYY' : null;
  return parseDisplayDate(text) ? null : 'Use DD/MM/YYYY';
}

/** Scanned files have no text layer, and scanner / phone names give them away. */
function kindText(doc: Doc): string {
  if (doc.kind === 'PDF' && (!doc.firstText || /^(scan|img|image|photo|dsc|pxl)[\s_-]?\d/i.test(doc.fileName))) return 'Scanned PDF';
  return kindLabel(doc.kind);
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
  const today = useToday();
  const order = reviewOrder(useSorting().jobs);
  const suggested = suggestedDocs(state).sort(order);
  const unsorted = unsortedDocs(state).sort(order);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useCornerOwl(
    unsorted.length ? 'confused' : 'idle',
    unsorted.length ? 'Not sure where this one goes.\nHelp me out?' : 'Drop files on me',
  );

  if (!suggested.length && !unsorted.length) return <AllClear />;

  const draftOf = (doc: Doc) => {
    const d = drafts[doc.id] ?? initialDraft(doc);
    // A module renamed or removed since it was picked (maybe in another tab) can't be filed to: pick again.
    return d.module && !state.modules.some((m) => m.code === d.module) ? { ...d, module: null } : d;
  };
  const patch = (doc: Doc, p: Partial<Draft>) => setDrafts((d) => ({ ...d, [doc.id]: { ...(d[doc.id] ?? initialDraft(doc)), ...p } }));
  const touch = (id: string) => setTouched((t) => (t[id] ? t : { ...t, [id]: true }));

  const all = [...unsorted, ...suggested];
  // Before the student picks a row the preview shows the first unsorted file with no row highlight, as in Figma.
  const selected = all.find((d) => d.id === selectedId) ?? unsorted[0] ?? suggested[0];
  const modulesFor = (draft: Draft) => state.modules.filter((m) => !m.archived || m.code === draft.module);

  /** Values to store for a row, or null when the row is not complete yet. */
  const resolved = (doc: Doc): Pick<Doc, 'module' | 'date' | 'title'> | null => {
    const d = draftOf(doc);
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

  const fileRow = (doc: Doc) => {
    const values = resolved(doc);
    if (!values) {
      touch(doc.id);
      if (!draftOf(doc).module) focusModuleSelect(doc.id);
      return;
    }
    const isNew = !doc.module;
    // The owl's reason no longer applies once the student chose the module ("You filed it in …").
    if (isNew) actions.updateDoc(doc.id, { ...values, confirmed: true, isNew: true, reason: '' });
    else actions.confirmDoc(doc.id, values.module !== doc.module ? { ...values, reason: '' } : values);
    void writeToLibrary({ ...doc, ...values, confirmed: true });
    forget([doc.id]);
    showToast({ text: `Filed to ${values.module} > ${fmtDate(values.date)} > ${values.title}`, actionLabel: 'View', actionTo: `/doc/${doc.id}` });
  };

  const confirmAll = () => {
    // A suggested row with a broken date, or whose module was renamed or removed, blocks everything,
    // so nothing is filed with a date or module the student did not mean.
    const broken = suggested.find((doc) => !resolved(doc));
    if (broken) {
      touch(broken.id);
      setSelectedId(broken.id);
      if (!draftOf(broken).module) {
        showToast({ text: `${broken.fileName} needs a module` });
        focusModuleSelect(broken.id);
      } else document.getElementById(`sort-review-date-${broken.id}`)?.focus();
      return;
    }
    const patches: Record<string, Partial<Doc>> = {};
    const filed: Doc[] = [];
    for (const doc of suggested) {
      const values = resolved(doc)!;
      patches[doc.id] = values.module !== doc.module ? { ...values, reason: '' } : values;
      filed.push({ ...doc, ...values, confirmed: true });
    }
    actions.confirmAll(patches);
    const waiting: Doc[] = [];
    for (const doc of unsorted) {
      const values = resolved(doc);
      if (!values) {
        waiting.push(doc);
        continue;
      }
      actions.updateDoc(doc.id, { ...values, confirmed: true, isNew: true, reason: '' });
      filed.push({ ...doc, ...values, confirmed: true });
    }
    for (const doc of filed) void writeToLibrary(doc);
    forget(filed.map((d) => d.id));
    if (waiting.length) {
      const first = waiting[0];
      setSelectedId(first.id);
      for (const doc of waiting) touch(doc.id);
      showToast({
        text: waiting.length === 1 ? `${first.fileName} still needs a module` : `${waiting.length} files still need a module`,
      });
      focusModuleSelect(first.id);
    } else if (filed.length) {
      showToast({ text: `${plural(filed.length, 'file')} filed`, actionLabel: 'View', actionTo: '/timeline' });
    }
  };

  const putInTopGuess = (doc: Doc) => {
    const top = doc.guesses.find((g) => findModule(state, g.code) && !findModule(state, g.code)?.archived);
    if (!top) return focusModuleSelect(doc.id);
    const d = draftOf(doc);
    patch(doc, { module: top.code, date: !doc.module && !d.date.trim() ? fmtDate(today) : d.date });
    setSelectedId(doc.id);
  };

  const rowProps = (doc: Doc) => ({
    onClick: () => setSelectedId(doc.id),
    onFocus: () => setSelectedId(doc.id),
    onSubmit: (e: FormEvent) => {
      e.preventDefault();
      fileRow(doc);
    },
  });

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
                <span className="sort-review__action" />
              </div>
              {suggested.map((doc) => (
                <ReviewRow
                  key={doc.id}
                  doc={doc}
                  draft={draftOf(doc)}
                  modules={modulesFor(draftOf(doc))}
                  selected={doc.id === selectedId}
                  showErrors={!!touched[doc.id]}
                  onPatch={(p) => patch(doc, p)}
                  onTouch={() => touch(doc.id)}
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
                  <span className="sort-review__action" />
                </div>
              )}
              {unsorted.map((doc) => (
                <ReviewRow
                  key={doc.id}
                  doc={doc}
                  draft={draftOf(doc)}
                  modules={modulesFor(draftOf(doc))}
                  selected={doc.id === selectedId}
                  showErrors={!!touched[doc.id]}
                  onPatch={(p) => patch(doc, p)}
                  onTouch={() => touch(doc.id)}
                  unsorted
                  {...rowProps(doc)}
                />
              ))}
            </section>
          )}

          <FilingPreview state={state} docs={[...suggested, ...unsorted]} draftOf={draftOf} />
        </div>

        {selected && (
          <FilePreview
            key={selected.id}
            doc={selected}
            state={state}
            onPut={() => putInTopGuess(selected)}
            onPick={() => {
              setSelectedId(selected.id);
              focusModuleSelect(selected.id);
            }}
          />
        )}
      </div>
    </div>
  );
}

type RowProps = {
  doc: Doc;
  draft: Draft;
  modules: Module[];
  selected: boolean;
  unsorted?: boolean;
  showErrors: boolean;
  onPatch: (p: Partial<Draft>) => void;
  onTouch: () => void;
  onClick: () => void;
  onFocus: () => void;
  onSubmit: (e: FormEvent) => void;
};

/** Review Row (44:1256 suggested, 44:1276 unsorted). Enter in any field confirms the row. */
function ReviewRow({ doc, draft, modules, selected, unsorted, showErrors, onPatch, onTouch, onClick, onFocus, onSubmit }: RowProps) {
  const error = showErrors ? dateError(draft, !unsorted) : null;
  const ready = !!draft.module && !!parseDisplayDate(draft.date);
  const errId = `sort-review-date-err-${doc.id}`;
  return (
    <form
      className={`sort-review__row${unsorted ? ' sort-review__row--unsorted' : ''}${selected ? ' sort-review__row--selected' : ''}`}
      onClick={onClick}
      onFocus={onFocus}
      onSubmit={onSubmit}
      noValidate
    >
      <span className="sort-review__file" title={doc.fileName}>
        {doc.fileName}
      </span>
      <ModuleSelect
        id={selectId(doc.id)}
        className="sort-review__module"
        look="chip"
        modules={modules}
        value={draft.module}
        onChange={(code) => onPatch({ module: code })}
        placeholder="Select module"
        aria-label={`Module for ${doc.fileName}`}
      />
      <div className="sort-review__date">
        <Input
          id={`sort-review-date-${doc.id}`}
          value={draft.date}
          placeholder="DD/MM/YYYY"
          inputMode="numeric"
          autoComplete="off"
          aria-label={`Date for ${doc.fileName}`}
          aria-describedby={error ? errId : undefined}
          invalid={!!error}
          onChange={(e) => onPatch({ date: e.target.value })}
          onBlur={onTouch}
        />
        {error && (
          <span className="sort-review__error" id={errId} role="alert">
            {error}
          </span>
        )}
      </div>
      <Input
        className="sort-review__title"
        value={draft.title}
        aria-label={`Title for ${doc.fileName}`}
        autoComplete="off"
        onChange={(e) => onPatch({ title: e.target.value })}
      />
      {unsorted ? (
        <Button
          type="submit"
          variant="secondary"
          className="sort-review__action"
          disabled={!ready}
          title={ready ? undefined : 'Pick a module and a date first'}
        >
          Save
        </Button>
      ) : (
        <Button type="submit" variant="secondary" className="sort-review__action">
          Confirm
        </Button>
      )}
    </form>
  );
}

/** Filing Preview (66:2481): Module > Date > Title for every row, as it will land in the library. */
function FilingPreview({ state, docs, draftOf }: { state: AppState; docs: Doc[]; draftOf: (d: Doc) => Draft }) {
  const libraryFolder = state.settings.libraryLabel !== DEFAULT_SETTINGS.libraryLabel ? state.settings.libraryLabel : null;
  return (
    <section className="sort-review__filing" aria-labelledby="sort-review-filing">
      <div className="sort-review__filing-head">
        <h2 id="sort-review-filing" className="sort-review__filing-title">
          Where they'll be filed
        </h2>
        <p className="sort-review__filing-sub">
          Module {'>'} Date {'>'} Title
          {libraryFolder ? `, also saved in ${libraryFolder}` : ', kept in this browser'}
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
              <span className={`sort-review__path-date${iso ? '' : ' sort-review__path-date--missing'}`}>{iso ? fmtDate(iso) : 'DD/MM/YYYY'}</span>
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
function FilePreview({ doc, state, onPut, onPick }: { doc: Doc; state: AppState; onPut: () => void; onPick: () => void }) {
  const guesses = doc.guesses.filter((g) => findModule(state, g.code) && !findModule(state, g.code)?.archived);
  const top = guesses[0];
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
      {(doc.firstText || guesses.length > 0) && (
        <div className="sort-review__detected">
          {doc.firstText && (
            <>
              <p className="sort-review__label">Text I found on page 1</p>
              <p className="sort-review__quote">"{doc.firstText}"</p>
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
        {top && (
          <Button variant="primary" onClick={onPut}>
            Put in {top.code}
          </Button>
        )}
        <Button variant="secondary" onClick={onPick}>
          {top ? 'Pick another' : 'Pick a module'}
        </Button>
      </div>
    </aside>
  );
}

/** 2.7e Sort Review / All clear (144:2735). */
function AllClear() {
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
        <h2 className="sort-review__clear-title">All clear</h2>
        <p className="sort-review__clear-text">Every file found its module, and any I can't place will wait here</p>
        <ButtonLink variant="secondary" to="/dashboard">
          Back to dashboard
        </ButtonLink>
      </div>
    </div>
  );
}
