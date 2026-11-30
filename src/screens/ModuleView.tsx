import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { DocumentCard } from '../components/DocumentCard';
import { DropZone } from '../components/DropZone';
import { Field, Input } from '../components/Input';
import { ViewToggle } from '../components/ViewToggle';
import { addDays, fmtDate, mondayOf, plural, semesterWeek, weekStart } from '../lib/dates';
import { setPageDropHandler, summarise } from '../app/dropFlow';
import { sortFiles } from '../state/sorting';
import { actions, findModule, useAppState, useToday } from '../state/store';
import { setUi, showToast, useCornerOwl } from '../state/ui';
import type { Doc, FileKind, Module, Settings } from '../state/types';
import './ModuleView.css';

/** Newest date groups are shown until about this many documents; the rest sit behind "Show N older documents". */
const FIRST_PAGE = 11;
const KINDS: FileKind[] = ['PDF', 'PPTX', 'MD', 'DOCX'];

type Group = { date: string; docs: Doc[] };

/** A stored module colour as text: unchanged in the dark theme, darkened to ink on paper in light (--module-text-mix). */
const inkOf = (color: string) => `color-mix(in oklab, ${color} var(--module-text-mix, 100%), black)`;

function groupByDate(docs: Doc[]): Group[] {
  const groups: Group[] = [];
  for (const d of docs) {
    const last = groups[groups.length - 1];
    if (last && last.date === d.date) last.docs.push(d);
    else groups.push({ date: d.date, docs: [d] });
  }
  return groups;
}

/** 2.9 Module View (144:2723) and 2.9e Module View / Empty (144:2733). */
export function ModuleView() {
  const { code = '' } = useParams();
  const state = useAppState();
  const today = useToday();
  const navigate = useNavigate();
  const module = findModule(state, code);
  const valid = !!module;

  // Newest date first; within a date keep library order (stable sort), the same order the Timeline lists them in.
  const docs = useMemo(
    () => state.docs.filter((d) => d.module === code).sort((a, b) => b.date.localeCompare(a.date)),
    [state.docs, code],
  );
  const empty = valid && docs.length === 0;

  const [query, setQuery] = useState('');
  const [view, setView] = useState<'list' | 'grid'>('grid');
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');

  useCornerOwl(busy ? 'eating' : 'idle', busy ? 'Sorting…' : empty ? `Drop ${code} files on me` : 'Drop files on me');

  /** Files dropped on the empty module go straight into it. */
  const dropHere = useCallback(
    async (files: File[]) => {
      setBusy(true);
      try {
        const result = await sortFiles(files, { forceModule: code });
        if (!result.cancelled) showToast({ text: summarise(result).text });
      } finally {
        setBusy(false);
      }
    },
    [code],
  );

  useEffect(() => {
    if (!empty) return;
    setPageDropHandler((files) => void dropHere(files));
    return () => setPageDropHandler(null);
  }, [empty, dropHere]);

  if (!valid || !module) return <Navigate to="/dashboard" replace />;

  const q = query.trim().toLowerCase();
  const filtered = q ? docs.filter((d) => d.title.toLowerCase().includes(q)) : docs;
  const groups = groupByDate(filtered);
  let shownGroups = groups;
  let hidden = 0;
  if (!showAll && !q) {
    shownGroups = [];
    let n = 0;
    for (const g of groups) {
      if (shownGroups.length && n >= FIRST_PAGE) break;
      shownGroups.push(g);
      n += g.docs.length;
    }
    hidden = filtered.length - n;
  }

  const openRename = () => {
    setName(module.name);
    setRenaming(true);
  };
  const saveRename = () => {
    const next = name.trim();
    if (!next) return;
    actions.updateModule(module.code, { name: next });
    setRenaming(false);
  };

  return (
    <div className={`page module-view${empty ? ' module-view--empty' : ''}`}>
      <header className="page-header module-view__header">
        <span className="module-view__dot" style={{ background: module.color }} aria-hidden="true" />
        <div className="page-header__titles">
          <h1 className="page-header__title">{module.code}</h1>
          <p className="page-header__sub">
            {module.name} · {plural(docs.length, 'document')}
          </p>
        </div>
        <div className="module-view__tools">
          <Input
            type="search"
            className="module-view__search"
            placeholder={`Search in ${module.code}`}
            aria-label={`Search in ${module.code}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ViewToggle value={view} onChange={setView} />
        </div>
      </header>

      {module.archived && (
        <div className="module-view__archived" role="status">
          <span>{module.code} is archived: it is hidden from the dashboard, the timeline and the filters. Its documents stay here.</span>
          <Button size="sm" onClick={() => actions.archiveModule(module.code, false)}>
            Unarchive
          </Button>
        </div>
      )}

      {empty ? (
        <DropZone
          grow
          className="module-view__drop"
          heading={`No ${module.code} files yet`}
          sub={`Drop PDF, MD, DOCX or PPTX files here and they go straight into ${module.code}`}
          onFiles={(files) => void dropHere(files)}
        />
      ) : (
        <div className="module-view__split">
          <div className="module-view__docs">
            {shownGroups.map((g) => (
              <section key={g.date} className="module-view__group" aria-label={fmtDate(g.date)}>
                <h2 className="module-view__date">{fmtDate(g.date)}</h2>
                <ul className={`module-view__grid module-view__grid--${view}`}>
                  {g.docs.map((d) => (
                    <li key={d.id}>
                      <DocumentCard doc={d} to={`/doc/${d.id}`} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {q && !filtered.length && (
              <p className="module-view__none">
                No {module.code} documents match "{query.trim()}".
              </p>
            )}
            {hidden > 0 && (
              <Button variant="secondary" onClick={() => setShowAll(true)}>
                Show {plural(hidden, 'older document')}
              </Button>
            )}
          </div>

          <About
            module={module}
            docs={docs}
            settings={state.settings}
            today={today}
            onTimeline={() => {
              setUi({ moduleFilter: module.code });
              navigate('/timeline');
            }}
            onRename={openRename}
          />
        </div>
      )}

      <Dialog
        open={renaming}
        onClose={() => setRenaming(false)}
        title={`Rename ${module.code}`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setRenaming(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="module-view-rename" disabled={!name.trim()}>
              Save
            </Button>
          </>
        }
      >
        <form
          id="module-view-rename"
          onSubmit={(e) => {
            e.preventDefault();
            saveRename();
          }}
        >
          <Field label="Module name" hint={`The code ${module.code} stays the same`}>
            {(id, describedBy) => (
              <Input id={id} value={name} onChange={(e) => setName(e.target.value)} aria-describedby={describedBy} autoComplete="off" />
            )}
          </Field>
        </form>
      </Dialog>
    </div>
  );
}

/** Module Info (63:2480): stats, file types, files per week, notes and actions. */
function About({
  module,
  docs,
  settings,
  today,
  onTimeline,
  onRename,
}: {
  module: Module;
  docs: Doc[];
  settings: Settings;
  today: string;
  onTimeline: () => void;
  onRename: () => void;
}) {
  const start = settings.semesterStart;
  const weeksWithFiles = new Set(docs.map((d) => (start ? semesterWeek(d.date, start) : mondayOf(d.date)))).size;
  const notes = docs.reduce((n, d) => n + d.notes.length, 0);

  const kindCounts = KINDS.map((k) => ({ kind: k, n: docs.filter((d) => d.kind === k).length }));
  const kindMax = Math.max(1, ...kindCounts.map((k) => k.n));

  const mdNotes = docs.filter((d) => d.kind === 'MD').slice(0, 3);

  return (
    <aside className="module-view__about" aria-labelledby="module-view-about">
      <div className="module-view__about-inner">
        <h2 id="module-view-about" className="module-view__about-title">
          About this module
        </h2>

        <div className="module-view__stats">
          <Stat value={docs.length} label={docs.length === 1 ? 'document' : 'documents'} />
          <Stat value={weeksWithFiles} label={weeksWithFiles === 1 ? 'week with files' : 'weeks with files'} />
          <Stat value={notes} label={notes === 1 ? 'note' : 'notes'} />
        </div>

        <p className="module-view__label">File types</p>
        <ul className="module-view__types">
          {kindCounts.map(({ kind, n }) => (
            <li key={kind} className="module-view__type">
              <span className="module-view__type-kind">{kind}</span>
              <span className="module-view__type-bar" aria-hidden="true">
                <span className="module-view__type-fill" style={{ width: `${(n / kindMax) * 100}%`, background: module.color }} />
              </span>
              <span className="module-view__type-count">
                {n}
                <span className="visually-hidden"> {kind} files</span>
              </span>
            </li>
          ))}
        </ul>

        {start && <FilesPerWeek docs={docs} color={module.color} settings={settings} today={today} />}

        {mdNotes.length > 0 && (
          <div className="module-view__notes">
            <p className="module-view__label">Markdown files</p>
            <ul>
              {mdNotes.map((d) => (
                <li key={d.id}>
                  <Link to={`/doc/${d.id}`} className="module-view__note">
                    <span className="module-view__note-kind" style={{ color: inkOf(module.color) }}>
                      {d.kind}
                    </span>
                    <span className="module-view__note-title">{d.title}</span>
                    <span className="module-view__note-date">{fmtDate(d.date)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <span className="module-view__spacer" />

        <div className="module-view__actions">
          <Button variant="secondary" onClick={onTimeline}>
            Show on timeline
          </Button>
          <Button variant="secondary" onClick={onRename}>
            Rename module
          </Button>
        </div>
      </div>
    </aside>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="module-view__stat">
      <span className="module-view__stat-value">{value}</span>
      <span className="module-view__stat-label">{label}</span>
    </div>
  );
}

/** Files per week (66:2521): W1 up to this week; empty weeks keep a thin baseline. */
function FilesPerWeek({ docs, color, settings, today }: { docs: Doc[]; color: string; settings: Settings; today: string }) {
  const start = settings.semesterStart;
  const current = semesterWeek(today, start);
  const last = Math.min(Math.max(current, 1), settings.semesterWeeks);
  const weeks = Array.from({ length: last }, (_, i) => i + 1);
  const counts = weeks.map((w) => docs.filter((d) => semesterWeek(d.date, start) === w).length);
  const max = Math.max(0, ...counts);

  let caption: string;
  if (current < 1) caption = `The semester starts on ${fmtDate(mondayOf(start))}`;
  else if (current > settings.semesterWeeks) caption = `The semester ended on ${fmtDate(addDays(weekStart(settings.semesterWeeks, start), 6))}`;
  else caption = `W${current} is this week, starting ${fmtDate(weekStart(current, start))}`;

  const summary = weeks.map((w, i) => `W${w} ${plural(counts[i], 'file')}`).join(', ');

  return (
    <div className={`module-view__weeks${weeks.length > 10 ? ' module-view__weeks--dense' : ''}`}>
      <p className="module-view__label">Files per week</p>
      <div className="module-view__bars" role="img" aria-label={`Files per week: ${summary}`}>
        {weeks.map((w, i) => {
          const n = counts[i];
          return n ? (
            <span
              key={w}
              className={`module-view__bar${w === current ? ' module-view__bar--now' : ''}`}
              style={{ height: `${Math.max(6, (n / max) * 60)}px`, background: w === current ? color : undefined }}
              title={`W${w}: ${plural(n, 'file')}`}
            />
          ) : (
            <span key={w} className="module-view__bar module-view__bar--empty" title={`W${w}: no files`} />
          );
        })}
      </div>
      <div className="module-view__week-labels" aria-hidden="true">
        {weeks.map((w) => (
          <span key={w} className={w === current ? 'module-view__week-label--now' : undefined}>
            W{w}
          </span>
        ))}
      </div>
      <p className="module-view__caption">{caption}</p>
    </div>
  );
}
