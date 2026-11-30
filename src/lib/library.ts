/**
 * Optional real library folder (File System Access API, Chromium browsers).
 * When connected, every filed document is also written to
 *   <Library>/<MODULE>/<yyyy-mm-dd>/<Title>.<ext>
 * and its notes to "<Title>.notes.md" next to it. Without a folder, files stay
 * in the browser's own storage on this computer.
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

export const librarySupported = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export async function connectLibrary(): Promise<string | null> {
  if (!window.showDirectoryPicker) return null;
  const handle = (await window.showDirectoryPicker({ id: 'library', mode: 'readwrite', startIn: 'documents' })) as DirHandle;
  await putMeta('libraryHandle', handle);
  return handle.name;
}

export async function disconnectLibrary() {
  await putMeta('libraryHandle', undefined);
}

async function libraryHandle(ask: boolean): Promise<DirHandle | null> {
  const handle = await getMeta<DirHandle>('libraryHandle');
  if (!handle) return null;
  const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (perm === 'granted') return handle;
  if (ask && (await handle.requestPermission?.({ mode: 'readwrite' })) === 'granted') return handle;
  return null;
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

export function libraryPath(doc: Pick<Doc, 'module' | 'date' | 'title' | 'kind'>): string[] {
  const ext = doc.kind.toLowerCase();
  return [doc.module ?? 'Unsorted', doc.date, `${safe(doc.title)}.${ext}`];
}

async function writeAt(root: DirHandle, path: string[], data: Blob | string) {
  let dir: FileSystemDirectoryHandle = root;
  for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(safe(part), { create: true });
  const fh = await dir.getFileHandle(path[path.length - 1], { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

/** Copy a filed document into the library folder. Silently skips when no folder is connected. */
export async function writeToLibrary(doc: Doc, ask = false): Promise<boolean> {
  if (!doc.hasFile) return false;
  try {
    const root = await libraryHandle(ask);
    if (!root) return false;
    const blob = await getFile(doc.id);
    if (!blob) return false;
    await writeAt(root, libraryPath(doc), blob);
    return true;
  } catch {
    return false;
  }
}

export async function writeNotesToLibrary(doc: Doc, markdown: string): Promise<boolean> {
  try {
    const root = await libraryHandle(false);
    if (!root) return false;
    const path = libraryPath(doc);
    path[path.length - 1] = path[path.length - 1].replace(/\.[^.]+$/, '.notes.md');
    await writeAt(root, path, markdown);
    return true;
  } catch {
    return false;
  }
}
