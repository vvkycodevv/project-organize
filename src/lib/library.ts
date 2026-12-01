/**
 * Optional real library folder (File System Access API, Chromium browsers).
 * When connected, every filed document is also written to
 *   <Library>/<MODULE>/<yyyy-mm-dd>/<Title>.<ext>
 * and exported notes to "<Title>.notes.md" next to it. Without a folder, files stay
 * in the browser's own storage on this computer.
 *
 * The folder mirrors the app: each document's file is tracked by id, so two documents
 * with the same title get separate files, and edits, moves, module renames and deletes
 * move or remove the file instead of leaving copies behind. Connecting a folder copies the
 * documents filed before it in as well (syncLibrary). A folder that saving stopped for and
 * that is chosen again picks up where it was left (see LEFT_KEY).
 */
import type { Doc } from '../state/types';
import { getFile, getMeta, putMeta } from './fileStore';

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
};

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: { id?: string; mode?: 'readwrite'; startIn?: string }) => Promise<FileSystemDirectoryHandle>;
  }
}

/** Where each document was written: doc id -> path parts inside the library folder. */
type PathMap = Record<string, string[]>;
const HANDLE_KEY = 'libraryHandle';
const PATHS_KEY = 'libraryPaths';
/**
 * Files of documents deleted while access to the folder was paused (after a browser restart):
 * they are removed as soon as the folder can be written again.
 */
const PENDING_KEY = 'libraryPendingRemovals';
/**
 * Folders that saving stopped for (Stop saving, or another folder chosen), newest first, each with where its
 * files were and the removals it still owed. Kept apart from the keys above, so nothing reads them as the
 * connected folder. Choosing one again restores them: files of documents renamed, re-dated or deleted in the
 * meantime are then moved or removed instead of copied a second time.
 */
const LEFT_KEY = 'libraryLeftFolders';
const KEEP_LEFT = 5;
type LeftFolder = { handle: DirHandle; paths: PathMap; pending: string[][] };

export const librarySupported = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export async function connectLibrary(): Promise<string | null> {
  if (!window.showDirectoryPicker) return null;
  const handle = (await window.showDirectoryPicker({ id: 'library', mode: 'readwrite', startIn: 'documents' })) as DirHandle;
  await serial(async () => {
    const before = await getMeta<DirHandle>(HANDLE_KEY).catch(() => undefined);
    if (before && (await isSame(before, handle))) {
      await putMeta(HANDLE_KEY, handle);
      return;
    }
    // The folder being left is remembered, in case it is chosen again.
    const left = before ? await leave(before) : await leftFolders();
    // A folder saving stopped for picks up where it was left. Any other starts empty: earlier paths (and
    // removals still waiting) belonged to another folder. (Files a folder already holds are recognised by
    // their content when the documents are copied in.)
    let back: LeftFolder | undefined;
    for (const f of left) if (!back && (await isSame(f.handle, handle))) back = f;
    await putMeta(LEFT_KEY, left.filter((f) => f !== back));
    await putMeta(HANDLE_KEY, handle);
    await putMeta(PATHS_KEY, back ? await stillThere(handle, back.paths) : {});
    await putMeta(PENDING_KEY, back?.pending ?? []);
  });
  return handle.name;
}

/** Stop writing to the folder. Files already there stay where they are. */
export function disconnectLibrary(): Promise<void> {
  return serial(async () => {
    const handle = await getMeta<DirHandle>(HANDLE_KEY).catch(() => undefined);
    if (handle) await putMeta(LEFT_KEY, await leave(handle));
    await putMeta(HANDLE_KEY, undefined);
    await putMeta(PATHS_KEY, {});
    await putMeta(PENDING_KEY, []);
  });
}

const isSame = (a: FileSystemHandle, b: FileSystemHandle) => a.isSameEntry(b).catch(() => false);

async function leftFolders(): Promise<LeftFolder[]> {
  return (await getMeta<LeftFolder[]>(LEFT_KEY).catch(() => undefined)) ?? [];
}

/** The left folders with the connected one (`handle`) added first, its paths and owed removals included. */
async function leave(handle: DirHandle): Promise<LeftFolder[]> {
  const paths = (await getMeta<PathMap>(PATHS_KEY).catch(() => undefined)) ?? {};
  const pending = (await getMeta<string[][]>(PENDING_KEY).catch(() => undefined)) ?? [];
  const others: LeftFolder[] = [];
  for (const f of await leftFolders()) if (!(await isSame(f.handle, handle))) others.push(f);
  return [{ handle, paths, pending }, ...others].slice(0, KEEP_LEFT);
}

/** The recorded paths whose file is still in the folder: a file removed there meanwhile is copied in again. */
async function stillThere(root: DirHandle, paths: PathMap): Promise<PathMap> {
  const out: PathMap = {};
  for (const [id, path] of Object.entries(paths)) if (await handleAt(root, path)) out[id] = path;
  return out;
}

/** 'granted' when files are being written, 'prompt' when the browser needs the person to allow access again. */
export async function libraryStatus(): Promise<'none' | 'granted' | 'prompt'> {
  const handle = await getMeta<DirHandle>(HANDLE_KEY).catch(() => undefined);
  if (!handle) return 'none';
  const perm = (await handle.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as PermissionState)) ?? 'granted';
  return perm === 'granted' ? 'granted' : 'prompt';
}

/** Ask again for access to the connected folder (needs a click). */
export async function allowLibraryAgain(): Promise<boolean> {
  return !!(await libraryHandle(true));
}

async function libraryHandle(ask: boolean): Promise<DirHandle | null> {
  const handle = await getMeta<DirHandle>(HANDLE_KEY);
  if (!handle) return null;
  const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (perm === 'granted') return handle;
  if (ask && (await handle.requestPermission?.({ mode: 'readwrite' })) === 'granted') return handle;
  return null;
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

/** Where files that wait for a module go, when they go to the folder at all. */
const UNSORTED = 'Unsorted';

/** The path a document gets in the folder: Module / yyyy-mm-dd / Title.ext */
export function libraryPath(doc: Pick<Doc, 'module' | 'date' | 'title' | 'kind'>): string[] {
  const ext = doc.kind.toLowerCase();
  return [safe(doc.module ?? UNSORTED), doc.date, `${safe(doc.title)}.${ext}`];
}

/** How many documents have their file in the folder's Unsorted folder. */
export async function libraryUnsortedCount(): Promise<number> {
  const paths = (await getMeta<PathMap>(PATHS_KEY).catch(() => undefined)) ?? {};
  return Object.values(paths).filter((p) => p[0] === UNSORTED).length;
}

const same = (a?: string[], b?: string[]) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
/**
 * The same path on a folder that ignores letter case (Windows, macOS): "Title.pdf" and "title.pdf"
 * are one file there. Used to keep clear of other documents' files and to spot a change of
 * letter case only; names are otherwise compared exactly, as a case-sensitive folder would.
 */
const sameIgnoringCase = (a?: string[], b?: string[]) =>
  !!a && !!b && a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());

async function dirAt(root: DirHandle, parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
  let dir: FileSystemDirectoryHandle = root;
  try {
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
    return dir;
  } catch {
    return null;
  }
}

async function writeAt(root: DirHandle, path: string[], data: Blob | string) {
  const dir = await dirAt(root, path.slice(0, -1), true);
  if (!dir) throw new Error('Folder not available');
  const fh = await dir.getFileHandle(path[path.length - 1], { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

/** Remove a file, then any folders it leaves empty (module and date folders). */
async function removeAt(root: DirHandle, path: string[]) {
  const dir = await dirAt(root, path.slice(0, -1), false);
  if (!dir) return;
  await dir.removeEntry(path[path.length - 1]).catch(() => undefined);
  for (let depth = path.length - 1; depth > 0; depth--) {
    const parent = await dirAt(root, path.slice(0, depth - 1), false);
    const child = await dirAt(root, path.slice(0, depth), false);
    if (!parent || !child) return;
    for await (const _ of (child as unknown as AsyncIterable<unknown>)) return; // not empty
    await parent.removeEntry(path[depth - 1]).catch(() => undefined);
  }
}

const notesPathOf = (path: string[]) => [...path.slice(0, -1), path[path.length - 1].replace(/\.[^.]+$/, '.notes.md')];

/** "Title.pdf" -> "Title (2).pdf" */
const numbered = (name: string, n: number) => name.replace(/(\.[^.]+)?$/, (ext) => ` (${n})${ext}`);

/**
 * Folder writes run one at a time: each reads and updates the shared path map, so two at once
 * (a drop of several files, or a drop during a backfill) would lose each other's entries.
 * Other tabs of the app write to the same folder and map, so where the browser has Web Locks
 * the jobs also wait for each other across tabs; the queue keeps the order within this tab.
 */
const FOLDER_LOCK = 'owlganize-library-folder';
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  const locked = locks ? () => locks.request(FOLDER_LOCK, () => job()) : job;
  const run = queue.then(locked, locked);
  queue = run.catch(() => undefined);
  return run;
}

/** The file handle at `path`, or null when there is none. */
async function handleAt(root: DirHandle, path: string[]): Promise<FileSystemFileHandle | null> {
  const dir = await dirAt(root, path.slice(0, -1), false);
  if (!dir) return null;
  try {
    return await dir.getFileHandle(path[path.length - 1]);
  } catch {
    return null;
  }
}

/** The contents of the file at `path`, read into memory (a File from the folder can't be read once it is removed). */
async function readAt(root: DirHandle, path: string[]): Promise<Blob | null> {
  try {
    const file = await (await handleAt(root, path))?.getFile();
    return file ? new Blob([await file.arrayBuffer()], { type: file.type }) : null;
  } catch {
    return null;
  }
}

/** True when each part of `path` is in the folder under exactly that name, letter case included. */
async function spelledAt(root: DirHandle, path: string[]): Promise<boolean> {
  let dir: FileSystemDirectoryHandle = root;
  try {
    for (let i = 0; i < path.length; i++) {
      let found = false;
      for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) {
        if (name === path[i]) {
          found = true;
          break;
        }
      }
      if (!found) return false;
      if (i < path.length - 1) dir = await dir.getDirectoryHandle(path[i]);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * True when `there`, the file found at `target`, is the document's own file at `previous`. That
 * happens when only the letter case changed ("Classes" -> "classes") on a folder that ignores
 * case (Windows, macOS): asking for the new name finds the old file. Not every browser reports
 * that as the same entry, so a target that differs from `previous` only in case and is not
 * spelled that way in the folder counts as the old file too.
 */
async function isOwnFile(root: DirHandle, there: FileSystemFileHandle, own: FileSystemFileHandle, target: string[], previous: string[]) {
  if (await there.isSameEntry(own).catch(() => false)) return true;
  return sameIgnoringCase(target, previous) && !(await spelledAt(root, target));
}

/** Same size and the same bytes, compared a megabyte at a time. */
async function sameContent(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const CHUNK = 1 << 20;
  for (let at = 0; at < a.size; at += CHUNK) {
    const [x, y] = await Promise.all([a.slice(at, at + CHUNK).arrayBuffer(), b.slice(at, at + CHUNK).arrayBuffer()]);
    const u = new Uint8Array(x);
    const v = new Uint8Array(y);
    for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return false;
  }
  return true;
}

/**
 * Copy a filed document into the library folder, or move it there after an edit.
 * Silently skips when no folder is connected or access lapsed (Settings offers to allow it again).
 */
export function writeToLibrary(doc: Doc, ask = false): Promise<boolean> {
  if (!doc.hasFile) return Promise.resolve(false);
  return serial(() => write(doc, ask)).then((r) => r !== 'failed');
}

/**
 * 'written' when the file was copied, 'moved' when the document's file was moved to where it belongs now
 * (renamed, re-dated or filed elsewhere), 'kept' when the folder already held this exact file where the
 * document belongs (a folder chosen again that no record is left of, or one another browser filled): it is
 * adopted instead of copied a second time as "Title (2).ext".
 */
type WriteResult = 'written' | 'moved' | 'kept' | 'failed';

async function write(doc: Doc, ask: boolean): Promise<WriteResult> {
  try {
    const root = await libraryHandle(ask);
    if (!root) return 'failed';
    const blob = await getFile(doc.id);
    if (!blob) return 'failed';
    await removePending(root).catch(() => undefined);
    const paths = (await getMeta<PathMap>(PATHS_KEY)) ?? {};
    const previous = paths[doc.id];
    const wanted = libraryPath(doc);
    const own = previous ? await handleAt(root, previous) : null;
    // Never overwrite another document's file: pick "Title (2).ext" and so on. A file that is
    // already this document byte for byte is taken over rather than copied again.
    const owners = Object.entries(paths).filter(([id]) => id !== doc.id).map(([, p]) => p);
    let target = wanted;
    let kept = false;
    /** Only the letter case changed, on a folder that ignores case: the file at target is this document's own. */
    let recased = false;
    for (let n = 2; !same(target, previous); n++) {
      if (!owners.some((p) => sameIgnoringCase(p, target))) {
        const there = await handleAt(root, target);
        if (!there) break;
        // Never take over (or number around) the document's own file under its old name.
        if (own && previous && (await isOwnFile(root, there, own, target, previous))) {
          recased = true;
          break;
        }
        if (await sameContent(await there.getFile(), blob)) {
          kept = true;
          break;
        }
      }
      target = [...wanted.slice(0, -1), numbered(wanted[wanted.length - 1], n)];
    }
    if (previous && recased) {
      // "Lecture 9 Classes" -> "Lecture 9 classes": the old and new names are one entry here, so
      // removing the old name after writing the new one would remove the file itself. Take the
      // notes along in memory, remove the old entries, then write both under the new names.
      const notes = await readAt(root, notesPathOf(previous));
      await removeAt(root, notesPathOf(previous));
      await removeAt(root, previous);
      await writeAt(root, target, blob);
      if (notes) await writeAt(root, notesPathOf(target), notes);
    } else {
      if (!kept) await writeAt(root, target, blob);
      if (previous && !same(previous, target)) {
        // Moved (new title, date or module): bring exported notes along and drop the old copy.
        const notes = await readAt(root, notesPathOf(previous));
        if (notes) await writeAt(root, notesPathOf(target), notes);
        await removeAt(root, notesPathOf(previous));
        await removeAt(root, previous);
      }
    }
    await putMeta(PATHS_KEY, { ...paths, [doc.id]: target });
    if (kept) return 'kept';
    return own && previous && !same(previous, target) ? 'moved' : 'written';
  } catch {
    return 'failed';
  }
}

/** True when `path` is where the document belongs now (allowing a "Title (2).ext" name). */
function isCurrent(path: string[] | undefined, wanted: string[]): boolean {
  if (!path || path.length !== wanted.length || !same(path.slice(0, -1), wanted.slice(0, -1))) return false;
  const name = path[path.length - 1];
  const want = wanted[wanted.length - 1];
  const n = name.match(/ \((\d+)\)(?:\.[^.]+)?$/);
  return name === want || (!!n && numbered(want, Number(n[1])) === name);
}

/**
 * Write every filed document that is not in the folder yet (or not where it belongs now):
 * after a folder is chosen, documents filed before it are copied in too.
 */
export async function syncLibrary(
  docs: Doc[],
  onProgress?: (done: number, total: number) => void,
  stopped: () => boolean = () => false,
): Promise<{ written: number; moved: number; kept: number; failed: number }> {
  const withFile = docs.filter((d) => d.hasFile);
  // Documents deleted while access was paused leave the folder first.
  await serial(async () => {
    const root = await libraryHandle(false).catch(() => null);
    if (root) await removePending(root).catch(() => undefined);
  });
  const paths = (await getMeta<PathMap>(PATHS_KEY).catch(() => undefined)) ?? {};
  const todo = withFile.filter((d) => !isCurrent(paths[d.id], libraryPath(d)));
  const count = { written: 0, moved: 0, kept: 0, failed: 0 };
  onProgress?.(0, todo.length);
  for (const doc of todo) {
    if (stopped()) break;
    count[await serial(() => write(doc, false))]++;
    onProgress?.(count.written + count.moved + count.kept + count.failed, todo.length);
  }
  return count;
}

/** Remove a deleted document's file (and exported notes) from the folder. */
export function removeFromLibrary(docId: string): Promise<void> {
  return serial(() => remove(docId));
}

async function remove(docId: string): Promise<void> {
  try {
    await owe(docId).catch(() => undefined);
    const paths = (await getMeta<PathMap>(PATHS_KEY)) ?? {};
    const path = paths[docId];
    if (!path) return;
    const root = await libraryHandle(false).catch(() => null);
    if (root) {
      await removeAt(root, notesPathOf(path));
      await removeAt(root, path);
      await removePending(root).catch(() => undefined);
    } else {
      // Access is paused: remember the file, and remove it once the folder can be written again.
      const pending = (await getMeta<string[][]>(PENDING_KEY)) ?? [];
      await putMeta(PENDING_KEY, [...pending, path]);
    }
    const { [docId]: _gone, ...rest } = paths;
    await putMeta(PATHS_KEY, rest);
  } catch {
    // Folder unavailable: nothing to remove.
  }
}

/** A deleted document's file in a folder saving stopped for: removed if that folder is chosen again. */
async function owe(docId: string): Promise<void> {
  const left = await leftFolders();
  if (!left.some((f) => f.paths[docId])) return;
  const owed = left.map((f) => {
    const path = f.paths[docId];
    if (!path) return f;
    const { [docId]: _gone, ...paths } = f.paths;
    return { ...f, paths, pending: [...f.pending, path] };
  });
  await putMeta(LEFT_KEY, owed);
}

/** Remove the files of documents deleted while access was paused (unless another document has taken the name since). */
async function removePending(root: DirHandle): Promise<void> {
  const pending = (await getMeta<string[][]>(PENDING_KEY).catch(() => undefined)) ?? [];
  if (!pending.length) return;
  const owned = Object.values((await getMeta<PathMap>(PATHS_KEY)) ?? {});
  for (const path of pending) {
    if (owned.some((p) => sameIgnoringCase(p, path))) continue;
    await removeAt(root, notesPathOf(path));
    await removeAt(root, path);
  }
  await putMeta(PENDING_KEY, []);
}

export function writeNotesToLibrary(doc: Doc, markdown: string): Promise<boolean> {
  return serial(async () => {
    try {
      const root = await libraryHandle(false);
      if (!root) return false;
      const paths = (await getMeta<PathMap>(PATHS_KEY)) ?? {};
      const path = paths[doc.id];
      if (!path) return false; // the document itself is not in the folder (yet)
      await writeAt(root, notesPathOf(path), markdown);
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * Where a document's file is in the library folder now (the path parts inside it, or null when it is not there),
 * and whether that is where the document belongs now ("Title (2).pdf" included). Read only. It waits for folder
 * writes already queued, so a move that was just made is seen.
 */
export function libraryPathOf(doc: Pick<Doc, 'id' | 'module' | 'date' | 'title' | 'kind'>): Promise<{ path: string[] | null; current: boolean }> {
  return serial(async () => {
    const path = ((await getMeta<PathMap>(PATHS_KEY).catch(() => undefined)) ?? {})[doc.id] ?? null;
    return { path, current: isCurrent(path ?? undefined, libraryPath(doc)) };
  });
}
