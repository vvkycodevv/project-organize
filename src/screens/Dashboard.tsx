import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink } from '../components/Button';
import { DocumentCard } from '../components/DocumentCard';
import { DropZone } from '../components/DropZone';
import { ModuleChip } from '../components/ModuleChip';
import { ACCEPT_ATTR } from '../config';
import { addDays, dayOfWeek, fmtDate, mondayOf, parseISO, plural, semesterWeek, WEEKDAYS_SHORT } from '../lib/dates';
import { activeModules, byAddedDesc, filedDocs, unsortedDocs, useAppState, useToday } from '../state/store';
import { eatFiles } from '../app/dropFlow';
import './Dashboard.css';
import { Icon } from '../components/Icon';

/** 2.5 Dashboard, 2.4 Dashboard / Empty and 2.5c (after a drop: new files highlighted). */
export function Dashboard({ active }: { active: boolean }) {
  const state = useAppState();
  const today = useToday();
  const picker = useRef<HTMLInputElement>(null);
  const modules = activeModules(state);
  const docs = filedDocs(state);
  const unsorted = unsortedDocs(state);
  const { semesterStart, semesterWeeks, semesterName } = state.settings;
  const week = semesterStart ? semesterWeek(today, semesterStart) : 0;
  const inSemester = week >= 1 && week <= semesterWeeks;
  const period = [semesterName || 'This semester', inSemester ? `Week ${week} of ${semesterWeeks}` : null].filter(Boolean).join(' · ');

  const isEmpty = docs.length === 0 && unsorted.length === 0;

  const pick = () => picker.current?.click();
  const fileInput = (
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
        if (files.length) void eatFiles(files);
      }}
    />
  );

  if (isEmpty) {
    return (
      <div className="page dash dash--empty">
        <header className="page-header">
          <div className="page-header__titles">
            <h1 className="page-header__title">Dashboard</h1>
            <p className="page-header__sub">{period} · No documents yet</p>
          </div>
        </header>
        <DropZone grow heading="Drop your first files here" onFiles={(f) => void eatFiles(f)} />
        <section className="dash__your-modules" aria-labelledby="dash-your-modules">
          <h2 id="dash-your-modules" className="section-title">
            Your modules
          </h2>
          <div className="dash__chips">
            {modules.map((m) => (
              <Link key={m.code} to={`/modules/${m.code}`} className="dash__chip-link" tabIndex={active ? 0 : -1}>
                <ModuleChip code={m.code} label="0 docs" color={m.color} />
              </Link>
            ))}
            {!modules.length && (
              <Link className="text-link" to="/settings">
                Add your modules in Settings
              </Link>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page dash">
      {fileInput}
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Dashboard</h1>
          <p className="page-header__sub">{period}</p>
        </div>
        <Button variant="primary" onClick={pick}>
          <Icon name="plus" />
          Drop documents
        </Button>
      </header>

      {unsorted.length > 0 && (
        <div className="dash__notice" role="status">
          <p className="dash__notice-text">
            {state.settings.unplaceable === 'folder'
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
        <div className="dash__module-cards">
          {modules.map((m) => {
            const mine = docs.filter((d) => d.module === m.code);
            // "Last added" is when a file was added (dropped), not its lecture date.
            const last = mine.reduce<string | null>((a, d) => (!a || d.droppedAt > a ? d.droppedAt : a), null);
            return (
              <Link key={m.code} to={`/modules/${m.code}`} className="dash__module-card">
                <span className="dash__module-code">
                  <span className="dash__module-dot" style={{ background: m.color }} />
                  {m.code}
                </span>
                <span className="dash__module-name">{m.name}</span>
                <span className="dash__module-count">{plural(mine.length, 'document')}</span>
                <span className="dash__module-last">{last ? `Last added ${fmtDate(last)}` : 'Nothing yet'}</span>
              </Link>
            );
          })}
        </div>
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
          {[...docs]
            .sort(byAddedDesc)
            .slice(0, 5)
            .map((d) => (
              <DocumentCard key={d.id} doc={d} to={`/doc/${d.id}`} />
            ))}
        </section>
        <ThisWeek key={today} today={today} />
      </div>
    </div>
  );
}

function ThisWeek({ today }: { today: string }) {
  const state = useAppState();
  const { semesterStart, semesterWeeks } = state.settings;
  const docs = filedDocs(state);
  const week = semesterStart ? semesterWeek(today, semesterStart) : 0;
  const inSemester = week >= 1 && week <= semesterWeeks;
  // Always the Mon to Sun week containing today, so the tiles match their weekday labels.
  const start = mondayOf(today);
  const end = addDays(start, 6);
  const [selected, setSelected] = useState(today);
  const colors = new Map(state.modules.map((m) => [m.code, m.color]));

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const iso = addDays(start, i);
        // Dots mark what was dropped that day, the same files the day list below shows.
        const mods = [...new Set(docs.filter((d) => d.droppedAt === iso).map((d) => d.module!))];
        return { iso, mods };
      }),
    [start, docs],
  );

  const dayDocs = docs.filter((d) => d.droppedAt === selected).sort(byAddedDesc);
  const shown = dayDocs.slice(0, 2);
  const more = dayDocs.length - shown.length;
  const isToday = selected === today;
  const label = isToday ? `Today · ${fmtDate(today)}` : `${WEEKDAYS_SHORT[dayOfWeek(selected)]} · ${fmtDate(selected)}`;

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

      <div className="dash__days" role="group" aria-label="Days of this week">
        {days.map(({ iso, mods }, i) => {
          const isT = iso === today;
          const isSel = iso === selected;
          return (
            <button
              key={iso}
              type="button"
              className={`dash__day${isT ? ' dash__day--today' : ''}${isSel && !isT ? ' dash__day--selected' : ''}`}
              aria-pressed={isSel}
              aria-label={`${WEEKDAYS_SHORT[i]} ${fmtDate(iso)}${mods.length ? `, files in ${mods.join(', ')}` : ''}`}
              onClick={() => setSelected(iso)}
            >
              <span className="dash__day-name">{WEEKDAYS_SHORT[i]}</span>
              <span className="dash__day-date">{String(parseISO(iso).getDate()).padStart(2, '0')}</span>
              <span className="dash__day-dots" aria-hidden="true">
                {mods.slice(0, 3).map((code) => (
                  <span key={code} className="dash__day-dot" style={{ background: colors.get(code) }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <p className="dash__today-label">{label}</p>
      <div className="dash__today-list">
        {shown.length ? (
          <>
            {shown.map((d) => (
              <DocumentCard key={d.id} doc={{ ...d, isNew: false }} to={`/doc/${d.id}`} />
            ))}
            {more > 0 && (
              <Link to="/timeline" className="dash__more">
                {more} more {isToday ? 'today' : 'that day'}
              </Link>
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
