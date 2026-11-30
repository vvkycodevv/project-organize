import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, ButtonLink } from '../components/Button';
import { DocPreview } from '../components/DocPreview';
import { DocumentCard } from '../components/DocumentCard';
import { ModuleChip } from '../components/ModuleChip';
import { Owl } from '../components/Owl/Owl';
import { fmtDate, plural } from '../lib/dates';
import { allTexts } from '../lib/fileStore';
import { activeModules, useAppState, useToday } from '../state/store';
import type { FileKind } from '../state/types';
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

/** 2.12 Search and 2.12e Search / No results. The query lives in ?q=. */
export function Search() {
  const state = useAppState();
  const today = useToday();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  // The input keeps its own state (the URL updates a tick later); ?q= follows it.
  const [query, setQueryText] = useState(urlQuery);
  const pushed = useRef(urlQuery);
  useEffect(() => {
    if (urlQuery !== pushed.current) {
      pushed.current = urlQuery;
      setQueryText(urlQuery);
    }
  }, [urlQuery]);
  const [filters, setFilters] = useState<SearchFilters>(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [texts, setTexts] = useState<Map<string, string[]> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Page texts from IndexedDB, loaded once per visit.
  useEffect(() => {
    let cancelled = false;
    allTexts()
      .then((t) => !cancelled && setTexts(t))
      .catch(() => !cancelled && setTexts(new Map()));
    return () => {
      cancelled = true;
    };
  }, []);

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
  const results: SearchResult[] = useMemo(() => {
    const filtered = applyFilters(allDocs, filters, rangeFrom ? [rangeFrom, rangeTo] : null);
    if (deferredQuery.trim()) return searchDocs(filtered, allModules, texts ?? new Map(), deferredQuery);
    // Empty query: recently opened / added documents (or everything the filters allow).
    const recent = filtered.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? '') || b.addedAt - a.addedAt);
    return (filtersOn ? recent : recent.slice(0, RECENT_LIMIT)).map((doc) => ({ doc, score: 0, matches: [], fieldMatch: null, previewPage: 1 }));
  }, [allDocs, allModules, filters, rangeFrom, rangeTo, texts, deferredQuery, filtersOn]);

  const loading = hasQuery && texts === null;
  const noResults = hasQuery && !loading && results.length === 0;
  useCornerOwl(noResults ? 'confused' : 'idle', noResults ? 'Hmm, never seen that one' : 'Drop files on me');

  const selected = results.find((r) => r.doc.id === selectedId) ?? results[0];
  const selIndex = selected ? results.indexOf(selected) : -1;

  const setQuery = (q: string) => {
    setQueryText(q);
    pushed.current = q;
    setParams(q ? { q } : {}, { replace: true });
    setSelectedId(null);
  };

  const clearSearch = () => {
    setQuery('');
    setFilters(NO_FILTERS);
    inputRef.current?.focus();
  };

  const resultItem = (id: string) => listRef.current?.querySelector<HTMLElement>(`[data-result-id="${CSS.escape(id)}"]`);

  const move = (d: number) => {
    if (!results.length) return;
    const i = Math.min(results.length - 1, Math.max(0, selIndex + d));
    const id = results[i].doc.id;
    setSelectedId(id);
    resultItem(id)?.scrollIntoView({ block: 'nearest' });
  };

  // Focus alone (Tab) never changes the preview, so Tab from the list reaches the Open button of the
  // selected result. Up/Down on a focused card moves focus and selection together, like in the input.
  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-result-id]');
    const i = li ? results.findIndex((r) => r.doc.id === li.dataset.resultId) : -1;
    if (i < 0) return;
    e.preventDefault();
    const next = i + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) {
      inputRef.current?.focus();
      return;
    }
    if (next >= results.length) return;
    const id = results[next].doc.id;
    setSelectedId(id);
    resultItem(id)?.querySelector<HTMLElement>('a, button')?.focus();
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
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="Search titles and the text in your files"
          value={query}
          aria-controls="search-results"
          aria-describedby="search-keys"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              move(1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              move(-1);
            } else if (e.key === 'Enter' && selected) {
              e.preventDefault();
              navigate(`/doc/${selected.doc.id}`);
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

      <div className="search__filters" aria-label="Filters" role="group">
        <DocMenu
          triggerClass="search__filter"
          menuLabel="Module"
          trigger={<FilterChip label={`Module: ${filters.module === 'all' ? 'All' : filters.module}`} color={moduleSel?.color} on={filters.module !== 'all'} />}
          items={[
            { value: 'all', label: 'All modules', checked: filters.module === 'all' },
            ...modules.map((m) => ({ value: m.code, label: `${m.code} · ${m.name}`, color: m.color, checked: filters.module === m.code })),
          ]}
          onSelect={(v) => setFilters((f) => ({ ...f, module: v }))}
        />
        <DocMenu
          triggerClass="search__filter"
          menuLabel="File type"
          trigger={<FilterChip label={`File type: ${filters.kind === 'all' ? 'All' : filters.kind}`} on={filters.kind !== 'all'} />}
          items={[
            { value: 'all', label: 'All file types', checked: filters.kind === 'all' },
            ...KINDS.map((k) => ({ value: k, label: k, checked: filters.kind === k })),
          ]}
          onSelect={(v) => setFilters((f) => ({ ...f, kind: v as KindFilter }))}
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
          onSelect={(v) => setFilters((f) => ({ ...f, date: v as DateFilter }))}
        />
        {filtersOn && (
          <button type="button" className="search__reset" onClick={() => setFilters(NO_FILTERS)}>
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
          <p className="search__heading">{heading}</p>
          <div className="search__empty">
            <Owl mood="confused" size={140} />
            <h2 className="search__empty-title">Nothing matches that</h2>
            <p className="search__empty-text">Search reads titles and the text in your files, so try another word</p>
            <Button variant="secondary" onClick={clearSearch}>
              Clear search
            </Button>
          </div>
        </>
      ) : (
        <div className="search__split">
          <div className="search__results">
            <p className="search__heading">{heading}</p>
            {results.length > 0 ? (
              <ul className="search__list" id="search-results" ref={listRef} aria-label="Results" onKeyDown={onListKey}>
                {results.map((r) => (
                  <li
                    key={r.doc.id}
                    id={`search-result-${r.doc.id}`}
                    data-result-id={r.doc.id}
                    aria-current={r === selected ? 'true' : undefined}
                    onPointerEnter={() => setSelectedId(r.doc.id)}
                  >
                    <DocumentCard doc={r.doc} to={`/doc/${r.doc.id}`} selected={r === selected} className="search__card" />
                  </li>
                ))}
              </ul>
            ) : (
              !hasQuery && (
                <p className="search__hint">
                  {state.docs.length
                    ? 'No documents match these filters'
                    : state.settings.cornerOwl
                      ? 'Nothing here yet. Drop files on the owl and they show up here.'
                      : 'Nothing here yet. Drop files anywhere in the app and they show up here.'}
                </p>
              )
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
  const { doc, matches, fieldMatch, previewPage } = result;
  const pageHits = matches.some((m) => m.where === 'page' && m.page === previewPage);
  const meta = [doc.module ?? 'Unsorted', fmtDate(doc.date), doc.kind];
  if (hasQuery && matches.length) meta.push(plural(matches.length, 'match', 'matches'));

  return (
    <aside className="search__preview" aria-label={`Preview: ${doc.title}`}>
      <div className="search__preview-head">
        <div className="search__preview-titles">
          <h2 className="search__preview-title" title={doc.title}>
            {doc.title}
          </h2>
          <p className="search__preview-meta">{meta.join(' · ')}</p>
        </div>
        <ButtonLink variant="primary" to={`/doc/${doc.id}`}>
          Open
        </ButtonLink>
      </div>

      <Link
        to={`/doc/${doc.id}${previewPage > 1 ? `?page=${previewPage}` : ''}`}
        className="search__stage"
        aria-label={`Open ${doc.title} at page ${previewPage}`}
        tabIndex={-1}
      >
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

      {hasQuery && (matches.length > 0 || fieldMatch) && (
        <div className="search__matches">
          <p className="search__matches-title">Matches</p>
          <ul className="search__matches-list">
            {(matches.length ? matches : [fieldMatch!]).map((m, i) => {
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
