/**
 * Sorting jobs for the files dropped in this session. Shared by the drop
 * overlay (2.5a-c), the Drop documents screen (2.6) and the toast.
 * Not persisted: once filed, documents live in the main store.
 */
import { useSyncExternalStore } from 'react';
import type { AppState, Doc, FileKind } from './types';
import { actions, docById, getState, today, uid } from './store';
import { extract, extractRemainingPdfText, kindFromName, UnsupportedFileError } from '../lib/extract';
import { decide, type SortContext } from '../lib/sorter';
import { deleteDocData, getFile, getTexts, putFile, putTexts, requestPersistentStorage, storedIds } from '../lib/fileStore';
import { writeToLibrary } from '../lib/library';
import { fmtDate, plural } from '../lib/dates';
import { forgetPreview } from '../components/DocPreview';
import { ACCEPTED_LABEL } from '../config';

/** The file was read but the browser refused to store it: no room left ('full'), or storage blocked. */
class StorageError extends Error {
  readonly full: boolean;
  constructor(cause: unknown) {
    const full = cause instanceof DOMException && cause.name === 'QuotaExceededError';
    super(full ? 'Not enough space in the browser to store this file' : "Couldn't store this file in the browser");
    this.full = full;
  }
}

/** The library was replaced (sign-out, a new sign-in) while the file was being sorted. */
class CancelledError extends Error {}

/**
 * 'duplicate': the same file is already in the library, so it was not added again.
 * 'restored': the same file is in the library but its stored bytes were gone (cleared browser storage): the drop brought them back.
 */
export type JobStatus = 'reading' | 'sorted' | 'review' | 'duplicate' | 'restored' | 'error';

export interface SortJob {
  id: string;
  batch: number;
  fileName: string;
  kind: FileKind | null;
  progress: number; // 0..1, drives the bar
  status: JobStatus;
  /** The library the file was dropped into. A row from a library replaced since is not listed or carried on. */
  token: LibraryToken;
  docId?: string;
  module?: string | null;
  date?: string;
  message?: string;
  /** An 'error' row that was read fine but could not be kept: the browser had no room ('full') or refused ('blocked'). */
  storage?: 'full' | 'blocked';
}

interface SortingState {
  jobs: SortJob[];
  batch: number;
  /** Bumped by resetSorting(): sign-out and sign-in stop the work started before them and empty the list. */
  generation: number;
}

let s: SortingState = { jobs: [], batch: 0, generation: 0 };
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

/** Which library some work belongs to. Taken when the work starts, checked after every wait. */
export interface LibraryToken {
  generation: number;
  libraryId: string;
  signedIn: boolean;
}

export function libraryToken(): LibraryToken {
  const st = getState();
  return { generation: s.generation, libraryId: st.libraryId, signedIn: !!st.account };
}

/** False once the library the work started in was replaced, or its student signed out (here or in another tab). */
export function isCurrent(t: LibraryToken): boolean {
  const st = getState();
  return t.generation === s.generation && t.libraryId === st.libraryId && (!t.signedIn || !!st.account);
}

/** Forget the Drop page list and stop sorting files for the previous library (new library or sign-out). */
export function resetSorting() {
  set((st) => ({ ...st, jobs: [], generation: st.generation + 1 }));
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
  /** Files already in the library whose stored bytes were missing: stored again for that document. */
  restored: SortJob[];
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

/**
 * Where a document without a module is, in the words the rest of the app uses for the current
 * Settings > "Files I can't place": the Unsorted folder, or Sort Review.
 */
export function unplacedIn(state: AppState): 'Unsorted' | 'Sort Review' {
  return state.settings.unplaceable === 'folder' ? 'Unsorted' : 'Sort Review';
}

/** Where an existing document is, for "Already in …" on the Drop page. */
function whereIs(d: Doc): string {
  if (d.module) return `Already in ${d.module} > ${fmtDate(d.date)}`;
  return unplacedIn(getState()) === 'Unsorted' ? 'Already in Unsorted' : 'Already waiting in Sort Review';
}

/**
 * What a listed file is now. Read from the library, not from the drop: a file may have been filed in
 * Sort Review, moved or deleted since. 'waiting' needs a module; 'unsorted' sits in the Unsorted folder.
 */
export type JobNow = 'reading' | 'filed' | 'waiting' | 'unsorted' | 'duplicate' | 'restored' | 'deleted' | 'error';

export function jobNow(job: SortJob, state: AppState): JobNow {
  if (job.status === 'reading' || job.status === 'error') return job.status;
  const doc = docById(state, job.docId);
  if (!doc) return 'deleted';
  if (job.status === 'duplicate' || job.status === 'restored') return job.status;
  if (doc.module) return 'filed';
  return unplacedIn(state) === 'Unsorted' ? 'unsorted' : 'waiting';
}

/** The Drop page heading once nothing is being read: where the listed files are now. */
export function listSummary(jobs: SortJob[], state: AppState): string {
  const now = jobs.map((j) => jobNow(j, state));
  const count = (k: JobNow) => now.filter((n) => n === k).length;
  const parts: string[] = [];
  // The first part names the unit ("3 documents sorted"), the rest only count ("1 skipped").
  const add = (n: number, many: string, one = many) => {
    if (!n) return;
    parts.push(parts.length ? `${n} ${n === 1 ? one : many}` : `${plural(n, 'document')} ${n === 1 ? one : many}`);
  };
  add(count('filed'), 'sorted');
  add(count('waiting'), 'need a module', 'needs a module');
  add(count('unsorted'), 'in Unsorted');
  add(count('restored'), 'brought back');
  add(count('duplicate'), 'already in your library');
  // Read fine but the browser could not keep them, apart from the files that could not be read.
  const errors = jobs.filter((_, i) => now[i] === 'error');
  add(errors.filter((j) => j.storage).length, 'not stored');
  add(errors.filter((j) => !j.storage).length, 'skipped');
  add(count('deleted'), 'deleted');
  return parts.join(' · ');
}

const FILED_IN_UNSORTED = 'Filed in Unsorted';

/**
 * Web Lock held (shared) by every tab from storing a dropped file's bytes until its document is in the
 * library. The sweep below takes it exclusively, so it never mistakes those bytes for leftovers.
 */
const SORTING_LOCK = 'owlganize-sorting';

function whileStoring<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? locks.request(SORTING_LOCK, { mode: 'shared' }, fn) : fn();
}

/**
 * Keep the sweep below away from stored files until the returned function is called: a removed document's file
 * waits there while its removal can be undone. Closing the tab lets go too, and the next sweep clears that file
 * and its copy in the library folder (the document is listed in AppState.removing until they are gone).
 */
export function keepStoredFiles(): () => void {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  let done = false;
  let letGo = () => {
    done = true;
  };
  void locks
    ?.request(SORTING_LOCK, { mode: 'shared' }, () => (done ? undefined : new Promise<void>((r) => (letGo = r))))
    .catch(() => undefined);
  return () => letGo();
}

/**
 * The documents saved by every tab, and those they are still removing, read straight from storage (a storage
 * event may not have arrived yet).
 */
function saved(): { docs: string[]; removing: string[] } {
  try {
    const st = JSON.parse(localStorage.getItem('nameless:v1') ?? 'null') as { docs?: { id: string }[]; removing?: unknown } | null;
    const removing = Array.isArray(st?.removing) ? st.removing.filter((id): id is string => typeof id === 'string') : [];
    return { docs: st?.docs?.map((d) => d.id) ?? [], removing };
  } catch {
    return { docs: [], removing: [] };
  }
}

/** Ids of the documents in the library, here and as saved by every tab. */
function docIdsInUse(): Set<string> {
  return new Set([...getState().docs.map((d) => d.id), ...saved().docs]);
}

/** Ids of the documents being removed, here and as saved by every tab (AppState.removing). */
function idsBeingRemoved(): Set<string> {
  return new Set([...(getState().removing ?? []), ...saved().removing]);
}

/**
 * Finish what pages left behind, while no tab is storing a dropped file or offering Undo for a removal:
 * - documents removed in a page that was closed (or reloaded) before their files were deleted: their stored file,
 *   page texts and copy in the library folder go now (AppState.removing lists them);
 * - stored files and page texts no document uses, left when a tab was closed between storing a dropped file and
 *   adding its document.
 * Returns how many stored files were removed, or null when another tab held the lock and nothing was done.
 */
export async function sweepOrphanData(): Promise<number | null> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return 0;
  // Listed before asking for the lock. A tab asks for it before it removes a document, so the documents listed by
  // now belong to tabs that let go of it (closed, or done) unless the lock is refused below. One a tab removes
  // while this sweep runs is listed later, and left alone.
  const earlier = idsBeingRemoved();
  return locks.request(SORTING_LOCK, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
    if (!lock) return null;
    const left = [...idsBeingRemoved()].filter((id) => earlier.has(id));
    if (left.length) {
      const inUse = docIdsInUse();
      // One put back in the library meanwhile is only taken off the list.
      for (const id of left) if (!inUse.has(id)) await actions.purgeDoc(id);
      actions.forgetRemoving(left);
    }
    const ids = await storedIds();
    // Read after listing: everything stored by then belongs to a saved document (documents are saved first,
    // except while the lock is held) or to one being removed (its Undo may be on offer), or is left over.
    const used = new Set([...docIdsInUse(), ...idsBeingRemoved()]);
    const orphans = ids.filter((id) => !used.has(id));
    for (const id of orphans) await deleteDocData(id);
    return orphans.length;
  });
}

// After the app has settled on each page load: finish what an earlier page left behind. While another tab holds the
// lock (it is storing dropped files, or offering Undo for a removal), try again a little later.
if (typeof window !== 'undefined') {
  let tries = 0;
  const sweepSoon = (ms: number) =>
    window.setTimeout(() => {
      void sweepOrphanData().then(
        (done) => {
          if (done === null && ++tries < 20) sweepSoon(15_000);
        },
        () => undefined,
      );
    }, ms);
  sweepSoon(4000);
}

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
    token,
  }));
  // Files queued into the same meal join the list; a new meal keeps only the files still being read.
  // Rows of a library replaced since (here or in another tab) are never carried on: they will not finish.
  set((st) => ({
    ...st,
    batch,
    jobs: [...(keepNew ? st.jobs : st.jobs.filter((j) => j.status === 'reading')).filter((j) => isCurrent(j.token)), ...jobs],
  }));
  // A new meal starts fresh highlights; files queued into the same meal keep the earlier ones.
  if (!keepNew) actions.clearNewFlags();

  // addedAt follows the drop order, not the order the files finish reading in (a PDF is slower), so rows keep
  // their places in Sort Review after a reload or the next drop.
  const dropTime = Date.now();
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
      /** Keep the row on "Reading the file…" for at least minMs, then make sure the library is still the same. */
      const minTime = async () => {
        const left = minMs - (performance.now() - started);
        if (left > 0) await wait(left);
        check();
      };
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
        const known = !!twin && getState().docs.some((x) => x.id === twin.id);
        // Registered before the next wait, so the same file later in this drop waits for this one.
        let finish: (d: Doc | null) => void = () => {};
        const entry = { file, hash, done: new Promise<Doc | null>((r) => (finish = r)) };
        inFlight.push(entry);
        release = (d = null) => {
          const at = inFlight.indexOf(entry);
          if (at >= 0) inFlight.splice(at, 1);
          finish(d);
        };
        // Its bytes are gone (browser storage cleared or evicted): this drop brings them back.
        const lost = known && twin.hasFile && (await getFile(twin.id).then((b) => !b, () => false));
        check();
        if (known && !lost) {
          release(twin);
          await minTime();
          stopCreep();
          patchJob(job.id, { progress: 1, status: 'duplicate', docId: twin.id, module: twin.module, date: twin.date, message: whereIs(twin) });
          return null;
        }
        if (known && lost) {
          // Search and the text pages read the stored texts: read the file again only when those are gone too.
          const texts = await getTexts(twin.id).catch(() => undefined);
          const ex = texts?.length ? null : await extract(file);
          await minTime();
          try {
            await putFile(twin.id, file);
            if (ex) await putTexts(twin.id, ex.pages);
          } catch (e) {
            throw new StorageError(e);
          }
          check();
          // Previews cached "no file" for it: forget that. The new fileAt makes open pages (the viewer too) draw it again.
          forgetPreview(twin.id);
          actions.updateDoc(twin.id, { hasFile: true, fileAt: Date.now() });
          const now = docById(getState(), twin.id) ?? twin;
          release(now);
          if (now.module || getState().settings.unplaceable === 'folder') void writeToLibrary(now);
          stopCreep();
          patchJob(job.id, { progress: 1, status: 'restored', docId: now.id, module: now.module, date: now.date });
          return null;
        }
        const ex = await extract(file);
        check();
        const st = getState();
        const ctx: SortContext = { modules: st.modules, settings: st.settings, today: today(st), docs: st.docs };
        const d = decide(file, ex, ctx);
        const module = forceModule ?? d.module;
        const id = uid('d');
        const doc: Doc = {
          id,
          title: d.title,
          kind: ex.kind,
          module,
          date: d.date,
          dateSource: d.dateSource,
          ...(d.dateFound ? { dateFound: d.dateFound } : {}),
          titleFound: d.titleFound,
          fileName: file.name,
          size: file.size,
          pages: ex.pageCount,
          droppedAt: today(st),
          addedAt: dropTime + i,
          confirmed: !!forceModule,
          guesses: d.guesses,
          reason: forceModule ? `Dropped straight into ${forceModule}.` : d.reason,
          ...(d.dateWeek ? { dateWeek: d.dateWeek } : {}),
          ...(hash ? { hash } : {}),
          firstText: d.firstText,
          hasFile: true,
          notes: [],
          isNew: !!module,
        };
        await minTime();
        // The bytes are stored right before the document is added, so a reload or a closed tab leaves next to
        // nothing behind (and the sweep clears that). Other tabs wait with their sweep until the document is in.
        await whileStoring(async () => {
          try {
            stored = id;
            await putFile(id, file);
            await putTexts(id, ex.pages);
          } catch (e) {
            void deleteDocData(id).catch(() => undefined);
            stored = undefined;
            throw new StorageError(e);
          }
          check();
          stopCreep();
          actions.addDocs([doc]);
        });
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
          // Nothing of it may reach the next library: drop what was stored for it, and its row.
          if (stored) void deleteDocData(stored).catch(() => undefined);
          set((st) => ({ ...st, jobs: st.jobs.filter((j) => j.id !== job.id) }));
          return null;
        }
        patchJob(job.id, {
          progress: 1,
          status: 'error',
          message: err instanceof UnsupportedFileError || err instanceof StorageError ? err.message : "Couldn't read this file",
          ...(err instanceof StorageError ? { storage: err.full ? 'full' : 'blocked' } : {}),
        });
        return null;
      }
    }),
  );

  if (!isCurrent(token)) return { batch, docs: [], sorted: [], review: [], errors: [], duplicates: [], restored: [], cancelled: true };
  const docs = results.filter((d): d is Doc => !!d);
  if (docs.length) requestPersistentStorage();
  return {
    batch,
    docs,
    sorted: docs.filter((d) => d.module),
    review: docs.filter((d) => !d.module),
    errors: s.jobs.filter((j) => j.batch === batch && j.status === 'error'),
    duplicates: s.jobs.filter((j) => j.batch === batch && j.status === 'duplicate'),
    restored: s.jobs.filter((j) => j.batch === batch && j.status === 'restored'),
  };
}
