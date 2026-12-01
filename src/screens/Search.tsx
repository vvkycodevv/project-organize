import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { eatFiles } from '../app/dropFlow';
import { Button, ButtonLink } from '../components/Button';
import { DocPreview } from '../components/DocPreview';
import { DocumentCard } from '../components/DocumentCard';
import { ModuleChip } from '../components/ModuleChip';
import { Owl } from '../components/Owl/Owl';
import { ACCEPT_ATTR } from '../config';
import { fmtDate, plural } from '../lib/dates';
import { allTexts, getTexts } from '../lib/fileStore';
import { ROUTE_FOCUS } from '../lib/useScreenFocus';
import { activeModules, byRecentlyOpened, getState, useAppState, useToday } from '../state/store';
import type { Doc, FileKind } from '../state/types';
import { useCornerOwl } from '../state/ui';
import {
  applyFilters,
  dateRange,
  NO_FILTERS,
  searchDocs,
  type DateFilter,
  type KindFilter,
  type SearchFilters,
  type SearchResult,
} from './doc/search';
import type { NotesLinkState } from './doc/notes';
import { DocMenu } from './doc/shared';
import './Search.css';

const KINDS: FileKind[] = ['PDF', 'MD', 'DOCX', 'PPTX'];
const DATE_LABELS: Record<DateFilter, string> = {
  any: 'Any',
  week: 'This week',
  last4: 'Last 4 weeks',
  semester: 'This semester',
};
const RECENT_LIMIT = 8;
const NO_TEXTS = new Map<string, string[]>();

/** Filters live in the URL next to ?q=, so Back from a document brings the same list back. */
function filtersFrom(params: URLSearchParams): SearchFilters {
  const kind = params.get('type') ?? '';
  const date = params.get('date') ?? '';
  return {
    module: params.get('module') || 'all',
    kind: (KINDS as string[]).includes(kind) ? (kind as KindFilter) : 'all',
    date: Object.hasOwn(DATE_LABELS, date) ? (date as DateFilter) : 'any',
  };
}

function searchParams(q: string, f: SearchFilters): Record<string, string> {
  const p: Record<string, string> = {};
  if (q) p.q = q;
  if (f.module !== 'all') p.module = f.module;
  if (f.kind !== 'all') p.type = f.kind;
  if (f.date !== 'any') p.date = f.date;
  return p;
}

/** Where a result opens: at the page the preview shows. */
const targetOf = (r: SearchResult) => `/doc/${r.doc.id}${r.previewPage > 1 ? `?page=${r.previewPage}` : ''}`;
const optionId = (id: string) => `search-result-${id}`;

/** How long the pointer rests on a result before the preview follows it. */
const HOVER_REST_MS = 150;

/**
 * The result that was highlighted when a document was opened, per history entry, so Back from
 * the document lands on it again. Kept in sessionStorage (this tab, survives a reload).
 */
const PLACES_KEY = 'nameless:search-places';
const PLACES_LIMIT = 30;
let places: [string, string][] | null = null;
function loadPlaces(): [string, string][] {
  if (!places) {
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(PLACES_KEY) ?? '[]');
      places = Array.isArray(saved) ? saved.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2) : [];
    } catch {
      places = [];
    }
  }
  return places;
}
function rememberPlace(entry: string, docId: string) {
  places = [...loadPlaces().filter(([k]) => k !== entry), [entry, docId] as [string, string]].slice(-PLACES_LIMIT);
  try {
    sessionStorage.setItem(PLACES_KEY, JSON.stringify(places));
  } catch {
    // Kept in memory for this visit.
  }
}
const placeOf = (entry: string) => loadPlaces().find(([k]) => k === entry)?.[1] ?? null;
/**
 * The key of the history entry on screen. The router stores it in history.state, which is
 * already up to date while a navigation (Back, a link) is still being rendered.
 */
const entryKey = (rendered: string) => ((window.history.state as { key?: unknown } | null)?.key as string | undefined) ?? rendered;

/**
 * Page texts from IndexedDB, which documents have been looked up (with or without text) and for
 * which version of their file (fileAt), and the long PDFs whose text after page 60 is still being
 * read in the background.
 */
type TextCache = { texts: Map<string, string[]>; checked: Map<string, number>; reading: Set<string> };
/** The version of a document's file: a file dropped again (in any tab) has a newer one, and its texts are read again. */
const fileAtOf = (d: Doc) => d.fileAt ?? 0;

const READ_POLL_MS = 1000;
/** A long PDF has this long after it was added for the rest of its text to arrive (more for more pages). */
const readWindow = (d: Doc) => Math.min(180_000, Math.max(30_000, d.pages * 300));
/** True while a long PDF's stored text still lacks pages that are being read in the background. */
function stillReading(d: Doc | undefined, pages: string[] | undefined, now: number): boolean {
  return !!d && d.hasFile && d.kind === 'PDF' && (pages?.length ?? 0) < d.pages && now - d.addedAt < readWindow(d);
}

/** 2.12 Search and 2.12e Search / No results. The query and filters live in ?q=&module=&type=&date=. */
export function Search() {
  const state = useAppState();
  const today = useToday();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  const filters = filtersFrom(params);
  // The input keeps its own state and the URL follows it. Every write reaches the screen in the
  // same render as the keystroke or filter pick that made it (see writeUrl), so ?q= never shows
  // an older value than the field. A ?q= the field did not write (Back, Forward, the top-bar
  // Search link) is a change from outside, and the field follows it.
  const [query, setQueryText] = useState(urlQuery);
  const [shownUrlQuery, setShownUrlQuery] = useState(urlQuery);
  if (shownUrlQuery !== urlQuery) {
    setShownUrlQuery(urlQuery);
    setQueryText(urlQuery);
  }
  // Back from a document highlights the result it was opened from again.
  const [selectedId, setSelectedId] = useState<string | null>(() => placeOf(location.key));
  /** The result coming back after Back, until it is on screen (and scrolled to) or the student moves on. */
  const restoring = useRef(selectedId);
  /** True once the arrow keys moved the highlight: only then does the input point screen readers at it. */
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [textCache, setTextCache] = useState<TextCache | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const cancelHover = () => window.clearTimeout(hoverTimer.current);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  // Page texts: all of them on the first visit, then each new document's as it arrives (a drop on
  // this screen or in another tab adds documents while Search stays open), and again for a file
  // brought back by dropping it again (its fileAt changes, in this tab and the others).
  const docKeys = state.docs.map((d) => `${d.id}\t${fileAtOf(d)}`).join('\n');
  useEffect(() => {
    let cancelled = false;
    const versions = new Map(
      (docKeys ? docKeys.split('\n') : []).map((k): [string, number] => {
        const [id, at] = k.split('\t');
        return [id, Number(at)];
      }),
    );
    const ids = [...versions.keys()];
    const missing = textCache ? ids.filter((id) => textCache.checked.get(id) !== versions.get(id)) : null;
    if (missing && !missing.length) return;
    const load: Promise<Map<string, string[]>> = missing
      ? Promise.all(missing.map((id) => getTexts(id).catch(() => undefined))).then(
          (pages) => new Map(missing.flatMap((id, i): [string, string[]][] => (pages[i] ? [[id, pages[i]]] : []))),
        )
      : allTexts().catch(() => new Map());
    void load.then((found) => {
      if (cancelled) return;
      const now = Date.now();
      const docs = new Map(getState().docs.map((d) => [d.id, d]));
      setTextCache((prev) => {
        const texts = new Map(prev?.texts);
        const looked = missing ?? ids;
        for (const id of looked) texts.delete(id);
        for (const [id, pages] of found) texts.set(id, pages);
        const reading = new Set([...(prev?.reading ?? []), ...looked].filter((id) => stillReading(docs.get(id), texts.get(id), now)));
        const checked = new Map(prev?.checked);
        for (const id of looked) checked.set(id, versions.get(id) ?? 0);
        // Texts of a document this list does not have yet (it arrives in a moment): read for the file as it is now.
        for (const id of found.keys()) {
          const d = docs.get(id);
          if (!versions.has(id) && d) checked.set(id, fileAtOf(d));
        }
        return { texts, checked, reading };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [docKeys, textCache]);

  // Long PDFs: the text after page 60 is stored a moment after the document arrives, so look
  // again until it is all there (or it stops coming).
  const readingIds = textCache ? [...textCache.reading].join('\n') : '';
  useEffect(() => {
    if (!readingIds) return;
    const ids = readingIds.split('\n');
    let cancelled = false;
    const timer = window.setInterval(() => {
      void Promise.all(ids.map((id) => getTexts(id).catch(() => undefined))).then((pages) => {
        if (cancelled) return;
        const now = Date.now();
        const docs = new Map(getState().docs.map((d) => [d.id, d]));
        setTextCache((prev) => {
          if (!prev) return prev;
          let texts = prev.texts;
          ids.forEach((id, i) => {
            const got = pages[i];
            if (got && got.length > (texts.get(id)?.length ?? 0)) {
              if (texts === prev.texts) texts = new Map(texts);
              texts.set(id, got);
            }
          });
          const reading = new Set([...prev.reading].filter((id) => stillReading(docs.get(id), texts.get(id), now)));
          return texts === prev.texts && reading.size === prev.reading.size ? prev : { ...prev, texts, reading };
        });
      });
    }, READ_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [readingIds]);

  const { semesterStart, semesterWeeks } = state.settings;
  const modules = activeModules(state);
  const range = dateRange(filters.date, today, semesterStart, semesterWeeks);
  const [rangeFrom, rangeTo] = range ?? ['', ''];

  const hasQuery = query.trim() !== '';
  const filtersOn = filters.module !== 'all' || filters.kind !== 'all' || filters.date !== 'any';

  // Typing stays instant: results follow the query a moment later on slow machines.
  const deferredQuery = useDeferredValue(query);
  const allDocs = state.docs;
  const allModules = state.modules;
  const texts = textCache?.texts ?? NO_TEXTS;
  const { module: fModule, kind: fKind, date: fDate } = filters;
  const results: SearchResult[] = useMemo(() => {
    const filtered = applyFilters(allDocs, { module: fModule, kind: fKind, date: fDate }, rangeFrom ? [rangeFrom, rangeTo] : null);
    if (deferredQuery.trim()) return searchDocs(filtered, allModules, texts, deferredQuery);
    // Empty query: recently opened / added documents (or everything the filters allow).
    const recent = filtered.sort(byRecentlyOpened);
    return (filtersOn ? recent : recent.slice(0, RECENT_LIMIT)).map((doc) => ({ doc, score: 0, matches: [], fieldMatches: [], previewPage: 1 }));
  }, [allDocs, allModules, fModule, fKind, fDate, rangeFrom, rangeTo, texts, deferredQuery, filtersOn]);

  // Still reading page texts (on the first visit, for documents that just arrived or were brought
  // back, or the rest of a long PDF): not "No results" yet.
  const loading = hasQuery && (!textCache || textCache.reading.size > 0 || allDocs.some((d) => textCache.checked.get(d.id) !== fileAtOf(d)));
  const noResults = hasQuery && !loading && results.length === 0;
  const emptyLibrary = allDocs.length === 0;
  // The empty library's "Drop documents" button goes away once the chosen files arrive. Focus
  // moves to the search field then, instead of falling to the page.
  const pickedFiles = useRef(false);
  useLayoutEffect(() => {
    if (emptyLibrary || !pickedFiles.current) return;
    pickedFiles.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) inputRef.current?.focus();
  }, [emptyLibrary]);
  // With filters on, say how many documents match without them.
  const unfiltered = useMemo(
    () => (noResults && filtersOn && !emptyLibrary ? searchDocs(allDocs, allModules, texts, deferredQuery).length : 0),
    [noResults, filtersOn, emptyLibrary, allDocs, allModules, texts, deferredQuery],
  );
  const filtersHide = unfiltered > 0;
  useCornerOwl(
    noResults && !emptyLibrary ? 'confused' : 'idle',
    noResults && !emptyLibrary ? (filtersHide ? 'Hmm, not with these filters' : 'Hmm, never seen that one') : 'Drop files on me',
  );

  const selected = results.find((r) => r.doc.id === selectedId) ?? results[0];
  const selIndex = selected ? results.indexOf(selected) : -1;
  const activeId = keyboardActive && selected ? optionId(selected.doc.id) : undefined;

  // The result Back brought back: scroll it into view once the results are complete (page texts
  // read) and hold it, unless the student has moved on (typed, filtered or picked another result).
  const shownId = selected?.doc.id;
  useEffect(() => {
    const id = restoring.current;
    if (!id) return;
    if (selectedId !== id) {
      restoring.current = null;
      return;
    }
    if (loading || shownId !== id) return;
    // A frame later: the shell scrolls a newly opened screen to the top after this runs.
    const frame = requestAnimationFrame(() => {
      restoring.current = null;
      document.getElementById(optionId(id))?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, shownId, loading]);

  /** Highlight a result from the keyboard or the mouse. */
  const select = (id: string, keyboard: boolean) => {
    cancelHover();
    setSelectedId(id);
    setKeyboardActive(keyboard);
  };
  /** Back to the first result, as after a new query or filter. */
  const resetSelection = () => {
    setSelectedId(null);
    setKeyboardActive(false);
  };

  const writeUrl = (q: string, f: SearchFilters) => {
    // Replace, never push: typing and filtering must not add a history entry per keystroke.
    // flushSync: the router shows the new URL at once, not later in a transition. Otherwise, on a
    // slow computer, the next keystroke would still see the filters (and ?q=) from before and
    // write them back, dropping a filter that was just picked or characters just typed.
    setParams(searchParams(q, f), { replace: true, flushSync: true });
  };

  const setQuery = (q: string) => {
    setQueryText(q);
    writeUrl(q, filters);
    resetSelection();
  };

  const setFilters = (patch: Partial<SearchFilters>) => {
    writeUrl(query, { ...filters, ...patch });
    resetSelection();
  };

  /** Reset every filter. Focus moves first, so it never falls to the page when the button goes away. */
  const resetFilters = (focus: 'filters' | 'input') => {
    if (focus === 'input') inputRef.current?.focus();
    else filtersRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    setFilters(NO_FILTERS);
  };

  const clearSearch = () => {
    inputRef.current?.focus();
    setQueryText('');
    writeUrl('', NO_FILTERS);
    resetSelection();
  };

  const move = (d: number) => {
    if (!results.length) return;
    // The first arrow press points at the highlighted result (the one Enter opens); later ones move.
    const i = keyboardActive ? Math.min(results.length - 1, Math.max(0, selIndex + d)) : Math.max(0, selIndex);
    const id = results[i].doc.id;
    select(id, true);
    document.getElementById(optionId(id))?.scrollIntoView({ block: 'nearest' });
  };

  /**
   * The mouse highlights a result (and the preview follows) once it rests there. Only real
   * movement counts: the list scrolling under a still pointer (arrow keys) changes nothing, and
   * results the pointer crosses on its way to the preview's Open button are passed over.
   */
  const pointAt = (id: string, e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const last = lastPointer.current;
    if (last && last.x === e.clientX && last.y === e.clientY) return;
    lastPointer.current = { x: e.clientX, y: e.clientY };
    cancelHover();
    if (id === selected?.doc.id && !keyboardActive) return;
    hoverTimer.current = window.setTimeout(() => select(id, false), HOVER_REST_MS);
  };

  /** Back from the document comes back to this result. */
  const keepPlace = (docId: string) => rememberPlace(entryKey(location.key), docId);

  const openResult = (r: SearchResult, e?: MouseEvent) => {
    const to = targetOf(r);
    // Ctrl/Cmd/Shift-click and middle-click open a new tab, as they would on a link.
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) window.open(`#${to}`, '_blank', 'noopener');
    else {
      keepPlace(r.doc.id);
      navigate(to);
    }
  };

  const heading = hasQuery
    ? loading && !results.length
      ? 'Searching…'
      : results.length
        ? `${plural(results.length, 'result')} for "${query.trim()}"`
        : `No results for "${query.trim()}"`
    : filtersOn
      ? plural(results.length, 'document')
      : 'Recent documents';

  const moduleSel = modules.find((m) => m.code === filters.module) ?? state.modules.find((m) => m.code === filters.module);
  // The list the input controls. It stays in the page (hidden while empty) so aria-controls always resolves.
  const listbox = (
    <ul
      className="search__list"
      id="search-results"
      role="listbox"
      aria-labelledby="search-heading"
      hidden={!results.length || noResults}
    >
      {!noResults &&
        results.map((r) => (
          <li
            key={r.doc.id}
            id={optionId(r.doc.id)}
            className={`search__option${activeId === optionId(r.doc.id) ? ' search__option--active' : ''}`}
            role="option"
            aria-selected={r === selected}
            onPointerMove={(e) => pointAt(r.doc.id, e)}
            onPointerLeave={cancelHover}
            onClick={(e) => openResult(r, e)}
            onAuxClick={(e) => e.button === 1 && openResult(r, e)}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          >
            <DocumentCard doc={r.doc} selected={r === selected} className="search__card" />
          </li>
        ))}
    </ul>
  );

  return (
    <div className="page search">
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Search</h1>
          <p className="page-header__sub">Search across every module</p>
        </div>
      </header>

      <div className="search__field" role="search">
        <label htmlFor="search-input" className="visually-hidden">
          Search documents
        </label>
        <input
          id="search-input"
          ref={inputRef}
          className="input search__input"
          type="search"
          role="combobox"
          autoFocus
          {...ROUTE_FOCUS}
          autoComplete="off"
          spellCheck={false}
          placeholder="Search titles and the text in your files"
          value={query}
          aria-expanded={results.length > 0 && !noResults}
          aria-controls="search-results"
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          aria-describedby="search-keys"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              move(1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              move(-1);
            } else if (e.key === 'Enter' && selected && !e.nativeEvent.isComposing) {
              e.preventDefault();
              openResult(selected);
            } else if (e.key === 'Escape' && query) {
              e.preventDefault();
              setQuery('');
            }
          }}
        />
      </div>

      <p id="search-keys" className="visually-hidden">
        Use the up and down arrow keys to pick a result and Enter to open it.
      </p>

      <div className="search__filters" aria-label="Filters" role="group" ref={filtersRef}>
        <DocMenu
          triggerClass="search__filter"
          menuLabel="Module"
          trigger={<FilterChip label={`Module: ${filters.module === 'all' ? 'All' : filters.module}`} color={moduleSel?.color} on={filters.module !== 'all'} />}
          items={[
            { value: 'all', label: 'All modules', checked: filters.module === 'all' },
            ...modules.map((m) => ({ value: m.code, label: `${m.code} · ${m.name}`, color: m.color, checked: filters.module === m.code })),
          ]}
          onSelect={(v) => setFilters({ module: v })}
        />
        <DocMenu
          triggerClass="search__filter"
          menuLabel="File type"
          trigger={<FilterChip label={`File type: ${filters.kind === 'all' ? 'All' : filters.kind}`} on={filters.kind !== 'all'} />}
          items={[
            { value: 'all', label: 'All file types', checked: filters.kind === 'all' },
            ...KINDS.map((k) => ({ value: k, label: k, checked: filters.kind === k })),
          ]}
          onSelect={(v) => setFilters({ kind: v as KindFilter })}
        />
        <DocMenu
          triggerClass="search__filter"
          menuLabel="Date"
          trigger={<FilterChip label={`Date: ${DATE_LABELS[filters.date]}`} on={filters.date !== 'any'} />}
          items={(['any', 'week', 'last4', ...(semesterStart ? (['semester'] as const) : [])] as DateFilter[]).map((d) => ({
            value: d,
            label: DATE_LABELS[d],
            checked: filters.date === d,
          }))}
          onSelect={(v) => setFilters({ date: v as DateFilter })}
        />
        {filtersOn && (
          <button type="button" className="search__reset" onClick={() => resetFilters('filters')}>
            Reset filters
          </button>
        )}
      </div>

      {/* One persistent live region, so every change of the result count is announced. */}
      <p className="visually-hidden" aria-live="polite">
        {heading}
      </p>
      {noResults ? (
        <>
          <p className="search__heading" id="search-heading">
            {heading}
          </p>
          {listbox}
          {emptyLibrary ? (
            <div className="search__empty">
              <Owl mood="idle" size={140} />
              <h2 className="search__empty-title">Nothing here yet</h2>
              <p className="search__empty-text">
                {state.settings.cornerOwl ? 'Drop files on the owl and they show up here' : 'Drop files anywhere in the app and they show up here'}
              </p>
              {/* Like every "Drop documents" button, it opens the file chooser and feeds the owl. */}
              <Button variant="secondary" onClick={() => picker.current?.click()}>
                Drop documents
              </Button>
              <input
                ref={picker}
                type="file"
                multiple
                accept={ACCEPT_ATTR}
                className="visually-hidden"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (!files.length) return;
                  pickedFiles.current = true;
                  void eatFiles(files);
                }}
              />
            </div>
          ) : filtersHide ? (
            <div className="search__empty">
              <Owl mood="confused" size={140} />
              <h2 className="search__empty-title">Nothing matches with these filters</h2>
              <p className="search__empty-text">
                Without them, "{query.trim()}" has {plural(unfiltered, 'result')}
              </p>
              <Button variant="secondary" onClick={() => resetFilters('input')}>
                Reset filters
              </Button>
            </div>
          ) : (
            <div className="search__empty">
              <Owl mood="confused" size={140} />
              <h2 className="search__empty-title">Nothing matches that</h2>
              <p className="search__empty-text">Search reads titles and the text in your files, so try another word</p>
              <Button variant="secondary" onClick={clearSearch}>
                Clear search
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="search__split">
          <div className="search__results">
            <p className="search__heading" id="search-heading">
              {heading}
            </p>
            {listbox}
            {!results.length && !hasQuery && (
              <p className="search__hint">
                {state.docs.length
                  ? 'No documents match these filters'
                  : state.settings.cornerOwl
                    ? 'Nothing here yet. Drop files on the owl and they show up here.'
                    : 'Nothing here yet. Drop files anywhere in the app and they show up here.'}
              </p>
            )}
            <p className="search__footnote">Searches titles and the text inside your files. Everything stays on this computer.</p>
          </div>

          {selected && <PreviewPanel result={selected} hasQuery={hasQuery} onOpen={() => keepPlace(selected.doc.id)} />}
        </div>
      )}
    </div>
  );
}

function FilterChip({ label, color, on }: { label: string; color?: string; on: boolean }) {
  return <ModuleChip label={label} color={color ?? 'var(--color-text-muted)'} className={on ? 'search__chip--on' : undefined} />;
}

/** Preview Panel (60:2369): selected result, its page and the matches. */
function PreviewPanel({ result, hasQuery, onOpen }: { result: SearchResult; hasQuery: boolean; onOpen: () => void }) {
  const { doc, matches, fieldMatches, previewPage } = result;
  const to = targetOf(result);
  const pageHits = matches.some((m) => m.where === 'page' && m.page === previewPage);
  // The count is the number of rows under "Matches": pages, notes, and the title, file name or module.
  const rows = [...matches, ...fieldMatches];
  const meta = [doc.module ?? 'Unsorted', fmtDate(doc.date), doc.kind];
  if (hasQuery && rows.length) meta.push(plural(rows.length, 'match', 'matches'));

  return (
    <aside className="search__preview" aria-label={`Preview: ${doc.title}`}>
      <div className="search__preview-head">
        <div className="search__preview-titles">
          <h2 className="search__preview-title" title={doc.title}>
            {doc.title}
          </h2>
          {/* On a phone the line wraps between facts, never inside one, and each dot stays at a line end. */}
          <p className="search__preview-meta">{meta.map((m) => m.replace(/ /g, '\u00a0')).join('\u00a0· ')}</p>
        </div>
        <ButtonLink variant="primary" to={to} onClick={onOpen} aria-label={previewPage > 1 ? `Open at page ${previewPage}` : undefined}>
          Open
        </ButtonLink>
      </div>

      <Link to={to} onClick={onOpen} className="search__stage" aria-label={`Open ${doc.title} at page ${previewPage}`} tabIndex={-1}>
        <span className="search__paper">
          <DocPreview
            key={`${doc.id}-${previewPage}`}
            doc={doc}
            page={previewPage}
            highlights={!doc.hasFile && pageHits ? [2, 3, 8] : []}
            showPageNumber={false}
          />
        </span>
      </Link>

      {hasQuery && rows.length > 0 && (
        <div className="search__matches">
          <p className="search__matches-title">Matches</p>
          <ul className="search__matches-list">
            {rows.map((m, i) => {
              const text = `${m.label} · "${m.snippet}"`;
              if (m.where === 'page' || m.where === 'note') {
                const qs = new URLSearchParams();
                if (m.where === 'note') qs.set('panel', 'notes');
                if (m.page && m.page > 1) qs.set('page', String(m.page));
                const s = qs.toString();
                return (
                  <li key={i}>
                    <Link
                      to={`/doc/${doc.id}${s ? `?${s}` : ''}`}
                      // The viewer brings this note into view once (route state it then drops, so Back and Forward don't).
                      state={m.noteId ? ({ showNote: m.noteId } satisfies NotesLinkState) : undefined}
                      onClick={onOpen}
                      className="search__match"
                    >
                      {text}
                    </Link>
                  </li>
                );
              }
              return (
                <li key={i}>
                  <span className="search__match search__match--static">{text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </aside>
  );
}
