import { useDeferredValue, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, ButtonLink } from '../components/Button';
import { DocPreview } from '../components/DocPreview';
import { DocumentCard } from '../components/DocumentCard';
import { ModuleChip } from '../components/ModuleChip';
import { Owl } from '../components/Owl/Owl';
import { fmtDate, plural } from '../lib/dates';
import { allTexts, getTexts } from '../lib/fileStore';
import { ROUTE_FOCUS } from '../lib/useScreenFocus';
import { activeModules, getState, useAppState, useToday } from '../state/store';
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

/**
 * Page texts from IndexedDB, which documents have been looked up (with or without text), and
 * the long PDFs whose text after page 60 is still being read in the background.
 */
type TextCache = { texts: Map<string, string[]>; checked: Set<string>; reading: Set<string> };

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
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  const filters = filtersFrom(params);
  // The input keeps its own state (the URL updates a tick later); ?q= follows it.
  const [query, setQueryText] = useState(urlQuery);
  const pushed = useRef(urlQuery);
  useEffect(() => {
    if (urlQuery !== pushed.current) {
      pushed.current = urlQuery;
      setQueryText(urlQuery);
    }
  }, [urlQuery]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** True once the arrow keys moved the highlight: only then does the input point screen readers at it. */
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [textCache, setTextCache] = useState<TextCache | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);

  // Page texts: all of them on the first visit, then each new document's as it arrives
  // (a drop on this screen or in another tab adds documents while Search stays open).
  const docIds = state.docs.map((d) => d.id).join('\n');
  useEffect(() => {
    let cancelled = false;
    const ids = docIds ? docIds.split('\n') : [];
    const missing = textCache ? ids.filter((id) => !textCache.checked.has(id)) : null;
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
        for (const [id, pages] of found) texts.set(id, pages);
        const looked = missing ?? ids;
        const reading = new Set([...(prev?.reading ?? []), ...looked].filter((id) => stillReading(docs.get(id), texts.get(id), now)));
        return { texts, checked: new Set([...(prev?.checked ?? []), ...looked, ...found.keys()]), reading };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [docIds, textCache]);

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
    const recent = filtered.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? '') || b.addedAt - a.addedAt);
    return (filtersOn ? recent : recent.slice(0, RECENT_LIMIT)).map((doc) => ({ doc, score: 0, matches: [], fieldMatches: [], previewPage: 1 }));
  }, [allDocs, allModules, fModule, fKind, fDate, rangeFrom, rangeTo, texts, deferredQuery, filtersOn]);

  // Still reading page texts (on the first visit, for documents that just arrived, or the rest
  // of a long PDF): not "No results" yet.
  const loading = hasQuery && (!textCache || textCache.reading.size > 0 || allDocs.some((d) => !textCache.checked.has(d.id)));
  const noResults = hasQuery && !loading && results.length === 0;
  const emptyLibrary = allDocs.length === 0;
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

  const writeUrl = (q: string, f: SearchFilters) => {
    pushed.current = q;
    // Replace, never push: typing and filtering must not add a history entry per keystroke.
    setParams(searchParams(q, f), { replace: true });
  };

  const setQuery = (q: string) => {
    setQueryText(q);
    writeUrl(q, filters);
    setSelectedId(null);
    setKeyboardActive(false);
  };

  const setFilters = (patch: Partial<SearchFilters>) => {
    writeUrl(query, { ...filters, ...patch });
    setSelectedId(null);
    setKeyboardActive(false);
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
    setSelectedId(null);
    setKeyboardActive(false);
  };

  const move = (d: number) => {
    if (!results.length) return;
    // The first arrow press points at the highlighted result (the one Enter opens); later ones move.
    const i = keyboardActive ? Math.min(results.length - 1, Math.max(0, selIndex + d)) : Math.max(0, selIndex);
    const id = results[i].doc.id;
    setSelectedId(id);
    setKeyboardActive(true);
    document.getElementById(optionId(id))?.scrollIntoView({ block: 'nearest' });
  };

  const openResult = (r: SearchResult, e?: MouseEvent) => {
    const to = targetOf(r);
    // Ctrl/Cmd/Shift-click and middle-click open a new tab, as they would on a link.
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) window.open(`#${to}`, '_blank', 'noopener');
    else navigate(to);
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
            onPointerEnter={() => {
              setSelectedId(r.doc.id);
              setKeyboardActive(false);
            }}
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
              <ButtonLink variant="secondary" to="/drop">
                Drop documents
              </ButtonLink>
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

          {selected && <PreviewPanel result={selected} hasQuery={hasQuery} />}
        </div>
      )}
    </div>
  );
}

function FilterChip({ label, color, on }: { label: string; color?: string; on: boolean }) {
  return <ModuleChip label={label} color={color ?? 'var(--color-text-muted)'} className={on ? 'search__chip--on' : undefined} />;
}

/** Preview Panel (60:2369): selected result, its page and the matches. */
function PreviewPanel({ result, hasQuery }: { result: SearchResult; hasQuery: boolean }) {
  const { doc, matches, fieldMatches, previewPage } = result;
  const to = targetOf(result);
  const pageHits = matches.some((m) => m.where === 'page' && m.page === previewPage);
  const meta = [doc.module ?? 'Unsorted', fmtDate(doc.date), doc.kind];
  if (hasQuery && matches.length) meta.push(plural(matches.length, 'match', 'matches'));
  const rows = [...matches, ...fieldMatches];

  return (
    <aside className="search__preview" aria-label={`Preview: ${doc.title}`}>
      <div className="search__preview-head">
        <div className="search__preview-titles">
          <h2 className="search__preview-title" title={doc.title}>
            {doc.title}
          </h2>
          <p className="search__preview-meta">{meta.join(' · ')}</p>
        </div>
        <ButtonLink variant="primary" to={to} aria-label={previewPage > 1 ? `Open at page ${previewPage}` : undefined}>
          Open
        </ButtonLink>
      </div>

      <Link to={to} className="search__stage" aria-label={`Open ${doc.title} at page ${previewPage}`} tabIndex={-1}>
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
                    <Link to={`/doc/${doc.id}${s ? `?${s}` : ''}`} className="search__match">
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
