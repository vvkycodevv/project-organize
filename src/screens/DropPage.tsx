import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { ButtonLink } from '../components/Button';
import { DropZone } from '../components/DropZone';
import { fmtDate, plural } from '../lib/dates';
import { setPageDropHandler } from '../app/dropFlow';
import { listSummary, sortFiles, useSorting, type SortJob } from '../state/sorting';
import { docById, findModule, moduleColor, suggestedDocs, unsortedDocs, useAppState } from '../state/store';
import { useCornerOwl } from '../state/ui';
import type { AppState } from '../state/types';
import './DropPage.css';

const drop = (files: File[]) => void sortFiles(files);

/**
 * The rows to list. The sorting store keeps only the files still being read when a new batch starts, so a
 * batch dropped before the previous one finished would push that batch's finished rows off the list.
 * While the page is open such a batch joins the list instead: both batches stay listed, finished rows included.
 * A batch dropped once nothing is being read starts a fresh list, as in the store.
 */
function useListedJobs(): SortJob[] {
  const { jobs } = useSorting();
  const [listed, setListed] = useState({ from: jobs, list: jobs });
  if (listed.from === jobs) return listed.list;
  const list = mergeJobs(listed.list, jobs);
  setListed({ from: jobs, list });
  return list;
}

function mergeJobs(prev: SortJob[], jobs: SortJob[]): SortJob[] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const known = new Set(prev.map((j) => j.id));
  const added = jobs.filter((j) => !known.has(j.id));
  if (added.length && !prev.some((j) => j.status === 'reading')) return jobs;
  // Rows the store has let go of are finished and no longer change: keep them as they are.
  return [...prev.map((j) => byId.get(j.id) ?? j), ...added];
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
  // Files the Unsorted folder setting already filed are done; only the ones waiting for a module need help.
  const stillUnsorted = visible.some((j) => {
    const doc = j.status === 'review' && !filedInUnsorted(j) ? docById(state, j.docId) : undefined;
    return !!doc && !doc.module;
  });
  // Figma 44:1138 counts the files that need help ("Review 1 file" next to one "Needs review" row);
  // with none left the button still leads to confirming the suggestions.
  const reviewCount = unsortedDocs(state).length || suggestedDocs(state).length;

  useCornerOwl(
    reading ? 'eating' : stillUnsorted ? 'confused' : 'idle',
    reading ? "Sorting…\nI'll shout if I get stuck" : stillUnsorted ? 'Not sure where this one goes.\nHelp me out?' : 'Drop files on me',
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
              {reading ? `Sorting ${plural(visible.length, 'document')}` : listSummary(visible)}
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

/** The sorter's message for a file that Settings > "Files I can't place": Unsorted folder has filed. */
const FILED_IN_UNSORTED = 'Filed in Unsorted';
const filedInUnsorted = (job: SortJob) => job.status === 'review' && job.message === FILED_IN_UNSORTED;

/**
 * Where a listed file is now. A file that waited for a module and was filed since (in Sort Review or the
 * document itself) says where it went instead of still asking for review.
 */
function filedModule(job: SortJob, state: AppState): string | null {
  const doc = docById(state, job.docId);
  if (job.status === 'sorted') return doc?.module ?? job.module ?? null;
  return job.status === 'review' ? (doc?.module ?? null) : null;
}

function statusText(job: SortJob, state: AppState): string {
  if (job.status === 'reading') return 'Reading the file…';
  const doc = docById(state, job.docId);
  if (job.status === 'sorted') return `Sorted to ${doc?.module ?? job.module} > ${fmtDate(doc?.date ?? job.date ?? '')}`;
  if (job.status === 'review' && doc?.module) return `Filed to ${doc.module} > ${fmtDate(doc.date)}`;
  // With the Unsorted folder setting the sorter says "Filed in Unsorted".
  if (filedInUnsorted(job)) return FILED_IN_UNSORTED;
  if (job.status === 'review') {
    // Say what Sort Review will offer: "no module found" only when the owl has no guess at all.
    const top = doc?.guesses.find((g) => {
      const m = findModule(state, g.code);
      return !!m && !m.archived;
    });
    return top ? `Needs review: could be ${top.code}` : 'Needs review: no module found';
  }
  return job.message ?? (job.status === 'error' ? "Couldn't read this file" : 'Needs review');
}

/** Sort Row (44:1109): thumbnail, file name, progress bar, status. Filed rows open the document. */
function SortRow({ job, state }: { job: SortJob; state: AppState }) {
  const module = filedModule(job, state);
  const color = module ? moduleColor(state, module) : undefined;
  const kind = job.kind ?? job.fileName.split('.').pop()?.slice(0, 4).toUpperCase() ?? 'FILE';
  const pct = Math.round(Math.max(0, Math.min(1, job.progress)) * 100);
  // A filed row reads as done (muted like "Sorted to ..."); a row that waits for a module stands out.
  const statusMod = job.status === 'review' && (module || filedInUnsorted(job)) ? 'filed' : job.status;
  // The kind label is text in the module colour: darkened to ink on paper in the light theme.
  const thumbStyle = color
    ? { color: `color-mix(in oklab, ${color} var(--module-text-mix, 100%), black)`, background: `color-mix(in srgb, ${color} 10%, transparent)` }
    : undefined;

  const body = (
    <>
      <span className={`drop-page__thumb${color ? '' : ' drop-page__thumb--neutral'}`} style={thumbStyle} aria-hidden="true">
        {kind}
      </span>
      <span className="drop-page__name" title={job.fileName}>
        {job.fileName}
      </span>
      <span
        className="drop-page__progress"
        role="progressbar"
        aria-label={`${job.fileName} progress`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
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
