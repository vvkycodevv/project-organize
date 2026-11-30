/**
 * Sorting jobs for the files dropped in this session. Shared by the drop
 * overlay (2.5a-c), the Drop documents screen (2.6) and the toast.
 * Not persisted: once filed, documents live in the main store.
 */
import { useSyncExternalStore } from 'react';
import type { Doc, FileKind } from './types';
import { actions, getState, today, uid } from './store';
import { extract, extractRemainingPdfText, kindFromName, UnsupportedFileError, type Extracted } from '../lib/extract';
import { decide, type SortContext } from '../lib/sorter';
import { deleteDocData, putFile, putTexts, requestPersistentStorage } from '../lib/fileStore';
import { writeToLibrary } from '../lib/library';
import { addDays, fmtDate, plural, semesterWeek } from '../lib/dates';
import { ACCEPTED_LABEL } from '../config';

/** The file was read but the browser refused to store it (full disk, storage blocked). */
class StorageError extends Error {}

/** The library was replaced (sign-out, a new sign-in) while the file was being sorted. */
class CancelledError extends Error {}

/** 'duplicate': the same file is already in the library, so it was not added again. */
export type JobStatus = 'reading' | 'sorted' | 'review' | 'duplicate' | 'error';

export interface SortJob {
  id: string;
  batch: number;
  fileName: string;
  kind: FileKind | null;
  progress: number; // 0..1, drives the bar
  status: JobStatus;
  docId?: string;
  module?: string | null;
  date?: string;
  message?: string;
}

interface SortingState {
  jobs: SortJob[];
  batch: number;
}

let s: SortingState = { jobs: [], batch: 0 };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (fn: (st: SortingState) => SortingState) => {
  s = fn(s);
  emit();
};
const patchJob = (id: string, patch: Partial<SortJob>) =>
  set((st) => ({ ...st, jobs: st.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }));

export function useSorting(): SortingState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => s,
    () => s,
  );
}

/** Bumped by resetSorting(): sign-out and sign-in stop the work started before them. */
let generation = 0;

/** Which library some work belongs to. Taken when the work starts, checked after every wait. */
export interface LibraryToken {
  generation: number;
  libraryId: string;
  signedIn: boolean;
}

export function libraryToken(): LibraryToken {
  const st = getState();
  return { generation, libraryId: st.libraryId, signedIn: !!st.account };
}

/** False once the library the work started in was replaced, or its student signed out (here or in another tab). */
export function isCurrent(t: LibraryToken): boolean {
  const st = getState();
  return t.generation === generation && t.libraryId === st.libraryId && (!t.signedIn || !!st.account);
}

/** Forget the Drop page list and stop sorting files for the previous library (new library or sign-out). */
export function resetSorting() {
  generation++;
  set((st) => ({ ...st, jobs: [] }));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Animate a progress bar towards a target while real work runs, so fast files still read as "reading". */
function creep(id: string, from: number, to: number, ms: number) {
  const start = performance.now();
  let stop = false;
  const tick = () => {
    if (stop) return;
    const t = Math.min(1, (performance.now() - start) / ms);
    patchJob(id, { progress: from + (to - from) * (1 - (1 - t) ** 2) });
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => {
    stop = true;
  };
}

export interface BatchResult {
  batch: number;
  docs: Doc[];
  sorted: Doc[];
  review: Doc[];
  errors: SortJob[];
  /** Files already in the library (each job's docId is the document it matches). */
  duplicates: SortJob[];
  /** The library was replaced while sorting: nothing was added, and nothing should be reported. */
  cancelled?: boolean;
}

/** SHA-256 of the bytes, or null where the browser has no crypto.subtle (plain http). */
async function fingerprint(file: File): Promise<string | null> {
  try {
    if (!crypto?.subtle) return null;
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/** The same file: same bytes, or same name and size where a fingerprint is missing. */
function sameFile(d: Pick<Doc, 'fileName' | 'size' | 'hash'>, file: File, hash: string | null): boolean {
  if (hash && d.hash) return d.hash === hash;
  return d.fileName === file.name && d.size === file.size;
}

/** Files being sorted right now, so the same file twice in one drop (or in two quick drops) is added once. */
const inFlight: { file: File; hash: string | null; done: Promise<Doc | null> }[] = [];

/** Where an existing document is, for "Already in …" on the Drop page. */
function whereIs(d: Doc): string {
  return d.module ? `Already in ${d.module} > ${fmtDate(d.date)}` : 'Already waiting in Sort Review';
}

/**
 * The semester week the sorter took the date from ("W09", "L9" in the name), if it did.
 * Sorting the same file against a semester far in the past moves only a week-based date.
 */
function dateWeekOf(file: File, ex: Extracted, ctx: SortContext, date: string): number | undefined {
  const { semesterStart, dateFrom } = ctx.settings;
  if (!semesterStart || dateFrom === 'file') return undefined;
  const probe = decide(file, ex, { ...ctx, settings: { ...ctx.settings, semesterStart: addDays(semesterStart, -7 * 1000) } });
  return probe.date === date ? undefined : semesterWeek(date, semesterStart);
}

/** The Drop page heading once nothing is being read: what happened to the listed files. */
export function listSummary(jobs: SortJob[]): string {
  const count = (fn: (j: SortJob) => boolean) => jobs.filter(fn).length;
  const filed = count((j) => j.status === 'sorted' || (j.status === 'review' && j.message === FILED_IN_UNSORTED));
  const waiting = count((j) => j.status === 'review' && j.message !== FILED_IN_UNSORTED);
  const dupes = count((j) => j.status === 'duplicate');
  const skipped = count((j) => j.status === 'error');
  const parts: string[] = [];
  // The first part names the unit ("3 documents sorted"), the rest only count ("1 skipped").
  const add = (n: number, many: string, one = many) => {
    if (!n) return;
    parts.push(parts.length ? `${n} ${n === 1 ? one : many}` : `${plural(n, 'document')} ${n === 1 ? one : many}`);
  };
  add(filed, 'sorted');
  add(waiting, 'need a module', 'needs a module');
  add(dupes, 'already in your library');
  add(skipped, 'skipped');
  return parts.join(' · ');
}

const FILED_IN_UNSORTED = 'Filed in Unsorted';

/**
 * Read, sort and store files. Resolves when every file is done.
 * `minMs` keeps each row visible long enough to be understood in user tests.
 */
export async function sortFiles(
  files: File[],
  opts: { minMs?: number; stagger?: number; forceModule?: string; keepNew?: boolean } = {},
): Promise<BatchResult> {
  const { minMs = 900, stagger = 350, forceModule, keepNew = false } = opts;
  const token = libraryToken();
  const batch = s.batch + 1;
  const jobs: SortJob[] = files.map((f) => ({
    id: uid('j'),
    batch,
    fileName: f.name,
    kind: kindFromName(f.name),
    progress: 0,
    status: 'reading',
  }));
  // Files queued into the same meal join the list; a new meal keeps only the files still being read.
  set((st) => ({ batch, jobs: [...(keepNew ? st.jobs : st.jobs.filter((j) => j.status === 'reading')), ...jobs] }));
  // A new meal starts fresh highlights; files queued into the same meal keep the earlier ones.
  if (!keepNew) actions.clearNewFlags();

  const results = await Promise.all(
    files.map(async (file, i): Promise<Doc | null> => {
      const job = jobs[i];
      await wait(i * stagger);
      // Stops here when the library was replaced (sign-out, a new sign-in) while this file waited or was read.
      const check = () => {
        if (!isCurrent(token)) throw new CancelledError();
      };
      const stopCreep = creep(job.id, 0, 0.85, minMs);
      const started = performance.now();
      let release: (d?: Doc | null) => void = () => {};
      /** Set while the file's bytes are stored under this id and the document is not in the library yet. */
      let stored: string | undefined;
      try {
        check();
        if (!job.kind) throw new UnsupportedFileError(`Only ${ACCEPTED_LABEL} for now`);
        if (file.size === 0) throw new UnsupportedFileError('This file is empty');
        const hash = await fingerprint(file);
        check();
        // The same file is already in the library, or is being sorted from this drop: don't add it twice.
        const earlier = inFlight.find((f) => sameFile({ fileName: f.file.name, size: f.file.size, hash: f.hash ?? undefined }, file, hash));
        const twin = (earlier && (await earlier.done)) ?? getState().docs.find((x) => sameFile(x, file, hash));
        check();
        if (twin && getState().docs.some((x) => x.id === twin.id)) {
          const left = minMs - (performance.now() - started);
          if (left > 0) await wait(left);
          check();
          stopCreep();
          patchJob(job.id, { progress: 1, status: 'duplicate', docId: twin.id, module: twin.module, date: twin.date, message: whereIs(twin) });
          return null;
        }
        let finish: (d: Doc | null) => void = () => {};
        const entry = { file, hash, done: new Promise<Doc | null>((r) => (finish = r)) };
        inFlight.push(entry);
        release = (d = null) => {
          const at = inFlight.indexOf(entry);
          if (at >= 0) inFlight.splice(at, 1);
          finish(d);
        };
        const ex = await extract(file);
        check();
        const st = getState();
        const ctx: SortContext = { modules: st.modules, settings: st.settings, today: today(st), docs: st.docs };
        const d = decide(file, ex, ctx);
        const module = forceModule ?? d.module;
        const id = uid('d');
        try {
          stored = id;
          await putFile(id, file);
          await putTexts(id, ex.pages);
        } catch (e) {
          void deleteDocData(id).catch(() => undefined);
          stored = undefined;
          throw new StorageError(
            e instanceof DOMException && e.name === 'QuotaExceededError'
              ? 'Not enough space in the browser to store this file'
              : "Couldn't store this file in the browser",
          );
        }
        check();
        const dateWeek = dateWeekOf(file, ex, ctx, d.date);
        const doc: Doc = {
          id,
          title: d.title,
          kind: ex.kind,
          module,
          date: d.date,
          dateSource: d.dateSource,
          fileName: file.name,
          size: file.size,
          pages: ex.pageCount,
          droppedAt: today(st),
          addedAt: Date.now() + i,
          confirmed: !!forceModule,
          guesses: d.guesses,
          reason: forceModule ? `Dropped straight into ${forceModule}.` : d.reason,
          ...(dateWeek ? { dateWeek } : {}),
          ...(hash ? { hash } : {}),
          firstText: d.firstText,
          hasFile: true,
          notes: [],
          isNew: !!module,
        };
        const left = minMs - (performance.now() - started);
        if (left > 0) await wait(left);
        check();
        stopCreep();
        actions.addDocs([doc]);
        // Saving reads the latest stored library: another tab may have replaced it a moment ago.
        check();
        stored = undefined;
        release(doc);
        // Settings > "Files I can't place": Unsorted folder files them under Unsorted instead of waiting in Sort Review.
        const toFolder = !module && st.settings.unplaceable === 'folder';
        if (module || toFolder) void writeToLibrary(doc);
        patchJob(job.id, {
          progress: 1,
          status: module ? 'sorted' : 'review',
          docId: id,
          module,
          date: d.date,
          message: module ? undefined : toFolder ? FILED_IN_UNSORTED : 'Needs review: no module found',
        });
        if (ex.kind === 'PDF' && ex.pages.length < ex.pageCount) {
          // Text of pages after 60 arrives in the background; Search picks it up when it is stored.
          void extractRemainingPdfText(file, ex.pages, ex.pageCount)
            .then(async (all) => {
              if (all && getState().docs.some((x) => x.id === id)) await putTexts(id, all);
            })
            .catch(() => undefined);
        }
        return doc;
      } catch (err) {
        stopCreep();
        release();
        if (err instanceof CancelledError) {
          // Nothing of it may reach the next library: drop what was stored for it.
          if (stored) void deleteDocData(stored).catch(() => undefined);
          return null;
        }
        patchJob(job.id, {
          progress: 1,
          status: 'error',
          message: err instanceof UnsupportedFileError || err instanceof StorageError ? err.message : "Couldn't read this file",
        });
        return null;
      }
    }),
  );

  if (!isCurrent(token)) return { batch, docs: [], sorted: [], review: [], errors: [], duplicates: [], cancelled: true };
  const docs = results.filter((d): d is Doc => !!d);
  if (docs.length) requestPersistentStorage();
  return {
    batch,
    docs,
    sorted: docs.filter((d) => d.module),
    review: docs.filter((d) => !d.module),
    errors: s.jobs.filter((j) => j.batch === batch && j.status === 'error'),
    duplicates: s.jobs.filter((j) => j.batch === batch && j.status === 'duplicate'),
  };
}
