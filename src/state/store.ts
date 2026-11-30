/**
 * App state: a tiny external store persisted to localStorage.
 * File bytes and extracted text live in IndexedDB (see lib/fileStore.ts).
 */
import { useRef, useSyncExternalStore } from 'react';
import type { Account, AppState, Doc, Module, Note, Settings } from './types';
import { semesterWeek, todayISO, weekStart } from '../lib/dates';
import { deleteDocData } from '../lib/fileStore';
import { removeFromLibrary, writeToLibrary } from '../lib/library';

const STORAGE_KEY = 'nameless:v1';
/**
 * A sign-in is a browser-session cookie: shared by every tab, gone when the browser closes,
 * so the next visit starts at the sign-in screen again.
 */
const SESSION_COOKIE = 'owlganize_session';

function cookiePath(): string {
  try {
    return new URL('.', location.href).pathname;
  } catch {
    return '/';
  }
}

export function setSession(on: boolean) {
  try {
    document.cookie = on
      ? `${SESSION_COOKIE}=1; path=${cookiePath()}; SameSite=Lax`
      : `${SESSION_COOKIE}=; path=${cookiePath()}; max-age=0; SameSite=Lax`;
  } catch {
    // Cookies blocked: the sign-in still holds for this page.
  }
}

function hasSession(): boolean {
  try {
    return document.cookie.split('; ').includes(`${SESSION_COOKIE}=1`);
  } catch {
    return true;
  }
}

export const DEFAULT_SETTINGS: Settings = {
  university: '',
  semesterName: '',
  semesterStart: '',
  semesterWeeks: 14,
  userName: '',
  unplaceable: 'ask',
  dateFrom: 'lecture',
  titleFrom: 'heading',
  speechBubbles: true,
  cornerOwl: true,
  appearance: 'system',
  libraryLabel: 'Browser storage on this computer',
};

export function emptyState(): AppState {
  return { version: 1, libraryId: uid('lib'), onboarded: false, settings: { ...DEFAULT_SETTINGS }, modules: [], docs: [] };
}

function isAccount(a: unknown): a is Account {
  const o = a as Partial<Account> | null;
  return !!o && typeof o === 'object' && typeof o.name === 'string' && typeof o.email === 'string';
}

/** Saved JSON to state, as stored (the "· new" flags included). Anything else under the key reads as no library. */
function parse(raw: string | null): AppState {
  try {
    if (!raw) return emptyState();
    // `writes` was an earlier form of `seen`: drop it.
    const { writes, ...parsed } = JSON.parse(raw) as AppState & { writes?: unknown };
    void writes;
    if (parsed.version !== 1 || !Array.isArray(parsed.docs) || !Array.isArray(parsed.modules)) return emptyState();
    const saved = typeof parsed.libraryId === 'string';
    const settings = { ...DEFAULT_SETTINGS, ...(typeof parsed.settings === 'object' ? parsed.settings : {}) };
    // Saves from before library ids stored Dark whether or not anyone chose it (it was the default then).
    if (!saved && settings.appearance === 'dark') settings.appearance = 'system';
    return {
      ...parsed,
      // Libraries saved before ids existed get the same fixed id in every tab.
      libraryId: saved ? parsed.libraryId : 'lib_saved',
      account: hasSession() && isAccount(parsed.account) ? parsed.account : undefined,
      settings,
    };
  } catch {
    return emptyState();
  }
}

/** The stored JSON, or null when there is none or storage is blocked. */
function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** What this tab last wrote to storage or adopted from it. */
let lastRaw: string | null = readStored();

/**
 * This tab's saves are numbered 1, 2, …. Each save records, per tab, the newest save of that tab it builds on
 * (`seen`), so a tab can tell from any stored state which of its changes are in it.
 */
const TAB = Math.random().toString(36).slice(2, 8);
let seq = 0;

/**
 * How long a change is kept to be made again. Two tabs only save over each other's changes while a save is
 * still on its way between them, which takes milliseconds; the margin covers a slow or busy computer.
 */
const REPLAY_FOR = 10_000;
/** A tab that has not saved for this long has nothing left to make again, so its `seen` entry can go. */
const SEEN_FOR = 6 * REPLAY_FOR;

function stamp(s: AppState): AppState {
  seq++;
  const now = Date.now();
  const seen: NonNullable<AppState['seen']> = {};
  for (const [tab, entry] of Object.entries(s.seen ?? {})) if (now - entry[1] < SEEN_FOR) seen[tab] = entry;
  seen[TAB] = [seq, now];
  return { ...s, seen };
}

/**
 * Changes made here in the last few seconds. When two tabs save in the same moment, one save replaces the
 * other, and a third tab may still save over both from an older copy. So a change is kept for the whole time,
 * not only until it is first seen stored, and made again on any stored state that does not build on it.
 */
let pending: { seq: number; at: number; fn: (s: AppState) => AppState }[] = [];

/**
 * The newest of this tab's saves a stored state builds on. This tab's saves build on each other (it makes its
 * missing changes again before saving), so the state includes every change this tab made up to that save.
 */
function newestOwnSave(s: AppState): number {
  return s.seen?.[TAB]?.[0] ?? 0;
}

function load(): AppState {
  const s = parse(lastRaw);
  // "· new" highlights only last for the session (tab) in which the files were dropped.
  return { ...s, docs: s.docs.map((d) => (d.isNew ? { ...d, isNew: false } : d)) };
}

let state: AppState = load();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/**
 * Run when this tab's library is replaced (a sign-in or demo link, here or in another tab) or its student signs
 * out. What a tab keeps outside the store for the session (Drop page list, toast, drafts) is forgotten there.
 * A hook, so the store does not import those modules (they import the store).
 */
const libraryListeners = new Set<() => void>();
export function onLibraryChange(l: () => void): () => void {
  libraryListeners.add(l);
  return () => libraryListeners.delete(l);
}

/** Tell the library listeners when `next` is another library, or the same one without its student. */
function libraryChanged(prev: AppState, next: AppState) {
  if (prev.libraryId !== next.libraryId || (!!prev.account && !next.account)) libraryListeners.forEach((l) => l());
}

/**
 * Adopt what is stored now if another tab changed it since this tab last wrote or read it.
 * Reads the current value, not a storage event's snapshot, which can be older when two tabs write at once.
 * The "· new" highlights are this tab's own: they are kept, and another tab's are not taken over.
 */
function syncFromStorage(): boolean {
  const raw = readStored();
  if (raw === lastRaw || raw === null) return false;
  lastRaw = raw;
  const prev = state;
  const next = parse(raw);
  // Another tab started a new library (a sign-in): nothing from the previous one carries over.
  const sameLibrary = next.libraryId === state.libraryId;
  const mine = new Set(sameLibrary ? state.docs.filter((d) => d.isNew).map((d) => d.id) : []);
  state = { ...next, docs: next.docs.map((d) => (!!d.isNew === mine.has(d.id) ? d : { ...d, isNew: mine.has(d.id) })) };
  const now = Date.now();
  pending = sameLibrary ? pending.filter((p) => now - p.at < REPLAY_FOR) : [];
  const included = newestOwnSave(next);
  const missing = pending.filter((p) => p.seq > included);
  if (missing.length) {
    // Another tab saved at the same moment, over these changes: make them again on the stored library.
    // They keep their numbers: any later save of this tab includes them, so `seen` still tells.
    state = stamp(missing.reduce((s, p) => p.fn(s), state));
    persist();
  }
  libraryChanged(prev, state);
  return true;
}

// Another tab changed the library: adopt it, so this tab never writes an older copy back over it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || e.storageArea !== localStorage) return;
    if (syncFromStorage()) notify();
  });
}

function persist() {
  try {
    const raw = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, raw);
    lastRaw = raw;
  } catch {
    // Storage full or blocked: the session keeps working in memory.
  }
}

export function getState(): AppState {
  return state;
}

/**
 * Change the state and save it. An updater function runs on the latest stored library, so a change
 * another tab saved a moment ago (before its storage event arrived here) is not written over.
 */
export function setState(next: AppState | ((s: AppState) => AppState)) {
  if (typeof next === 'function') {
    const library = state.libraryId;
    if (syncFromStorage() && state.libraryId !== library) {
      // Another tab has just started a new library: this change was meant for the previous one.
      notify();
      return;
    }
    const prev = state;
    state = stamp(next(state));
    const now = Date.now();
    pending = pending.filter((p) => now - p.at < REPLAY_FOR);
    pending.push({ seq, at: now, fn: next });
    persist();
    libraryChanged(prev, state);
  } else {
    // A whole new library replaces whatever this tab was still waiting to confirm.
    const prev = state;
    state = stamp(next);
    pending = [];
    persist();
    libraryChanged(prev, state);
  }
  notify();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/**
 * Subscribe to a slice. The selector result is cached per state object, so
 * selectors may build new arrays (filter/map) without render loops.
 */
export function useStore<T>(select: (s: AppState) => T): T {
  const ref = useRef<{ s: AppState; v: T } | null>(null);
  const get = () => {
    if (!ref.current || ref.current.s !== state) ref.current = { s: state, v: select(state) };
    return ref.current.v;
  };
  return useSyncExternalStore(subscribe, get, get);
}

// ---------- derived helpers ----------

export function today(s: AppState = state): string {
  return s.settings.demoToday ?? todayISO();
}

// The real date changes at midnight without any write to the store: tell the screens that show "today".
const dayListeners = new Set<() => void>();
let dayTimer: number | undefined;
let knownDay = '';

function checkDay() {
  const d = todayISO();
  if (d === knownDay) return;
  knownDay = d;
  dayListeners.forEach((l) => l());
}

function armMidnight() {
  window.clearTimeout(dayTimer);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  dayTimer = window.setTimeout(() => {
    checkDay();
    armMidnight();
  }, next.getTime() - now.getTime());
}

function subscribeToday(l: () => void) {
  if (!dayListeners.size) {
    knownDay = todayISO();
    armMidnight();
    // Timers stall while the computer sleeps: check again when the tab is looked at.
    document.addEventListener('visibilitychange', checkDay);
    window.addEventListener('focus', checkDay);
  }
  dayListeners.add(l);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    dayListeners.delete(l);
    if (dayListeners.size) return;
    window.clearTimeout(dayTimer);
    document.removeEventListener('visibilitychange', checkDay);
    window.removeEventListener('focus', checkDay);
  };
}

const getToday = () => today();

/** Today's date (ISO), the demo date in demo scenarios. Updates at midnight. */
export function useToday(): string {
  return useSyncExternalStore(subscribeToday, getToday, getToday);
}

export function activeModules(s: AppState): Module[] {
  return s.modules.filter((m) => !m.archived);
}

export function findModule(s: AppState, code: string | null | undefined): Module | undefined {
  if (!code) return undefined;
  return s.modules.find((m) => m.code === code);
}

export function moduleColor(s: AppState, code: string | null | undefined): string {
  return findModule(s, code)?.color ?? 'var(--color-text-muted)';
}

/** Documents that have a module (they appear on the dashboard, timeline and module pages). */
export function filedDocs(s: AppState): Doc[] {
  return s.docs.filter((d) => d.module);
}

/** Documents still waiting for a module. */
export function unsortedDocs(s: AppState): Doc[] {
  return s.docs.filter((d) => !d.module);
}

/** Auto-sorted documents the student has not confirmed yet. */
export function suggestedDocs(s: AppState): Doc[] {
  return s.docs.filter((d) => d.module && !d.confirmed);
}

export function docById(s: AppState, id: string | undefined): Doc | undefined {
  return id ? s.docs.find((d) => d.id === id) : undefined;
}

export function byAddedDesc(a: Doc, b: Doc): number {
  return b.addedAt - a.addedAt || b.date.localeCompare(a.date);
}

/** Last opened first (then never opened, newest added first). */
export function byRecentlyOpened(a: Doc, b: Doc): number {
  return (
    (b.lastOpenedTs ?? 0) - (a.lastOpenedTs ?? 0) ||
    (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? '') ||
    b.addedAt - a.addedAt
  );
}

/** A patch from the student. Setting a new date by hand stops it following its semester week. */
function patchDoc(d: Doc, patch: Partial<Doc>): Doc {
  const next = { ...d, ...patch };
  if (patch.date !== undefined && patch.date !== d.date && !('dateWeek' in patch)) delete next.dateWeek;
  return next;
}

/**
 * The owl's reason names the module it chose ("so it went to MATH (…).", "so it went to MATH.", "Dropped straight
 * into MATH"); after a code rename it names the new code. What it says about the file itself ("the file name
 * starts with MATH") stays true and stays.
 */
function renameInReason(reason: string, from: string, to: string): string {
  const code = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The whole code only: renaming PRG leaves "went to PRG1" alone.
  return reason.replace(new RegExp(`(so it went to |Dropped straight into )${code}(?![\\p{L}\\p{N}_])`, 'u'), (_, lead: string) => lead + to);
}

export function uid(prefix = 'd'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------- actions ----------

export const actions = {
  completeSetup(settings: Partial<Settings>, modules: Module[]) {
    setState((s) => ({ ...s, onboarded: true, settings: { ...s.settings, ...settings }, modules }));
  },

  updateSettings(patch: Partial<Settings>) {
    setState((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  },

  addModule(m: Module) {
    setState((s) => ({ ...s, modules: [...s.modules, m] }));
  },

  /** Update a module. Renaming the code moves its documents along, and the owl's guesses and reasons with them. */
  updateModule(code: string, patch: Partial<Module>) {
    setState((s) => {
      const nextCode = patch.code ?? code;
      const rename = (d: Doc): Doc => {
        const guessed = d.guesses.some((g) => g.code === code);
        if (d.module !== code && !guessed) return d;
        return {
          ...d,
          ...(d.module === code ? { module: nextCode, reason: renameInReason(d.reason, code, nextCode) } : {}),
          ...(guessed ? { guesses: d.guesses.map((g) => (g.code === code ? { ...g, code: nextCode } : g)) } : {}),
        };
      };
      return {
        ...s,
        modules: s.modules.map((m) => (m.code === code ? { ...m, ...patch } : m)),
        docs: nextCode === code ? s.docs : s.docs.map(rename),
      };
    });
    // A new code is a new folder name: move the module's files along in the library folder.
    if (patch.code && patch.code !== code) for (const d of state.docs.filter((x) => x.module === patch.code)) void writeToLibrary(d);
  },

  archiveModule(code: string, archived = true) {
    setState((s) => ({ ...s, modules: s.modules.map((m) => (m.code === code ? { ...m, archived } : m)) }));
  },

  addDocs(docs: Doc[]) {
    setState((s) => ({ ...s, docs: [...docs, ...s.docs] }));
  },

  updateDoc(id: string, patch: Partial<Doc>) {
    setState((s) => ({ ...s, docs: s.docs.map((d) => (d.id === id ? patchDoc(d, patch) : d)) }));
  },

  confirmDoc(id: string, patch: Partial<Doc> = {}) {
    actions.updateDoc(id, { ...patch, confirmed: true });
  },

  confirmAll(patches: Record<string, Partial<Doc>> = {}) {
    setState((s) => ({
      ...s,
      docs: s.docs.map((d) => (d.module && !d.confirmed ? patchDoc(d, { ...(patches[d.id] ?? {}), confirmed: true }) : d)),
    }));
  },

  async deleteDoc(id: string) {
    setState((s) => ({ ...s, docs: s.docs.filter((d) => d.id !== id) }));
    await removeFromLibrary(id);
    try {
      await deleteDocData(id);
    } catch {
      // nothing stored for demo documents
    }
  },

  addNote(docId: string, note: Omit<Note, 'id' | 'createdAt'>) {
    const n: Note = { ...note, id: uid('n'), createdAt: today() };
    setState((s) => ({ ...s, docs: s.docs.map((d) => (d.id === docId ? { ...d, notes: [...d.notes, n] } : d)) }));
    return n;
  },

  updateNote(docId: string, noteId: string, text: string) {
    setState((s) => ({
      ...s,
      docs: s.docs.map((d) => (d.id === docId ? { ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, text } : n)) } : d)),
    }));
  },

  deleteNote(docId: string, noteId: string) {
    setState((s) => ({
      ...s,
      docs: s.docs.map((d) => (d.id === docId ? { ...d, notes: d.notes.filter((n) => n.id !== noteId) } : d)),
    }));
  },

  markOpened(id: string) {
    actions.updateDoc(id, { lastOpenedAt: today(), lastOpenedTs: Date.now() });
  },

  /**
   * Set the semester start. Documents dated by their week number ("W09") move to that week of the
   * corrected semester, as if they were dropped now. Returns how many moved.
   */
  setSemesterStart(semesterStart: string): number {
    const moved: Doc[] = [];
    setState((s) => {
      moved.length = 0;
      const docs = s.docs.map((d) => {
        if (!d.dateWeek) return d;
        // Same rule as the sorter: a file from the week it was dropped in keeps its drop day.
        const date = semesterWeek(d.droppedAt, semesterStart) === d.dateWeek ? d.droppedAt : weekStart(d.dateWeek, semesterStart);
        if (date === d.date) return d;
        const next = { ...d, date };
        moved.push(next);
        return next;
      });
      return { ...s, settings: { ...s.settings, semesterStart }, docs };
    });
    // The library folder sorts by date too: move those files, one after the other (they share one path index).
    const toFolder = state.settings.unplaceable === 'folder';
    void moved
      .filter((d) => d.module || toFolder)
      .reduce<Promise<unknown>>((p, d) => p.then(() => writeToLibrary(d)), Promise.resolve());
    return moved.length;
  },

  clearNewFlags() {
    if (!state.docs.some((d) => d.isNew)) return;
    setState((s) => ({ ...s, docs: s.docs.map((d) => (d.isNew ? { ...d, isNew: false } : d)) }));
  },

};
