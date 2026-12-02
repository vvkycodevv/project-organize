import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { ButtonLink } from '../components/Button';
import { DropZone } from '../components/DropZone';
import { fmtDate, plural } from '../lib/dates';
import { revealFiled, setPageDropHandler } from '../app/dropFlow';
import { isCurrent, jobNow, listSummary, sortFiles, useSorting, type SortJob } from '../state/sorting';
import { docById, findModule, moduleColor, suggestedDocs, unsortedDocs, useAppState } from '../state/store';
import { owlNotSure, useCornerOwl } from '../state/ui';
import type { AppState } from '../state/types';
import './DropPage.css';

const drop = (files: File[]) => void sortFiles(files).then((r) => revealFiled(r.sorted.map((d) => d.module)));

/**
 * The rows to list. The sorting store keeps only the files still being read when a new batch starts, so a
 * batch dropped before the previous one finished would push that batch's finished rows off the list.
 * While the page is open such a batch joins the list instead: both batches stay listed, finished rows included.
 * A batch dropped once nothing is being read starts a fresh list, as in the store, and so does a sign-in or
 * sign-out (resetSorting). Rows of a library replaced since, here or in another tab, are not listed.
 */
function useListedJobs(): SortJob[] {
  const { jobs, generation } = useSorting();
  const [listed, setListed] = useState({ from: jobs, generation, list: jobs });
  let list = listed.list;
  if (listed.from !== jobs || listed.generation !== generation) {
    list = listed.generation === generation ? mergeJobs(listed.list, jobs) : jobs;
    setListed({ from: jobs, generation, list });
  }
  return list.filter((j) => isCurrent(j.token));
}

function mergeJobs(prev: SortJob[], jobs: SortJob[]): SortJob[] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const known = new Set(prev.map((j) => j.id));
  const added = jobs.filter((j) => !known.has(j.id));
  if (added.length && !prev.some((j) => byId.get(j.id)?.status === 'reading')) return jobs;
  // Rows the store has let go of are finished and no longer change: keep them as they are. A row it let go
  // of while still being read was stopped (its library was replaced): that one goes.
  return [...prev.filter((j) => byId.has(j.id) || j.status !== 'reading').map((j) => byId.get(j.id) ?? j), ...added];
}

/** 2.6 Drop / Sorting (144:2720) and 2.6e Drop / Idle (144:2737). */
export function DropPage() {
  const state = useAppState();
  const visible = useListedJobs();

  // Window-level drops land here instead of the eating overlay while this page is open.
  useEffect(() => {
    setPageDropHandler(drop);
    return () => setPageDropHandler(null);
  }, []);

  const reading = visible.some((j) => j.status === 'reading');
  // Files the Unsorted folder setting filed are done; only the ones still waiting for a module need help.
  const stillUnsorted = visible.filter((j) => jobNow(j, state) === 'waiting').length;
  // Figma 44:1138 counts the files that need help ("Review 1 file" next to one "Needs review" row);
  // with none left the button still leads to confirming the suggestions.
  const reviewCount = unsortedDocs(state).length || suggestedDocs(state).length;

  useCornerOwl(
    reading ? 'eating' : stillUnsorted ? 'confused' : 'idle',
    reading ? "Sorting…\nI'll shout if I get stuck." : stillUnsorted ? owlNotSure(stillUnsorted) : 'Drop files on me',
  );

  const idle = visible.length === 0;

  return (
    <div className={`page drop-page${idle ? ' drop-page--idle' : ''}`}>
      <header className="page-header">
        <div className="page-header__titles">
          <h1 className="page-header__title">Drop documents</h1>
          <p className="page-header__sub">
            {idle ? 'Drop course files and they sort themselves by module and date' : 'Course files are sorted by Module > Date > Title as soon as you drop them'}
          </p>
        </div>
      </header>

      <DropZone grow className="drop-page__zone" heading={idle ? 'Drop files here' : 'Drop more files here'} onFiles={drop} />

      {idle ? (
        <p className="drop-page__tip">
          {state.settings.cornerOwl
            ? 'You can also drop files anywhere in the app, or right on the owl'
            : 'You can also drop files anywhere in the app'}
        </p>
      ) : (
        <>
          <section className="drop-page__list" aria-labelledby="drop-page-list-title">
            <h2 id="drop-page-list-title" className="drop-page__list-title">
              {reading ? `Sorting ${plural(visible.length, 'document')}` : listSummary(visible, state)}
            </h2>
            <ul className="drop-page__rows" aria-live="polite">
              {visible.map((job) => (
                <li key={job.id}>
                  <SortRow job={job} state={state} />
                </li>
              ))}
            </ul>
          </section>
          <div className="drop-page__actions">
            {reviewCount > 0 && (
              <ButtonLink variant="primary" to="/review">
                Review {plural(reviewCount, 'file')}
              </ButtonLink>
            )}
            <ButtonLink variant="secondary" to="/dashboard">
              Go to dashboard
            </ButtonLink>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Where a listed file is now, read from the library. A file that waited for a module and was filed since
 * (in Sort Review or the document itself) says where it went; a deleted one says so.
 */
function filedModule(job: SortJob, state: AppState): string | null {
  const now = jobNow(job, state);
  return now === 'filed' || now === 'restored' ? (docById(state, job.docId)?.module ?? null) : null;
}

function statusText(job: SortJob, state: AppState): string {
  const now = jobNow(job, state);
  const doc = docById(state, job.docId);
  // Without a module a file is in the Unsorted folder or waits in Sort Review, as Settings say now.
  const toFolder = state.settings.unplaceable === 'folder';
  switch (now) {
    case 'reading':
      return 'Reading the file…';
    case 'error':
      return job.message ?? "Couldn't read this file";
    case 'deleted':
      return 'Deleted';
    case 'duplicate':
      if (doc?.module) return `Already in ${doc.module} > ${fmtDate(doc.date)}`;
      return toFolder ? 'Already in Unsorted' : 'Already waiting in Sort Review';
    case 'restored':
      if (doc?.module) return `Brought back to ${doc.module} > ${fmtDate(doc.date)}`;
      return toFolder ? 'Brought back to Unsorted' : 'Brought back to Sort Review';
    case 'filed':
      return `${job.status === 'sorted' ? 'Sorted to' : 'Filed to'} ${doc!.module} > ${fmtDate(doc!.date)}`;
    case 'unsorted':
      return 'Filed in Unsorted';
    case 'waiting': {
      // Say what Sort Review will offer: "no module found" only when the owl has no guess at all.
      const top = doc?.guesses.find((g) => {
        const m = findModule(state, g.code);
        return !!m && !m.archived;
      });
      return top ? `Needs review: could be ${top.code}` : 'Needs review: no module found';
    }
  }
}

/** Sort Row (44:1109): thumbnail, file name, progress bar, status. Filed rows open the document. */
function SortRow({ job, state }: { job: SortJob; state: AppState }) {
  const module = filedModule(job, state);
  const color = module ? moduleColor(state, module) : undefined;
  const kind = job.kind ?? job.fileName.split('.').pop()?.slice(0, 4).toUpperCase() ?? 'FILE';
  const pct = Math.round(Math.max(0, Math.min(1, job.progress)) * 100);
  // A row that waits for a module stands out; done rows ("Sorted to …", "Deleted") are muted.
  const now = jobNow(job, state);
  const statusMod = now === 'waiting' ? 'review' : now;
  // The kind label is text in the module colour: darkened to ink on paper in the light theme.
  const thumbStyle = color
    ? {
        color: `color-mix(in oklab, color-mix(in oklab, ${color} var(--module-text-mix, 100%), black), var(--color-text) var(--thumb-lift, 0%))`,
        background: `color-mix(in srgb, ${color} 10%, transparent)`,
      }
    : undefined;

  const body = (
    <>
      <span className={`drop-page__thumb${color ? '' : ' drop-page__thumb--neutral'}`} style={thumbStyle} aria-hidden="true">
        {kind}
      </span>
      <span className="drop-page__name" title={job.fileName}>
        {job.fileName}
      </span>
      {/* A progress bar only while the file is read. Afterwards the status says what happened, and a finished
          bar's 100 would end up in the name of the row's link. */}
      <span
        className="drop-page__progress"
        {...(now === 'reading'
          ? { role: 'progressbar', 'aria-label': `${job.fileName} progress`, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }
          : { 'aria-hidden': true })}
      >
        <span className="drop-page__fill" style={{ '--p': `${pct}%`, background: color } as CSSProperties} />
      </span>
      <span className={`drop-page__status drop-page__status--${statusMod}`}>{statusText(job, state)}</span>
    </>
  );

  if (module && docById(state, job.docId)) {
    return (
      <Link to={`/doc/${job.docId}`} className="drop-page__row drop-page__row--link">
        {body}
      </Link>
    );
  }
  return <div className="drop-page__row">{body}</div>;
}
