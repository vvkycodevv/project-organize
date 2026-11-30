import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router';
import { ButtonLink } from '../components/Button';
import { DocumentCard, TypeThumb } from '../components/DocumentCard';
import { ModuleFilter } from '../components/ModuleFilter';
import { Owl } from '../components/Owl/Owl';
import { dayOfWeek, fmtDate, plural, semesterWeek, weekRange } from '../lib/dates';
import { activeModules, filedDocs, useAppState, useToday } from '../state/store';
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

/** 2.8 Timeline (144:2722) and 2.8e Timeline / Empty (144:2732). */
export function Timeline({ active }: { active: boolean }) {
  const state = useAppState();
  const today = useToday();
  const ui = useUi();
  const navigate = useNavigate();
  const { semesterStart, semesterWeeks: weeks, semesterName } = state.settings;
  const modules = activeModules(state);
  const filter = modules.some((m) => m.code === ui.moduleFilter) ? ui.moduleFilter : 'all';
  // Archived modules are hidden here (and from the filter), so the counts add up.
  const activeCodes = new Set(modules.map((m) => m.code));
  const all = filedDocs(state).filter((d) => activeCodes.has(d.module!));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.length, state.docs, weeks, semesterStart, modules]);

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
  const [picked, setPicked] = useState<number | null>(null);
  const selectedWeek = picked ?? defaultWeek;

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const d of all) c[d.module!] = (c[d.module!] ?? 0) + 1;
    return c;
  }, [all]);

  const empty = all.length === 0;
  const inSemester = thisWeek >= 1 && thisWeek <= weeks;
  const sub = [
    semesterName || 'This semester',
    inSemester ? `Week ${thisWeek} of ${weeks}` : thisWeek < 1 ? 'Semester starts soon' : 'Semester finished',
    empty ? 'No documents yet' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const outsideShown = outside.filter((d) => filter === 'all' || d.module === filter);
  const sel = cols[selectedWeek - 1];
  const [ws, we] = weekRange(selectedWeek, semesterStart);
  const selDocs = [...(sel?.all ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const mod = modules.find((m) => m.code === filter);
  const summaryCount =
    filter === 'all'
      ? selDocs.length
        ? `${selDocs.length} document${selDocs.length === 1 ? '' : 's'}`
        : 'No documents this week'
      : selDocs.length
        ? `${selDocs.length} ${mod?.code} document${selDocs.length === 1 ? '' : 's'}`
        : `No ${mod?.code} documents this week`;

  return (
    <div className="page tl">
      <header className="page-header tl__header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Timeline</h1>
          <p className="page-header__sub">{sub}</p>
        </div>
        {/* 2.8e keeps the filter in the header too (46:1762). */}
        <ModuleFilter modules={modules} counts={counts} total={all.length} value={filter} onChange={(v) => setUi({ moduleFilter: v })} />
      </header>

      <TimelineArea
        cols={cols}
        weeks={weeks}
        thisWeek={thisWeek}
        todayFrac={todayFraction(dayOfWeek(today))}
        selectedWeek={selectedWeek}
        onSelectWeek={setPicked}
        onOpen={(d) => navigate(`/doc/${d.id}`)}
        interactive={active}
        empty={empty}
      />

      {!empty && (
        <section className="tl__selected" aria-live="polite">
          <h2 className="tl__selected-title">
            Week {selectedWeek} · {fmtDate(ws)} to {fmtDate(we)} · {summaryCount}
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
  onOpen,
  interactive,
  empty,
}: {
  cols: WeekCol[];
  weeks: number;
  thisWeek: number;
  todayFrac: number;
  selectedWeek: number;
  onSelectWeek: (w: number) => void;
  onOpen: (d: Doc) => void;
  interactive: boolean;
  empty: boolean;
}) {
  const state = useAppState();
  const areaRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ doc: Doc; x: number; y: number; side: 'left' | 'right' } | null>(null);
  const tipId = useId();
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
    const onKey = (e: KeyboardEvent) => {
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
      return (
        <Link
          key={d.id}
          to={`/doc/${d.id}`}
          className={`tl__tile${on ? ' tl__tile--on' : ''}`}
          style={{ '--c': c } as CSSProperties}
          aria-label={`${d.kind}: ${d.title}, ${d.module}, ${fmtDate(d.date)}`}
          tabIndex={interactive ? 0 : -1}
          aria-describedby={on ? tipId : undefined}
          onPointerEnter={(e) => {
            cancelClose();
            showCard(d, e.currentTarget);
          }}
          onPointerLeave={closeSoon}
          onFocus={(e) => {
            cancelClose();
            showCard(d, e.currentTarget);
          }}
          onBlur={() => setHover(null)}
          onClick={(e) => {
            e.preventDefault();
            onOpen(d);
          }}
        >
          {d.kind}
        </Link>
      );
    });
    const more = stack.overflow ? (
      <button
        key="more"
        type="button"
        className="tl__tile tl__tile--more"
        onClick={() => onSelectWeek(col.week)}
        tabIndex={interactive ? 0 : -1}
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
      {/* Each week's markers follow its column in the DOM so Tab goes W1, its files, W2, ... */}
      <div className="tl__grid" aria-hidden={empty || undefined}>
        {cols.map((c) => (
          <Fragment key={c.week}>
            <button
              type="button"
              className={`tl__col${c.week === thisWeek ? ' tl__col--now' : ''}${c.week === selectedWeek ? ' tl__col--selected' : ''}`}
              onClick={() => onSelectWeek(c.week)}
              tabIndex={interactive && !empty ? 0 : -1}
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
        ))}
      </div>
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
          <h2 className="tl__empty-title">Your timeline is still empty</h2>
          <p className="tl__empty-text">Drop a few files and each one lands on the week it belongs to</p>
          <ButtonLink to="/drop" variant="primary" tabIndex={interactive ? 0 : -1}>
            Drop documents
          </ButtonLink>
        </div>
      )}
    </div>
  );
}

