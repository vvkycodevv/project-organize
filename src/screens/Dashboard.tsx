import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { Button, ButtonLink } from '../components/Button';
import { DocumentCard } from '../components/DocumentCard';
import { DropZone } from '../components/DropZone';
import { ModuleChip } from '../components/ModuleChip';
import { NewModuleDialog } from '../components/NewModuleDialog';
import { addDays, dayOfWeek, fmtDate, mondayOf, parseISO, plural, semesterStatus, semesterWeek, WEEKDAYS_SHORT } from '../lib/dates';
import { activeModules, byAddedDesc, filedDocs, unsortedDocs, useAppState, useToday } from '../state/store';
import type { Doc } from '../state/types';
import { showToast } from '../state/ui';
import { eatFiles } from '../app/dropFlow';
import './Dashboard.css';
import { Icon } from '../components/Icon';

/** A file still waiting for a module links to Sort Review and says so instead of naming a module. */
function unsortedMeta(doc: Doc, toFolder: boolean) {
  return `${toFolder ? 'In Unsorted' : 'Needs a module'} · ${fmtDate(doc.date)}`;
}

/** 2.5 Dashboard, 2.4 Dashboard / Empty and 2.5c (after a drop: new files highlighted). */
export function Dashboard({ active, onPickFiles }: { active: boolean; onPickFiles: () => void }) {
  const state = useAppState();
  const today = useToday();
  const modules = activeModules(state);
  const allFiled = filedDocs(state);
  // Archived modules are hidden from the dashboard (as the module page says), so their documents are too.
  const activeCodes = new Set(modules.map((m) => m.code));
  const docs = allFiled.filter((d) => activeCodes.has(d.module!));
  const unsorted = unsortedDocs(state);
  const toFolder = state.settings.unplaceable === 'folder';
  const { semesterStart, semesterWeeks, semesterName } = state.settings;
  const period = [semesterName || 'This semester', semesterStatus(today, semesterStart, semesterWeeks)].filter(Boolean).join(' · ');
  const allArchived = state.modules.length > 0 && modules.length === 0;

  // First run: nothing in the library at all. Documents in archived modules still count, so archiving
  // every module never turns the dashboard back into the "drop your first files" screen.
  const isEmpty = allFiled.length === 0 && unsorted.length === 0;

  // "Browse files" goes away with the empty state once the chosen files are filed. Focus then moves to
  // the "Drop documents" button that takes its place instead of falling back to the top of the page.
  const dropRef = useRef<HTMLButtonElement>(null);
  const pickedFromEmpty = useRef(false);
  // "Add module": another subject after setup, without going through Settings.
  const [adding, setAdding] = useState(false);
  // The Dashboard shares its page with the Timeline and stays mounted (inert) when the student moves there (the tab,
  // Back, Alt+2): leaving it closes the dialog, as leaving Sort Review closes its own, and the shell then moves focus
  // to the Timeline. Coming back does not open it again.
  if (adding && !active) setAdding(false);
  const addDialog = (
    <NewModuleDialog
      open={adding && active}
      onClose={() => setAdding(false)}
      description="Files you drop from now on can be sorted into it"
      onAdded={(m) => showToast({ text: `${m.name} added as ${m.code}` }, 4000)}
    />
  );
  const addButton = (className: string) => (
    <button type="button" className={className} onClick={() => setAdding(true)}>
      <Icon name="plus" />
      Add module
    </button>
  );
  useLayoutEffect(() => {
    if (isEmpty || !pickedFromEmpty.current) return;
    pickedFromEmpty.current = false;
    const el = document.activeElement;
    if (!el || el === document.body) dropRef.current?.focus({ preventScroll: true });
  }, [isEmpty]);

  if (isEmpty) {
    return (
      <div className="page dash dash--empty">
        <header className="page-header">
          <div className="page-header__titles">
            <h1 className="page-header__title">Dashboard</h1>
            <p className="page-header__sub">{period} · No documents yet</p>
          </div>
        </header>
        <DropZone
          grow
          heading="Drop your first files here"
          onFiles={(f) => {
            pickedFromEmpty.current = !!document.activeElement?.closest('.dash--empty');
            void eatFiles(f);
          }}
        />
        <section className="dash__your-modules" aria-labelledby="dash-your-modules">
          <h2 id="dash-your-modules" className="section-title">
            Your modules
          </h2>
          {allArchived ? (
            <ArchivedNote />
          ) : (
            <div className="dash__chips">
              {modules.map((m) => (
                <Link key={m.code} to={`/modules/${m.code}`} className="dash__chip-link" tabIndex={active ? 0 : -1}>
                  <ModuleChip code={m.code} label="0 docs" color={m.color} />
                </Link>
              ))}
              {addButton('dash__chip-add')}
            </div>
          )}
          {allArchived && <div className="dash__chips">{addButton('dash__chip-add')}</div>}
        </section>
        {addDialog}
      </div>
    );
  }

  // Files waiting for a module are part of what was just added, so they are listed too (linking to Sort Review).
  const recent = [...docs, ...unsorted].sort(byAddedDesc).slice(0, 5);

  return (
    <div className="page dash">
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Dashboard</h1>
          <p className="page-header__sub">{period}</p>
        </div>
        <Button variant="primary" onClick={onPickFiles} ref={dropRef}>
          <Icon name="plus" />
          Drop documents
        </Button>
      </header>

      {unsorted.length > 0 && (
        <div className="dash__notice" role="status">
          <p className="dash__notice-text">
            {toFolder
              ? `${plural(unsorted.length, 'file')} in Unsorted`
              : `${plural(unsorted.length, 'file')} ${unsorted.length === 1 ? 'needs' : 'need'} a module`}
          </p>
          <ButtonLink to="/review">Review</ButtonLink>
        </div>
      )}

      <section className="dash__modules" aria-labelledby="dash-modules">
        <h2 id="dash-modules" className="section-title">
          Modules
        </h2>
        {allArchived && <ArchivedNote />}
        <div className="dash__module-cards">
          {modules.map((m) => {
            const mine = docs.filter((d) => d.module === m.code);
            // "Last added" is when a file was added (dropped), not its lecture date.
            const last = mine.reduce<string | null>((a, d) => (!a || d.droppedAt > a ? d.droppedAt : a), null);
            return (
              <Link key={m.code} to={`/modules/${m.code}`} className="dash__module-card">
                <span className="dash__module-code">
                  <span className="dash__module-dot" style={{ '--c': m.color } as CSSProperties} />
                  {m.code}
                </span>
                <span className="dash__module-name">{m.name}</span>
                <span className="dash__module-count">{plural(mine.length, 'document')}</span>
                <span className="dash__module-last">{last ? `Last added ${fmtDate(last)}` : 'Nothing yet'}</span>
              </Link>
            );
          })}
          {addButton('dash__module-add')}
        </div>
        {addDialog}
      </section>

      <div className="dash__bottom">
        <section className="dash__recent" aria-labelledby="dash-recent">
          <div className="dash__heading-row">
            <h2 id="dash-recent" className="section-title">
              Recently added
            </h2>
            <Link to="/timeline" className="text-link">
              Open timeline
            </Link>
          </div>
          {recent.map((d) =>
            d.module ? (
              <DocumentCard key={d.id} doc={d} to={`/doc/${d.id}`} />
            ) : (
              <DocumentCard key={d.id} doc={d} to="/review" meta={unsortedMeta(d, toFolder)} />
            ),
          )}
          {!recent.length && <p className="dash__recent-none">Documents in archived modules are not listed here</p>}
        </section>
        <ThisWeek key={today} today={today} />
      </div>
    </div>
  );
}

/** Takes the place of the module cards when every module is archived. */
function ArchivedNote() {
  return (
    <div className="dash__archived">
      <p className="dash__archived-text">All your modules are archived</p>
      <Link className="text-link" to="/settings">
        Open Settings
      </Link>
    </div>
  );
}

function ThisWeek({ today }: { today: string }) {
  const state = useAppState();
  const { semesterStart, semesterWeeks } = state.settings;
  const toFolder = state.settings.unplaceable === 'folder';
  // Every file dropped that day, filed or still waiting for a module (those link to Sort Review).
  // Files in archived modules are left out, as on the rest of the dashboard and on the timeline.
  const archived = new Set(state.modules.filter((m) => m.archived).map((m) => m.code));
  const docs = state.docs.filter((d) => !d.module || !archived.has(d.module));
  const week = semesterStart ? semesterWeek(today, semesterStart) : 0;
  const inSemester = week >= 1 && week <= semesterWeeks;
  // Always the Mon to Sun week containing today, so the tiles match their weekday labels.
  const start = mondayOf(today);
  const end = addDays(start, 6);
  const [selected, setSelected] = useState(today);
  // "N more" expands the day's list in place; picking another day folds it again.
  const [expanded, setExpanded] = useState(false);
  const dayRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const colors = new Map(state.modules.map((m) => [m.code, m.color]));

  const days = Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(start, i);
    // Dots mark what was dropped that day, the same files the day list below shows.
    const dropped = docs.filter((d) => d.droppedAt === iso);
    const mods = [...new Set(dropped.filter((d) => d.module).map((d) => d.module!))];
    const waiting = dropped.filter((d) => !d.module).length;
    return { iso, mods, waiting };
  });

  const dayDocs = docs.filter((d) => d.droppedAt === selected).sort(byAddedDesc);
  const shown = expanded ? dayDocs : dayDocs.slice(0, 2);
  const more = dayDocs.length - shown.length;
  const isToday = selected === today;
  const label = isToday ? `Today · ${fmtDate(today)}` : `${WEEKDAYS_SHORT[dayOfWeek(selected)]} · ${fmtDate(selected)}`;

  const pickDay = (iso: string) => {
    setSelected(iso);
    setExpanded(false);
  };
  const choose = (i: number) => {
    pickDay(days[i].iso);
    dayRefs.current[i]?.focus();
  };
  const showMore = () => {
    const first = shown.length;
    flushSync(() => setExpanded(true));
    // The button goes away with the click: keep focus on the first file it revealed.
    (listRef.current?.children[first] as HTMLElement | undefined)?.focus();
  };
  // A radio group: one Tab stop, arrow keys move the choice (APG radio group pattern).
  const onDaysKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = days.findIndex((d) => d.iso === selected);
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? (i + 1) % 7
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? (i + 6) % 7
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? 6
              : null;
    if (next === null) return;
    e.preventDefault();
    choose(next);
  };

  return (
    <section className="dash__week card" aria-labelledby="dash-week">
      <div className="dash__week-header">
        <div className="dash__week-titles">
          <h2 id="dash-week" className="section-title">
            This week
          </h2>
          <p className="dash__week-range">
            {inSemester ? `Week ${week} · ` : ''}
            {fmtDate(start)} to {fmtDate(end)}
          </p>
        </div>
        <Link to="/timeline" className="text-link text-link--primary">
          Open timeline
        </Link>
      </div>

      <div className="dash__days" role="radiogroup" aria-label="Days of this week" onKeyDown={onDaysKey}>
        {days.map(({ iso, mods, waiting }, i) => {
          const isT = iso === today;
          const isSel = iso === selected;
          const what = [mods.length ? `files in ${mods.join(', ')}` : '', waiting ? `${plural(waiting, 'file')} without a module` : '']
            .filter(Boolean)
            .join(', ');
          return (
            <button
              key={iso}
              ref={(el) => {
                dayRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={isSel}
              aria-current={isT ? 'date' : undefined}
              tabIndex={isSel ? 0 : -1}
              className={`dash__day${isT ? ' dash__day--today' : ''}${isSel && !isT ? ' dash__day--selected' : ''}`}
              aria-label={`${WEEKDAYS_SHORT[i]} ${fmtDate(iso)}${what ? `, ${what}` : ''}`}
              onClick={() => pickDay(iso)}
            >
              <span className="dash__day-name">{WEEKDAYS_SHORT[i]}</span>
              <span className="dash__day-date">{String(parseISO(iso).getDate()).padStart(2, '0')}</span>
              <span className="dash__day-dots" aria-hidden="true">
                {mods.slice(0, waiting ? 2 : 3).map((code) => (
                  <span key={code} className="dash__day-dot" style={{ '--c': colors.get(code) } as CSSProperties} />
                ))}
                {waiting > 0 && <span className="dash__day-dot dash__day-dot--waiting" />}
              </span>
            </button>
          );
        })}
      </div>

      <p className="dash__today-label">{label}</p>
      <div className="dash__today-list" ref={listRef}>
        {shown.length ? (
          <>
            {shown.map((d) =>
              d.module ? (
                <DocumentCard key={d.id} doc={{ ...d, isNew: false }} to={`/doc/${d.id}`} />
              ) : (
                <DocumentCard key={d.id} doc={{ ...d, isNew: false }} to="/review" meta={unsortedMeta(d, toFolder)} />
              ),
            )}
            {more > 0 && (
              <button type="button" className="dash__more" onClick={showMore}>
                {more} more {isToday ? 'today' : 'that day'}
              </button>
            )}
          </>
        ) : (
          <div className="dash__today-empty">
            <p className="dash__today-empty-title">{isToday ? 'Nothing dropped today yet' : 'Nothing dropped that day'}</p>
            <p className="dash__today-empty-text">
              {isToday
                ? state.settings.cornerOwl
                  ? "Drop today's files on the owl and they'll show up here"
                  : "Drop today's files anywhere and they'll show up here"
                : selected > today
                  ? 'Files you drop on this day show up here'
                  : 'Files you dropped on this day show up here'}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
