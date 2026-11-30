import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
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
  const all = useMemo(() => {
    const activeCodes = new Set(modules.map((m) => m.code));
    return allDocs.filter((d) => d.module && activeCodes.has(d.module));
  }, [allDocs, modules]);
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

  // Default selection: the latest week with documents before this one (like the Figma "Week 8" summary).
  // Based on all modules, so the filter keeps the week and only changes the count (prototype filter variables).
  const defaultWeek = useMemo(() => {
    const withDocs = [...byWeek.keys()].sort((a, b) => a - b);
    const before = withDocs.filter((w) => w < thisWeek);
    return before.length ? before[before.length - 1] : (withDocs[withDocs.length - 1] ?? clampWeek(thisWeek));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byWeek, thisWeek]);
  const [picked, setPicked] = useState<number | null>(() => weekFromState(location.state));
  // A later navigation that names a week (another "Show on timeline") selects it too.
  const [navKey, setNavKey] = useState(location.key);
  if (navKey !== location.key) {
    setNavKey(location.key);
    const w = weekFromState(location.state);
    if (w !== null) setPicked(w);
  }
  const selectedWeek = clampWeek(picked ?? defaultWeek);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const d of all) c[d.module!] = (c[d.module!] ?? 0) + 1;
    return c;
  }, [all]);

  const empty = all.length === 0;
  const waitingNote = toFolder ? `${plural(waiting, 'file')} in Unsorted` : `${plural(waiting, 'file')} waiting in Sort Review`;
  const sub = [semesterName || 'This semester', semesterStatus(today, semesterStart, weeks), empty ? (waiting ? waitingNote : 'No documents yet') : null]
    .filter(Boolean)
    .join(' · ');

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
    <div className="page tl">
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
        onPickFiles={onPickFiles}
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
  onPickFiles: () => void;
}) {
  const state = useAppState();
  const areaRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ doc: Doc; x: number; y: number; side: 'left' | 'right' } | null>(null);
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

  // Width of the area (padding box) so current-week markers can sit beside the today line, never on it.
  const [areaW, setAreaW] = useState(0);
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    setAreaW(el.clientWidth);
    const ro = new ResizeObserver(() => setAreaW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Left of the line (as in Figma) when the 32px tile fits inside the column, otherwise right of it.
  const nowGap = (areaW / weeks) * todayFrac - NOW_GAP - 16 >= 2 ? -NOW_GAP : NOW_GAP;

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
    areaRef.current?.querySelector<HTMLElement>(`[data-nav="${CSS.escape(key)}"]`)?.focus();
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

  const showCard = (doc: Doc, el: HTMLElement) => {
    const area = areaRef.current;
    if (!area) return;
    const a = area.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // Absolute children are placed from the padding box, so drop the 1px border.
    const x0 = a.left + area.clientLeft;
    const y0 = a.top + area.clientTop;
    const side = r.left - x0 > 360 ? 'left' : 'right';
    setHover({ doc, x: side === 'left' ? r.left - x0 : r.right - x0, y: r.top - y0 + r.height / 2, side });
  };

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
    const left =
      inRange && col.week === thisWeek
        ? `calc(${todayLeft} + ${nowGap}px)`
        : `calc(${(col.week - 1) * colW}% + ${where === 'above' ? 0.34 : 0.56} * ${colW}%)`;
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
                <span className="tl__col-label">W{c.week}</span>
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
          <div className="tl__today-pill" style={{ left: todayLeft }}>
            Today
          </div>
        </>
      )}

      {hover && (
        <div
          className={`tl__hover tl__hover--${hover.side}`}
          style={{ left: hover.x, top: hover.y }}
          role="tooltip"
          id={tipId}
          onPointerEnter={cancelClose}
          onPointerLeave={closeSoon}
        >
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
        </div>
      )}

      {empty && (
        <div className="tl__empty card">
          <Owl mood="idle" size={130} />
          {waiting ? (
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
  );
}
