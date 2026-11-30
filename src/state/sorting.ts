/**
 * Sorting jobs for the files dropped in this session. Shared by the drop
 * overlay (2.5a-c), the Drop documents screen (2.6) and the toast.
 * Not persisted: once filed, documents live in the main store.
 */
import { useSyncExternalStore } from 'react';
import type { Doc, FileKind } from './types';
import { actions, getState, today, uid } from './store';
import { extract, extractRemainingPdfText, kindFromName, UnsupportedFileError } from '../lib/extract';
import { decide } from '../lib/sorter';
import { deleteDocData, putFile, putTexts, requestPersistentStorage } from '../lib/fileStore';
import { writeToLibrary } from '../lib/library';
import { ACCEPTED_LABEL } from '../config';

/** The file was read but the browser refused to store it (full disk, storage blocked). */
class StorageError extends Error {}

export type JobStatus = 'reading' | 'sorted' | 'review' | 'error';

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

/** Forget the Drop page list (new library or sign-out). */
export function resetSorting() {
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
  const batch = s.batch + 1;
  const jobs: SortJob[] = files.map((f) => ({
    id: uid('j'),
    batch,
    fileName: f.name,
    kind: kindFromName(f.name),
    progress: 0,
    status: 'reading',
  }));
  set((st) => ({ batch, jobs: [...st.jobs.filter((j) => j.status === 'reading'), ...jobs] }));
  // A new meal starts fresh highlights; files queued into the same meal keep the earlier ones.
  if (!keepNew) actions.clearNewFlags();

  const results = await Promise.all(
    files.map(async (file, i): Promise<Doc | null> => {
      const job = jobs[i];
      await wait(i * stagger);
      const stopCreep = creep(job.id, 0, 0.85, minMs);
      const started = performance.now();
      try {
        if (!job.kind) throw new UnsupportedFileError(`Only ${ACCEPTED_LABEL} for now`);
        if (file.size === 0) throw new UnsupportedFileError('This file is empty');
        const ex = await extract(file);
        const st = getState();
        const d = decide(file, ex, { modules: st.modules, settings: st.settings, today: today(st), docs: st.docs });
        const module = forceModule ?? d.module;
        const id = uid('d');
        try {
          await putFile(id, file);
          await putTexts(id, ex.pages);
        } catch (e) {
          void deleteDocData(id).catch(() => undefined);
          throw new StorageError(
            e instanceof DOMException && e.name === 'QuotaExceededError'
              ? 'Not enough space in the browser to store this file'
              : "Couldn't store this file in the browser",
          );
        }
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
          firstText: d.firstText,
          hasFile: true,
          notes: [],
          isNew: !!module,
        };
        const left = minMs - (performance.now() - started);
        if (left > 0) await wait(left);
        stopCreep();
        actions.addDocs([doc]);
        // Settings > "Files I can't place": Unsorted folder files them under Unsorted instead of waiting in Sort Review.
        const toFolder = !module && st.settings.unplaceable === 'folder';
        if (module || toFolder) void writeToLibrary(doc);
        patchJob(job.id, {
          progress: 1,
          status: module ? 'sorted' : 'review',
          docId: id,
          module,
          date: d.date,
          message: module ? undefined : toFolder ? 'Filed in Unsorted' : 'Needs review: no module found',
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
        patchJob(job.id, {
          progress: 1,
          status: 'error',
          message: err instanceof UnsupportedFileError || err instanceof StorageError ? err.message : "Couldn't read this file",
        });
        return null;
      }
    }),
  );

  const docs = results.filter((d): d is Doc => !!d);
  if (docs.length) requestPersistentStorage();
  return {
    batch,
    docs,
    sorted: docs.filter((d) => d.module),
    review: docs.filter((d) => !d.module),
    errors: s.jobs.filter((j) => j.batch === batch && j.status === 'error'),
  };
}
