/**
 * App state: a tiny external store persisted to localStorage.
 * File bytes and extracted text live in IndexedDB (see lib/fileStore.ts).
 */
import { useRef, useSyncExternalStore } from 'react';
import type { AppState, Doc, Module, Note, Settings } from './types';
import { todayISO } from '../lib/dates';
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
  appearance: 'dark',
  libraryLabel: 'Browser storage on this computer',
};

export function emptyState(): AppState {
  return { version: 1, onboarded: false, settings: { ...DEFAULT_SETTINGS }, modules: [], docs: [] };
}

function load(): AppState {
  try {
    return parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return emptyState();
  }
}

function parse(raw: string | null): AppState {
  try {
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as AppState;
    if (parsed.version !== 1) return emptyState();
    return {
      ...parsed,
      account: hasSession() ? parsed.account : undefined,
      settings: { ...DEFAULT_SETTINGS, ...parsed.settings },
      // "· new" highlights only last for the session in which the files were dropped
      docs: parsed.docs.map((d) => (d.isNew ? { ...d, isNew: false } : d)),
    };
  } catch {
    return emptyState();
  }
}

let state: AppState = load();
const listeners = new Set<() => void>();

// Another tab changed the library: adopt it, so this tab never writes an older copy back over it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || e.storageArea !== localStorage) return;
    const next = parse(e.newValue);
    state = { ...next, account: hasSession() ? next.account : undefined };
    listeners.forEach((l) => l());
  });
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the session keeps working in memory.
  }
}

export function getState(): AppState {
  return state;
}

export function setState(next: AppState | ((s: AppState) => AppState)) {
  state = typeof next === 'function' ? next(state) : next;
  persist();
  listeners.forEach((l) => l());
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

export function useToday(): string {
  return useStore((s) => s.settings.demoToday ?? todayISO());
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

export function byDateDesc(a: Doc, b: Doc): number {
  return b.date.localeCompare(a.date) || b.addedAt - a.addedAt || a.title.localeCompare(b.title);
}

export function byAddedDesc(a: Doc, b: Doc): number {
  return b.addedAt - a.addedAt || b.date.localeCompare(a.date);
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

  setModules(modules: Module[]) {
    setState((s) => ({ ...s, modules }));
  },

  addModule(m: Module) {
    setState((s) => ({ ...s, modules: [...s.modules, m] }));
  },

  /** Update a module. Renaming the code moves its documents along. */
  updateModule(code: string, patch: Partial<Module>) {
    setState((s) => {
      const nextCode = patch.code ?? code;
      return {
        ...s,
        modules: s.modules.map((m) => (m.code === code ? { ...m, ...patch } : m)),
        docs: nextCode === code ? s.docs : s.docs.map((d) => (d.module === code ? { ...d, module: nextCode } : d)),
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
    setState((s) => ({ ...s, docs: s.docs.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  },

  confirmDoc(id: string, patch: Partial<Doc> = {}) {
    actions.updateDoc(id, { ...patch, confirmed: true });
  },

  confirmAll(patches: Record<string, Partial<Doc>> = {}) {
    setState((s) => ({
      ...s,
      docs: s.docs.map((d) => (d.module && !d.confirmed ? { ...d, ...(patches[d.id] ?? {}), confirmed: true } : d)),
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
    actions.updateDoc(id, { lastOpenedAt: today() });
  },

  clearNewFlags() {
    if (!state.docs.some((d) => d.isNew)) return;
    setState((s) => ({ ...s, docs: s.docs.map((d) => (d.isNew ? { ...d, isNew: false } : d)) }));
  },

};
