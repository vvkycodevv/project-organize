import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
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
/** Markdown files listed in About before "Show all N". */
const FIRST_NOTES = 3;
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
  const titleRef = useRef<HTMLHeadingElement>(null);
  const docsRef = useRef<HTMLDivElement>(null);

  useCornerOwl(busy ? 'eating' : 'idle', busy ? 'Sorting…' : empty ? `Drop ${code} files on me` : 'Drop files on me');

  // The drop zone goes away once the first files land here. If focus was in it ("Browse files"),
  // it moves to the first document instead of falling back to the top of the page.
  const pickedFromEmpty = useRef(false);
  useLayoutEffect(() => {
    if (empty || !pickedFromEmpty.current) return;
    pickedFromEmpty.current = false;
    const el = document.activeElement;
    if (!el || el === document.body) (docsRef.current?.querySelector<HTMLElement>('a.doc-card') ?? titleRef.current)?.focus({ preventScroll: true });
  }, [empty]);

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
        <span className="module-view__dot" style={{ '--c': module.color } as CSSProperties} aria-hidden="true" />
        <div className="page-header__titles">
          <h1 className="page-header__title" ref={titleRef} tabIndex={-1}>
            {module.code}
          </h1>
          <p className="page-header__sub">
            {module.name} · {plural(docs.length, 'document')}
          </p>
        </div>
        {/* Search and the list / grid switch act on the documents, so an empty module has none. */}
        {!empty && (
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
        )}
      </header>

      {module.archived && (
        <div className="module-view__archived" role="status">
          <span>{module.code} is archived: it is hidden from the dashboard, the timeline and the filters. Its documents stay here.</span>
          <Button
            size="sm"
            onClick={() => {
              flushSync(() => actions.archiveModule(module.code, false));
              // The banner goes away with its button: keep focus on the page, on its title.
              titleRef.current?.focus();
              showToast({ text: `${module.code} unarchived` });
            }}
          >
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
          onFiles={(files) => {
            pickedFromEmpty.current = !!document.activeElement?.closest('.module-view__drop');
            void dropHere(files);
          }}
        />
      ) : (
        <div className="module-view__split">
          <div className="module-view__docs" ref={docsRef}>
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
                No {module.code} documents match "{query.trim()}"
              </p>
            )}
            {hidden > 0 && (
              <Button
                variant="secondary"
                onClick={() => {
                  const shown = filtered.length - hidden;
                  flushSync(() => setShowAll(true));
                  // The button goes away with the click: keep focus on the first document it revealed.
                  docsRef.current?.querySelectorAll<HTMLElement>('a.doc-card')[shown]?.focus();
                }}
              >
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
              // Open on this module's latest week up to this one (or its latest week), not on a week without its files.
              const start = state.settings.semesterStart;
              const total = state.settings.semesterWeeks;
              const current = start ? semesterWeek(today, start) : 1;
              const inTerm = start ? docs.map((d) => semesterWeek(d.date, start)).filter((w) => w >= 1 && w <= total) : [];
              const upToNow = inTerm.filter((w) => w <= current);
              const week = upToNow.length ? Math.max(...upToNow) : inTerm.length ? Math.max(...inTerm) : null;
              navigate('/timeline', week === null ? undefined : { state: { week } });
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
  const [allNotes, setAllNotes] = useState(false);
  const notesRef = useRef<HTMLUListElement>(null);
  // Semester weeks only: files dated before week 1 or after the last week are not in any of them.
  // Files per week draws every one of these weeks, so the count and the chart agree.
  const weeksWithFiles = start ? termWeeks(docs, settings).size : new Set(docs.map((d) => mondayOf(d.date))).size;
  const notes = docs.reduce((n, d) => n + d.notes.length, 0);

  const kindCounts = KINDS.map((k) => ({ kind: k, n: docs.filter((d) => d.kind === k).length }));
  const kindMax = Math.max(1, ...kindCounts.map((k) => k.n));

  const mdAll = docs.filter((d) => d.kind === 'MD');
  const mdNotes = allNotes ? mdAll : mdAll.slice(0, FIRST_NOTES);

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
                <span className="module-view__type-fill" style={{ width: `${(n / kindMax) * 100}%`, '--c': module.color } as CSSProperties} />
              </span>
              <span className="module-view__type-count">
                {n}
                <span className="visually-hidden"> {kind} {n === 1 ? 'file' : 'files'}</span>
              </span>
            </li>
          ))}
        </ul>

        {start && <FilesPerWeek docs={docs} color={module.color} settings={settings} today={today} />}

        {mdNotes.length > 0 && (
          <div className="module-view__notes">
            <p className="module-view__label">Markdown files</p>
            <ul ref={notesRef}>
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
            {mdAll.length > mdNotes.length && (
              <button
                type="button"
                className="module-view__more"
                onClick={() => {
                  flushSync(() => setAllNotes(true));
                  // The button goes away with the click: keep focus on the first file it revealed.
                  notesRef.current?.querySelectorAll<HTMLElement>('a')[FIRST_NOTES]?.focus();
                }}
              >
                Show all {mdAll.length}
              </button>
            )}
          </div>
        )}

        <span className="module-view__spacer" />

        <div className="module-view__actions">
          {/* An archived module is not on the timeline, so there is nothing to show there. */}
          {module.archived ? (
            <p className="module-view__hint">Archived modules are not on the timeline</p>
          ) : (
            <Button variant="secondary" onClick={onTimeline}>
              Show on timeline
            </Button>
          )}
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

/** The semester weeks that hold files of this module (dates before week 1 or after the last week are in none). */
function termWeeks(docs: Doc[], settings: Settings): Set<number> {
  const start = settings.semesterStart;
  return new Set(docs.map((d) => semesterWeek(d.date, start)).filter((w) => w >= 1 && w <= settings.semesterWeeks));
}

/**
 * Files per week (66:2521): W1 up to this week, or on to the last week with files when some are dated later
 * (the same weeks "weeks with files" counts). Empty weeks keep a thin baseline; later weeks are outlined.
 */
function FilesPerWeek({ docs, color, settings, today }: { docs: Doc[]; color: string; settings: Settings; today: string }) {
  const start = settings.semesterStart;
  const current = semesterWeek(today, start);
  const last = Math.min(settings.semesterWeeks, Math.max(current, 1, ...termWeeks(docs, settings)));
  const weeks = Array.from({ length: last }, (_, i) => i + 1);
  const counts = weeks.map((w) => docs.filter((d) => semesterWeek(d.date, start) === w).length);
  const max = Math.max(0, ...counts);

  let caption: string;
  if (current < 1) caption = `The semester starts on ${fmtDate(start)}`;
  else if (current > settings.semesterWeeks) caption = `The semester ended on ${fmtDate(addDays(weekStart(settings.semesterWeeks, start), 6))}`;
  else caption = `W${current} is this week, starting ${fmtDate(weekStart(current, start))}`;

  const summary = weeks.map((w, i) => `W${w} ${plural(counts[i], 'file')}`).join(', ');

  // Bars sit closer together past 10 weeks. Which weeks get a label depends on the measured slot width.
  const dense = weeks.length > 10;
  const now = Math.min(Math.max(current, 1), last);
  const barsRef = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<{ width: number; gap: number; font: string } | null>(null);
  useLayoutEffect(() => {
    const el = barsRef.current;
    if (!el) return;
    const measure = () => {
      const label = getComputedStyle(el.nextElementSibling?.firstElementChild ?? el);
      const next = { width: el.clientWidth, gap: parseFloat(getComputedStyle(el).columnGap) || 0, font: `${label.fontSize} ${label.fontFamily}` };
      setChart((c) => (c && c.width === next.width && c.gap === next.gap && c.font === next.font ? c : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // The label font may arrive after the first measurement: measure the label widths again then.
    void document.fonts.ready.then(() => setChart((c) => c && { ...c }));
    return () => ro.disconnect();
  }, []);
  const labels = useMemo(() => weekLabels(last, now, chart), [last, now, chart]);

  return (
    <div className={`module-view__weeks${dense ? ' module-view__weeks--dense' : ''}`}>
      <p className="module-view__label">Files per week</p>
      <div className="module-view__bars" ref={barsRef} role="img" aria-label={`Files per week: ${summary}`}>
        {weeks.map((w, i) => {
          const n = counts[i];
          return n ? (
            <span
              key={w}
              className={`module-view__bar${w === current ? ' module-view__bar--now' : w > current ? ' module-view__bar--later' : ''}`}
              style={{ height: `${Math.max(6, (n / max) * 60)}px`, ...(w === current ? { '--c': color } : {}) } as CSSProperties}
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
            {labels.has(w) && <span>{labels.get(w)}</span>}
          </span>
        ))}
      </div>
      <p className="module-view__caption">{caption}</p>
    </div>
  );
}

/** Space kept between two week labels, in px. */
const LABEL_GAP = 5;
let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Text width in px for an 11px label (600 for this week's), or an estimate when canvas is missing. */
function labelWidth(text: string, bold: boolean, font: string): number {
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 7.5;
  measureCtx.font = `${bold ? 600 : 400} ${font}`;
  return measureCtx.measureText(text).width;
}

/**
 * Which weeks of the files-per-week chart get a label, and what it reads. Labels are centred under
 * their bar; the first and last one stay inside the chart when they are wider than their slot.
 * Every label reads "W3" when they all fit like that. Otherwise the first keeps the W, the rest are
 * plain numbers, and only every 2nd, 3rd, ... week is labelled, so no two labels run together.
 * This week and the first and last week are always among them.
 */
function weekLabels(n: number, now: number, chart: { width: number; gap: number; font: string } | null): Map<number, string> {
  const pick = (step: number, short: boolean) => {
    const anchors = [now, ...[1, n].filter((w) => w !== now && Math.abs(w - now) >= step)];
    const out = new Map<number, string>();
    for (let w = 1; w <= n; w++) {
      if (anchors.includes(w) || ((w - 1) % step === 0 && anchors.every((a) => Math.abs(a - w) >= step))) {
        out.set(w, short && w !== 1 ? String(w) : `W${w}`);
      }
    }
    return out;
  };
  // Not measured yet: a guess from the number of weeks.
  if (!chart || chart.width <= 0) return pick(n > 16 ? 2 : 1, n > 10);

  const { width, gap, font } = chart;
  const pitch = (width + gap) / n;
  const slot = pitch - gap;
  const fits = (labels: Map<number, string>) => {
    let prevRight = -Infinity;
    for (const [w, text] of labels) {
      const tw = labelWidth(text, w === now, font);
      let left = (w - 1) * pitch + slot / 2 - tw / 2;
      if (tw > slot && w === 1) left = 0;
      else if (tw > slot && w === n) left = width - tw;
      if (left - prevRight < LABEL_GAP) return false;
      prevRight = left + tw;
    }
    return true;
  };
  const full = pick(1, false);
  if (fits(full)) return full;
  for (let step = 1; step < n; step++) {
    const labels = pick(step, true);
    if (fits(labels)) return labels;
  }
  return pick(n, true);
}
