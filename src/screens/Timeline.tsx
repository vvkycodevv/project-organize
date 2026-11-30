import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button, ButtonLink } from '../components/Button';
import { DocumentCard, TypeThumb } from '../components/DocumentCard';
import { ModuleFilter } from '../components/ModuleFilter';
import { Owl } from '../components/Owl/Owl';
import { dayOfWeek, fmtDate, plural, semesterStatus, semesterWeek, weekRange } from '../lib/dates';
import { unsortedDocs, useAppState, useToday } from '../state/store';
import type { Doc } from '../state/types';
import { setUi, useUi } from '../state/ui';
import './Timeline.css';

const MAX_TILES = 3;
/** Today line inside its week column: Mon..Sun spread over 23%..92%, so Tuesday sits at ~34.5% (Figma 59:2400). */
const todayFraction = (day: number) => 0.23 + day * 0.115;
/** Markers in the current week sit 24px beside the today line (Figma 74:2584 vs 59:2400). */
const NOW_GAP = 24;
/** Half a file tile plus 2px: markers are kept this far inside the chart, so the first and last week are never cut. */
const EDGE_INSET = 18;
/** Columns narrower than this (a long semester) would push week 1's tiles, kept EDGE_INSET inside, onto week 2's. */
const NARROW_COL = 38;
/** Room a week number needs in the header (two digits and a gap); narrower columns label every second or third week. */
const LABEL_PITCH = 16;

/** Focus that came from the keyboard (Tab, arrow keys), not from a click or tap. */
function keyboardFocus(el: Element) {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

type Stack = { docs: Doc[]; overflow: number };
type WeekCol = { week: number; above: Stack; below: Stack; all: Doc[] };

/**
 * Split a week's documents into two stacks (above / below the axis), keeping each module together.
 * Sides are decided on the unfiltered week so the module filter only hides markers, as in the prototype.
 */
function stacksFor(docs: Doc[], keep: (d: Doc) => boolean): { above: Stack; below: Stack } {
  const groups = new Map<string, Doc[]>();
  for (const d of [...docs].sort((a, b) => a.date.localeCompare(b.date))) {
    const g = groups.get(d.module!) ?? [];
    g.push(d);
    groups.set(d.module!, g);
  }
  const above: Doc[] = [];
  const below: Doc[] = [];
  for (const g of [...groups.values()].sort((a, b) => b.length - a.length)) {
    (above.length <= below.length ? above : below).push(...g);
  }
  const cut = (all: Doc[]): Stack => {
    const list = all.filter(keep);
    return list.length > MAX_TILES
      ? { docs: list.slice(0, MAX_TILES - 1), overflow: list.length - (MAX_TILES - 1) }
      : { docs: list, overflow: 0 };
  };
  return { above: cut(above), below: cut(below) };
}

/** "Show on timeline" (module page) passes the week to open in the navigation state. */
function weekFromState(st: unknown): number | null {
  const w = (st as { week?: unknown } | null)?.week;
  return typeof w === 'number' && Number.isInteger(w) ? w : null;
}

/** The week a drop just filed into: the one holding most of the files still marked new, the later one on a tie. */
function freshWeek(byWeek: Map<number, Doc[]>): number | null {
  let best: number | null = null;
  let most = 0;
  for (const [w, list] of byWeek) {
    const n = list.filter((d) => d.isNew).length;
    if (n && (n > most || (n === most && best !== null && w > best))) {
      best = w;
      most = n;
    }
  }
  return best;
}

/** 2.8 Timeline (144:2722) and 2.8e Timeline / Empty (144:2732). */
export function Timeline({ active, onPickFiles }: { active: boolean; onPickFiles: () => void }) {
  const state = useAppState();
  const today = useToday();
  const ui = useUi();
  const location = useLocation();
  const navigate = useNavigate();
  const { semesterStart, semesterWeeks: weeks, semesterName } = state.settings;
  const { docs: allDocs, modules: allModules } = state;
  // Archived modules are hidden here (and from the filter), so the counts add up.
  // Memoised on the stored arrays, so the week maps below are only rebuilt when documents or modules change.
  const modules = useMemo(() => allModules.filter((m) => !m.archived), [allModules]);
  const filter = modules.some((m) => m.code === ui.moduleFilter) ? ui.moduleFilter : 'all';
  const activeCodes = useMemo(() => new Set(modules.map((m) => m.code)), [modules]);
  const all = useMemo(() => allDocs.filter((d) => d.module && activeCodes.has(d.module)), [allDocs, activeCodes]);
  // Filed documents the timeline leaves out because their module is archived.
  const archivedDocs = allDocs.filter((d) => d.module && !activeCodes.has(d.module)).length;
  const allArchived = allModules.length > 0 && modules.length === 0;
  const waiting = unsortedDocs(state).length;
  const toFolder = state.settings.unplaceable === 'folder';
  const thisWeek = semesterStart ? semesterWeek(today, semesterStart) : 1;
  const clampWeek = (w: number) => Math.min(weeks, Math.max(1, w));

  // Documents dated before week 1 or after the last week are listed apart, never folded into an edge week.
  const { byWeek, outside } = useMemo(() => {
    const map = new Map<number, Doc[]>();
    const out: Doc[] = [];
    for (const d of all) {
      const w = semesterWeek(d.date, semesterStart);
      if (w < 1 || w > weeks) out.push(d);
      else map.set(w, [...(map.get(w) ?? []), d]);
    }
    return { byWeek: map, outside: out.sort((a, b) => a.date.localeCompare(b.date)) };
  }, [all, weeks, semesterStart]);

  const cols = useMemo<WeekCol[]>(() => {
    const keep = (d: Doc) => filter === 'all' || d.module === filter;
    return Array.from({ length: weeks }, (_, i) => {
      const list = byWeek.get(i + 1) ?? [];
      return { week: i + 1, all: list.filter(keep), ...stacksFor(list, keep) };
    });
  }, [byWeek, filter, weeks]);

  // Default selection: the week a drop just filed into, so the new files are listed; otherwise the latest
  // week with documents before this one (like the Figma "Week 8" summary).
  // Based on all modules, so the filter keeps the week and only changes the count (prototype filter variables).
  const fresh = useMemo(() => freshWeek(byWeek), [byWeek]);
  const defaultWeek = useMemo(() => {
    if (fresh !== null) return fresh;
    const withDocs = [...byWeek.keys()].sort((a, b) => a - b);
    const before = withDocs.filter((w) => w < thisWeek);
    return before.length ? before[before.length - 1] : (withDocs[withDocs.length - 1] ?? clampWeek(thisWeek));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byWeek, fresh, thisWeek]);
  const [picked, setPicked] = useState<number | null>(() => weekFromState(location.state));
  // A later navigation that names a week (another "Show on timeline", the drop toast's View) selects it too.
  const [navKey, setNavKey] = useState(location.key);
  if (navKey !== location.key) {
    setNavKey(location.key);
    const w = weekFromState(location.state);
    if (w !== null) setPicked(w);
  }
  // A new drop selects the week its files went to, also over a week picked earlier.
  const freshIds = all
    .filter((d) => d.isNew)
    .map((d) => d.id)
    .join(' ');
  const [seenFresh, setSeenFresh] = useState(freshIds);
  if (seenFresh !== freshIds) {
    setSeenFresh(freshIds);
    if (fresh !== null) setPicked(fresh);
  }
  const selectedWeek = clampWeek(picked ?? defaultWeek);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const d of all) c[d.module!] = (c[d.module!] ?? 0) + 1;
    return c;
  }, [all]);

  const empty = all.length === 0;
  const waitingNote = toFolder ? `${plural(waiting, 'file')} in Unsorted` : `${plural(waiting, 'file')} waiting in Sort Review`;
  const emptyNote = allArchived
    ? 'All your modules are archived'
    : waiting
      ? waitingNote
      : archivedDocs
        ? `${plural(archivedDocs, 'document')} in archived modules`
        : 'No documents yet';
  const sub = [semesterName || 'This semester', semesterStatus(today, semesterStart, weeks), empty ? emptyNote : null].filter(Boolean).join(' · ');

  const outsideShown = outside.filter((d) => filter === 'all' || d.module === filter);
  const sel = cols[selectedWeek - 1];
  const [ws, we] = weekRange(selectedWeek, semesterStart);
  const selDocs = [...(sel?.all ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  /** "3 documents", "2 MATH documents", "No MATH documents": the heading says which week. */
  const summaryFor = (week: number, f: string) => {
    const n = (byWeek.get(week) ?? []).filter((d) => f === 'all' || d.module === f).length;
    const what = f === 'all' ? 'document' : `${f} document`;
    return n ? plural(n, what) : `No ${what}s`;
  };

  // Week and filter changes are announced as one short line, not by reading out every card.
  const [live, setLive] = useState('');
  const announce = (week: number, f: string) => setLive(`Week ${week}, ${summaryFor(week, f).replace(/^No /, 'no ')}`);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // "Drop documents" in the empty state goes away once the chosen files land: on the timeline (focus
  // moves to the week that lists them) or in Sort Review (the empty card changes; focus moves to its
  // first action), instead of falling back to the top of the page.
  const pageRef = useRef<HTMLDivElement>(null);
  const pickedFromEmpty = useRef(false);
  const pickFromEmpty = () => {
    pickedFromEmpty.current = true;
    onPickFiles();
  };
  useLayoutEffect(() => {
    if (!pickedFromEmpty.current) return;
    const el = document.activeElement;
    if (el && el !== document.body) return;
    pickedFromEmpty.current = false;
    const to = empty ? pageRef.current?.querySelector<HTMLElement>('.tl__empty .btn') : headingRef.current;
    to?.focus({ preventScroll: true });
  }, [empty, waiting]);

  const selectWeek = (w: number, fromKeyboard: boolean) => {
    if (!fromKeyboard) {
      setPicked(w);
      announce(w, filter);
    } else {
      // Keyboard: land on the week's summary, so its documents are the next Tab stops.
      flushSync(() => setPicked(w));
      headingRef.current?.focus();
    }
  };

  // The chosen week is kept in the history entry, so Back from a document returns to it.
  useEffect(() => {
    if (!active || picked === null || weekFromState(location.state) === picked) return;
    navigate(location.pathname, { replace: true, state: { week: picked } });
  }, [active, picked, location, navigate]);

  return (
    <div className="page tl" ref={pageRef}>
      <header className="page-header tl__header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Timeline</h1>
          <p className="page-header__sub">{sub}</p>
        </div>
        {/* 2.8e keeps the filter in the header too (46:1762). */}
        <ModuleFilter
          modules={modules}
          counts={counts}
          total={all.length}
          value={filter}
          onChange={(v) => {
            setUi({ moduleFilter: v });
            if (!empty) announce(selectedWeek, v);
          }}
        />
      </header>

      <TimelineArea
        cols={cols}
        weeks={weeks}
        thisWeek={thisWeek}
        todayFrac={todayFraction(dayOfWeek(today))}
        selectedWeek={selectedWeek}
        onSelectWeek={selectWeek}
        interactive={active}
        empty={empty}
        waiting={waiting}
        toFolder={toFolder}
        allArchived={allArchived}
        archivedDocs={archivedDocs}
        onPickFiles={pickFromEmpty}
      />

      <div className="visually-hidden" role="status">
        {live}
      </div>

      {!empty && (
        <section className="tl__selected" aria-labelledby="tl-selected">
          <h2 className="tl__selected-title" id="tl-selected" ref={headingRef} tabIndex={-1}>
            Week {selectedWeek} · {fmtDate(ws)} to {fmtDate(we)} · {summaryFor(selectedWeek, filter)}
          </h2>
          {selDocs.length > 0 && (
            <div className="tl__week-docs">
              {selDocs.map((d) => (
                <DocumentCard key={d.id} doc={d} to={`/doc/${d.id}`} />
              ))}
            </div>
          )}
        </section>
      )}
      {outsideShown.length > 0 && (
        <section className="tl__selected" aria-labelledby="tl-outside">
          <h2 className="tl__selected-title" id="tl-outside">
            Outside this semester · {plural(outsideShown.length, 'document')}
          </h2>
          <div className="tl__week-docs">
            {outsideShown.map((d) => (
              <DocumentCard key={d.id} doc={d} to={`/doc/${d.id}`} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function TimelineArea({
  cols,
  weeks,
  thisWeek,
  todayFrac,
  selectedWeek,
  onSelectWeek,
  interactive,
  empty,
  waiting,
  toFolder,
  allArchived,
  archivedDocs,
  onPickFiles,
}: {
  cols: WeekCol[];
  weeks: number;
  thisWeek: number;
  todayFrac: number;
  selectedWeek: number;
  onSelectWeek: (w: number, fromKeyboard: boolean) => void;
  interactive: boolean;
  empty: boolean;
  waiting: number;
  toFolder: boolean;
  allArchived: boolean;
  archivedDocs: number;
  onPickFiles: () => void;
}) {
  const state = useAppState();
  const scrollRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ doc: Doc; el: HTMLElement } | null>(null);
  const tipId = useId();
  const hintId = useId();
  // The card stays while the pointer moves from the tile onto it (WCAG 1.4.13 hoverable)...
  const closeTimer = useRef<number | undefined>(undefined);
  const cancelClose = () => window.clearTimeout(closeTimer.current);
  const closeSoon = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setHover(null), 120);
  };
  useEffect(() => cancelClose, []);
  // ...and Escape dismisses it wherever focus is (1.4.13 dismissible), not only on a focused tile.
  useEffect(() => {
    if (!hover) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setHover(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hover]);
  const color = (code: string | null) => state.modules.find((m) => m.code === code)?.color ?? 'var(--color-text-muted)';
  const colW = 100 / weeks;
  const inRange = thisWeek >= 1 && thisWeek <= weeks;
  const todayLeft = `${(thisWeek - 1 + todayFrac) * colW}%`;

  // Width of the area so current-week markers can sit beside the today line, never on it.
  const [areaW, setAreaW] = useState(0);
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    setAreaW(el.clientWidth);
    const ro = new ResizeObserver(() => setAreaW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /*
   * Current-week markers: left of the line (as in Figma) when the 32px tile fits inside the column,
   * else right of it when that stays clear of the next week's tiles, else left of it when that stays
   * clear of the previous week's, else in the column's middle when that stays clear of both (a phone).
   * A narrower column (a long semester) puts them where every other week has its markers (null).
   */
  const colPx = areaW / weeks;
  const linePx = colPx * todayFrac;
  const nowLeft =
    linePx - NOW_GAP - 16 >= 2
      ? `calc(${todayLeft} - ${NOW_GAP}px)`
      : linePx + NOW_GAP <= 1.34 * colPx - 36
        ? `calc(${todayLeft} + ${NOW_GAP}px)`
        : linePx - NOW_GAP >= 36 - 0.44 * colPx
          ? `calc(${todayLeft} - ${NOW_GAP}px)`
          : 0.84 * colPx >= 36
            ? `${(thisWeek - 0.5) * colW}%`
            : null;
  const narrow = colPx > 0 && colPx < NARROW_COL;
  /*
   * Week labels: "W12" while the column has room, the bare number when it is narrower than 32px. An
   * empty chart keeps the window's width (no tiles to make room for), so a long semester on a phone
   * labels only every second or third week, counted from this one; each column still names its week.
   */
  const shortLabels = colPx > 0 && colPx < 32;
  const labelStep = colPx > 0 ? Math.max(1, Math.ceil(LABEL_PITCH / colPx)) : 1;
  const labelFrom = inRange ? thisWeek : 1;
  const labelled = (w: number) => (w - labelFrom) % labelStep === 0;

  // On a phone the chart scrolls sideways inside its frame: bring the selected week into view when it is not.
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!sc || sc.scrollWidth <= sc.clientWidth + 1 || !colPx) return;
    const l = (selectedWeek - 1) * colPx;
    if (l >= sc.scrollLeft && l + colPx <= sc.scrollLeft + sc.clientWidth) return;
    sc.scrollLeft = Math.max(0, l + colPx / 2 - sc.clientWidth / 2);
  }, [selectedWeek, colPx]);
  /*
   * ...and keep the week or file that has keyboard focus wholly in view (focus alone leaves a half-shown
   * one where it is). Only keyboard focus: a click or tap focuses its target on press, and scrolling
   * then would move the target from under the pointer, so the release would miss it.
   */
  const reveal = (el: Element) => {
    const sc = scrollRef.current;
    if (!sc || sc.scrollWidth <= sc.clientWidth + 1) return;
    const f = sc.getBoundingClientRect();
    const from = f.left + sc.clientLeft + 8;
    const to = f.left + sc.clientLeft + sc.clientWidth - 8;
    const r = el.getBoundingClientRect();
    if (r.left < from) sc.scrollLeft -= from - r.left;
    else if (r.right > to) sc.scrollLeft += r.right - to;
  };

  // The hover card is drawn over the page (not inside the chart's frame), beside its tile and inside the window.
  useLayoutEffect(() => {
    if (!hover) return;
    const place = () => {
      if (!hover.el.isConnected) return setHover(null);
      placeTip(tipRef.current, hover.el, scrollRef.current);
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [hover]);

  /*
   * The grid is one Tab stop (roving tabindex): Left / Right move between weeks, Up / Down run
   * through a week's files from the top tile to the bottom one, Home / End jump to the first and
   * last week. Each column lists its week button first, then its tiles in screen order.
   */
  const columns = useMemo(
    () =>
      cols.map((c) => [
        `week:${c.week}`,
        ...(c.above.overflow ? [`more:${c.week}:above`] : []),
        ...c.above.docs.map((d) => `doc:${d.id}`),
        ...c.below.docs.map((d) => `doc:${d.id}`),
        ...(c.below.overflow ? [`more:${c.week}:below`] : []),
      ]),
    [cols],
  );
  const [cursor, setCursor] = useState<string | null>(null);
  const current = cursor && columns.some((c) => c.includes(cursor)) ? cursor : `week:${selectedWeek}`;
  const stop = (key: string) => (interactive && !empty && key === current ? 0 : -1);
  const focusKey = (key: string) => {
    setCursor(key);
    const el = areaRef.current?.querySelector<HTMLElement>(`[data-nav="${CSS.escape(key)}"]`);
    if (!el) return;
    el.focus();
    reveal(el);
  };
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const key = (e.target as HTMLElement).closest('[data-nav]')?.getAttribute('data-nav');
    if (!key) return;
    const ci = columns.findIndex((c) => c.includes(key));
    if (ci < 0) return;
    const ri = columns[ci].indexOf(key);
    const last = columns.length - 1;
    let next: string | undefined;
    if (e.key === 'ArrowRight') next = columns[Math.min(ci + 1, last)][0];
    else if (e.key === 'ArrowLeft') next = columns[Math.max(ci - 1, 0)][0];
    else if (e.key === 'ArrowDown') next = columns[ci][Math.min(ri + 1, columns[ci].length - 1)];
    else if (e.key === 'ArrowUp') next = columns[ci][Math.max(ri - 1, 0)];
    else if (e.key === 'Home') next = columns[0][0];
    else if (e.key === 'End') next = columns[last][0];
    if (!next) return;
    e.preventDefault();
    focusKey(next);
  };

  const showCard = (doc: Doc, el: HTMLElement) => setHover({ doc, el });

  const renderStack = (col: WeekCol, stack: Stack, where: 'above' | 'below') => {
    if (!stack.docs.length && !stack.overflow) return null;
    const nearest = where === 'above' ? stack.docs[stack.docs.length - 1] : stack.docs[0];
    const tiles = stack.docs.map((d) => {
      const c = color(d.module);
      const on = hover?.doc.id === d.id;
      const key = `doc:${d.id}`;
      // A plain link: Ctrl/Cmd-click, middle-click and "Open in new tab" behave like any other link.
      return (
        <Link
          key={d.id}
          to={`/doc/${d.id}`}
          data-nav={key}
          className={`tl__tile${on ? ' tl__tile--on' : ''}`}
          style={{ '--c': c } as CSSProperties}
          aria-label={`${d.kind}: ${d.title}, ${d.module}, ${fmtDate(d.date)}`}
          tabIndex={stop(key)}
          aria-describedby={on ? tipId : undefined}
          onPointerEnter={(e) => {
            cancelClose();
            showCard(d, e.currentTarget);
          }}
          onPointerLeave={closeSoon}
          onFocus={(e) => {
            setCursor(key);
            cancelClose();
            showCard(d, e.currentTarget);
          }}
          onBlur={() => setHover(null)}
        >
          {d.kind}
        </Link>
      );
    });
    const moreKey = `more:${col.week}:${where}`;
    const more = stack.overflow ? (
      <button
        key="more"
        type="button"
        data-nav={moreKey}
        className="tl__tile tl__tile--more"
        onClick={(e) => onSelectWeek(col.week, e.detail === 0)}
        onFocus={() => setCursor(moreKey)}
        tabIndex={stop(moreKey)}
        aria-label={`+${stack.overflow}, ${stack.overflow} more in week ${col.week}`}
      >
        +{stack.overflow}
      </button>
    ) : null;
    const stem = <span className="tl__stem" style={{ background: color(nearest?.module ?? null) }} />;
    // Narrow columns: every week's stacks evenly spread between the two insets (each within 3px of its
    // column's middle), so neighbouring weeks stay a column apart and week 1 and the last week stay whole.
    const at = narrow
      ? `calc(${EDGE_INSET}px + ${col.week - 1} * (100% - ${2 * EDGE_INSET}px) / ${Math.max(1, weeks - 1)})`
      : inRange && col.week === thisWeek && nowLeft
        ? nowLeft
        : `calc(${(col.week - 1) * colW}% + ${where === 'above' ? 0.34 : 0.56} * ${colW}%)`;
    const left = `clamp(${EDGE_INSET}px, ${at}, calc(100% - ${EDGE_INSET}px))`;
    return (
      <div className={`tl__marker tl__marker--${where}`} style={{ left }}>
        {where === 'above' ? (
          <>
            <div className="tl__tiles">
              {more}
              {tiles}
            </div>
            {stem}
          </>
        ) : (
          <>
            {stem}
            <div className="tl__tiles">
              {tiles}
              {more}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="tl__scroll" ref={scrollRef}>
        <div
          className={`tl__area${empty ? ' tl__area--empty' : ''}`}
          ref={areaRef}
          style={{ '--weeks': weeks, ...(inRange ? { '--today': todayLeft } : {}) } as CSSProperties}
        >
          {/* Each week's markers follow its column in the DOM, so screen readers go W1, its files, W2, ... */}
          <div
            className="tl__grid"
            role={empty ? undefined : 'group'}
            aria-label={empty ? undefined : 'Semester weeks'}
            aria-describedby={empty ? undefined : hintId}
            aria-hidden={empty || undefined}
            onKeyDown={empty ? undefined : onGridKey}
            onFocus={
              empty
                ? undefined
                : (e) => {
                    if (keyboardFocus(e.target)) reveal(e.target);
                  }
            }
          >
            {cols.map((c) => {
              const key = `week:${c.week}`;
              return (
                <Fragment key={c.week}>
                  <button
                    type="button"
                    data-nav={key}
                    className={`tl__col${c.week === thisWeek ? ' tl__col--now' : ''}${c.week === selectedWeek && !empty ? ' tl__col--selected' : ''}`}
                    onClick={(e) => onSelectWeek(c.week, e.detail === 0)}
                    onFocus={() => setCursor(key)}
                    tabIndex={stop(key)}
                    aria-pressed={c.week === selectedWeek}
                    aria-label={`W${c.week}, week ${c.week}, ${c.all.length} ${c.all.length === 1 ? 'document' : 'documents'}`}
                  >
                    {labelled(c.week) && <span className="tl__col-label">{shortLabels ? c.week : `W${c.week}`}</span>}
                  </button>
                  {!empty && (
                    <div className="tl__markers">
                      {renderStack(c, c.above, 'above')}
                      {renderStack(c, c.below, 'below')}
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
          {!empty && (
            <p id={hintId} className="visually-hidden">
              Arrow keys move between weeks and their files
            </p>
          )}
          <div className="tl__axis" />
          {inRange && (
            <>
              <div className="tl__today-line" style={{ left: todayLeft }} />
              {/* The chip stays whole at the chart's edges (Monday of week 1, the last weekend); the line does not move. */}
              <div className="tl__today-pill" style={{ left: `clamp(32px, ${todayLeft}, calc(100% - 32px))` }}>
                Today
              </div>
            </>
          )}

          {empty && (
            <div className="tl__empty card">
              <Owl mood="idle" size={130} />
              {allArchived ? (
                <>
                  <h2 className="tl__empty-title">All your modules are archived</h2>
                  <p className="tl__empty-text">Unarchive a module in Settings and its documents come back to the timeline</p>
                  <ButtonLink to="/settings" variant="primary" tabIndex={interactive ? 0 : -1}>
                    Open Settings
                  </ButtonLink>
                </>
              ) : waiting ? (
                <>
                  <h2 className="tl__empty-title">Nothing on your timeline yet</h2>
                  <p className="tl__empty-text">
                    {waiting === 1
                      ? toFolder
                        ? '1 file is in Unsorted. Give it a module in Sort Review and it lands on its week.'
                        : '1 file is waiting in Sort Review. Give it a module and it lands on its week.'
                      : toFolder
                        ? `${waiting} files are in Unsorted. Give them a module in Sort Review and they land on their week.`
                        : `${waiting} files are waiting in Sort Review. Give them a module and they land on their week.`}
                  </p>
                  <div className="tl__empty-actions">
                    <ButtonLink to="/review" variant="primary" tabIndex={interactive ? 0 : -1}>
                      Review
                    </ButtonLink>
                    <Button onClick={onPickFiles} tabIndex={interactive ? 0 : -1}>
                      Drop documents
                    </Button>
                  </div>
                </>
              ) : archivedDocs ? (
                <>
                  <h2 className="tl__empty-title">Nothing on your timeline yet</h2>
                  <p className="tl__empty-text">
                    {archivedDocs === 1 ? 'Your only document is in an archived module.' : `Your ${archivedDocs} documents are in archived modules.`} Unarchive
                    a module in Settings to bring its documents back here, or drop new files.
                  </p>
                  <div className="tl__empty-actions">
                    <Button variant="primary" onClick={onPickFiles} tabIndex={interactive ? 0 : -1}>
                      Drop documents
                    </Button>
                    <ButtonLink to="/settings" tabIndex={interactive ? 0 : -1}>
                      Open Settings
                    </ButtonLink>
                  </div>
                </>
              ) : (
                <>
                  <h2 className="tl__empty-title">Your timeline is still empty</h2>
                  <p className="tl__empty-text">Drop a few files and each one lands on the week it belongs to</p>
                  <Button variant="primary" onClick={onPickFiles} tabIndex={interactive ? 0 : -1}>
                    Drop documents
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {hover &&
        interactive &&
        createPortal(
          <div className="tl__hover" ref={tipRef} role="tooltip" id={tipId} onPointerEnter={cancelClose} onPointerLeave={closeSoon}>
            <span className="tl__connector" />
            <div className="tl__hover-card">
              <TypeThumb kind={hover.doc.kind} color={color(hover.doc.module)} />
              <span className="tl__hover-info">
                <span className="tl__hover-title">{hover.doc.title}</span>
                <span className="tl__hover-meta">
                  {hover.doc.module} · {fmtDate(hover.doc.date)}
                </span>
              </span>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Space kept between the hover card and the window edge, and the connector's length. */
const TIP_EDGE = 8;
const TIP_GAP = 16;

/**
 * Place the hover card beside its tile: on the left when it fits there, else on the right, else
 * (a narrow window) under the tile or above it. It is kept inside the page area (below the top bar,
 * inside the window), and its connector keeps pointing at the tile. Hidden while the tile is scrolled
 * out of sight, sideways in the chart's frame or out of the page area.
 */
function placeTip(tip: HTMLElement | null, tile: HTMLElement, frame: HTMLElement | null) {
  const card = tip?.querySelector<HTMLElement>('.tl__hover-card');
  const line = tip?.querySelector<HTMLElement>('.tl__connector');
  if (!tip || !card || !line) return;
  const r = tile.getBoundingClientRect();
  const f = frame?.getBoundingClientRect();
  const page = document.getElementById('main')?.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const top = Math.max(0, page?.top ?? 0) + TIP_EDGE;
  const bottom = Math.min(document.documentElement.clientHeight, page?.bottom ?? Infinity) - TIP_EDGE;
  const outOfSight = (f && (r.right <= f.left || r.left >= f.right)) || r.bottom <= top - TIP_EDGE || r.top >= bottom + TIP_EDGE;
  tip.style.visibility = outOfSight ? 'hidden' : '';
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  const set = (el: HTMLElement, left: number, y: number) => {
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(y)}px`;
  };
  const roomLeft = r.left - TIP_GAP - TIP_EDGE;
  const roomRight = vw - r.right - TIP_GAP - TIP_EDGE;
  if (roomLeft >= cw || roomRight >= cw) {
    const onLeft = roomLeft >= cw;
    tip.dataset.side = onLeft ? 'left' : 'right';
    set(line, onLeft ? r.left - TIP_GAP : r.right, cy - 1);
    set(card, onLeft ? r.left - TIP_GAP - cw : r.right + TIP_GAP, clamp(cy - ch / 2, top, bottom - ch));
    return;
  }
  const below = bottom - r.bottom - TIP_GAP >= ch || bottom - r.bottom > r.top - top;
  tip.dataset.side = below ? 'below' : 'above';
  set(line, cx - 1, below ? r.bottom : r.top - TIP_GAP);
  set(card, clamp(cx - cw / 2, TIP_EDGE, vw - TIP_EDGE - cw), below ? r.bottom + TIP_GAP : r.top - TIP_GAP - ch);
}
