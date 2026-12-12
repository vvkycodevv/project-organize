/** Session-only UI state shared across screens (not persisted). */
import { useEffect, useSyncExternalStore } from 'react';
import type { OwlMood } from '../components/Owl/Owl';

export interface Toast {
  id: number;
  text: string;
  actionLabel?: string;
  /** The action opens this screen… */
  actionTo?: string;
  /** Navigation state for the action (the Timeline opens on `{ week }`). */
  actionState?: unknown;
  /** …or runs this instead (Undo). */
  onAction?: () => void;
  /**
   * Runs once when the toast goes without its action used: dismissed, timed out, replaced by another toast, closed
   * because the student left the screen or the page, or the library was replaced. Ends what the action could undo.
   */
  onExpire?: () => void;
  /** No countdown: stays until used, dismissed, replaced or the student leaves the screen. */
  sticky?: boolean;
}

/** A toast's action button: one that opens a screen or one that runs a callback. */
export function hasToastAction(t: Pick<Toast, 'actionLabel' | 'actionTo' | 'onAction'>): boolean {
  return !!t.actionLabel && (!!t.actionTo || !!t.onAction);
}

export type OverlayPhase = 'none' | 'hungry' | 'eating';

interface UiState {
  /** 'all' or a module code; shared by Dashboard and Timeline like the prototype's filter variables. */
  moduleFilter: string;
  /** Corner owl as configured by the current screen. */
  owl: { mood: OwlMood; message: string | null; hidden?: boolean };
  /** Temporary owl state after a drop ("Yum. All sorted."). */
  owlOverride: { mood: OwlMood; message: string | null } | null;
  toast: Toast | null;
  overlay: OverlayPhase;
  overlayKinds: string[];
}

let s: UiState = {
  moduleFilter: 'all',
  owl: { mood: 'idle', message: 'Drop files on me' },
  owlOverride: null,
  toast: null,
  overlay: 'none',
  overlayKinds: [],
};
const listeners = new Set<() => void>();
/** The toast whose action was used: it does not expire when it goes. */
let usedToast = 0;
export function setUi(patch: Partial<UiState> | ((st: UiState) => Partial<UiState>)) {
  const p = typeof patch === 'function' ? patch(s) : patch;
  const before = s.toast;
  s = { ...s, ...p };
  listeners.forEach((l) => l());
  // However a toast goes (hidden, timed out, replaced), what its action could undo ends with it.
  if (before && before.id !== s.toast?.id && before.id !== usedToast) before.onExpire?.();
}
export function getUi() {
  return s;
}
export function useUi(): UiState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => s,
    () => s,
  );
}

/** Screens declare what the corner owl says and how it feels. */
export function useCornerOwl(mood: OwlMood, message: string | null, hidden = false) {
  useEffect(() => {
    setUi({ owl: { mood, message, hidden } });
  }, [mood, message, hidden]);
}

let toastId = 0;
let toastTimer: number | undefined;
let toastMs = 9000;
const startToastTimer = (ms: number) => {
  if (Number.isFinite(ms)) toastTimer = window.setTimeout(() => setUi({ toast: null }), ms);
};
/**
 * Show a toast. A plain message closes after `ms`. A toast with an action has no countdown, so
 * keyboard and screen-reader users can reach it (F8) without racing a timer; the shell closes it
 * when the student moves to another screen.
 */
export function showToast(t: Omit<Toast, 'id' | 'sticky'>, ms = hasToastAction(t) ? Infinity : 9000) {
  window.clearTimeout(toastTimer);
  toastMs = ms;
  setUi({ toast: { ...t, id: ++toastId, sticky: !Number.isFinite(ms) } });
  startToastTimer(ms);
}
/**
 * A drop with nothing to sort in it. The drop held files (the handlers check that first), so they were
 * folders that are empty or hold only hidden files. Decided from the files read during the drop: the
 * browser empties the drop's data once the event is over.
 */
export function emptyFolderDropped() {
  showToast({ text: 'Nothing to sort in that folder' });
}
/** Close the toast. `used`: its action was used, so it does not expire (see Toast.onExpire). */
export function hideToast(used = false) {
  window.clearTimeout(toastTimer);
  if (used && s.toast) usedToast = s.toast.id;
  setUi({ toast: null });
}

// A page that is closed or put away (back-forward cache) ends the toast's undo, so nothing waits on a page that may not come back.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (s.toast?.onExpire) hideToast();
  });
}
/** Hover or keyboard focus keeps the toast open; leaving restarts the countdown. */
export function pauseToast() {
  window.clearTimeout(toastTimer);
}
export function resumeToast() {
  window.clearTimeout(toastTimer);
  if (s.toast && !s.toast.sticky) startToastTimer(Math.min(toastMs, 4000));
}

/** The owl asking for help with files that still need a module: "this one" for one file, "these" for more. */
export function owlNotSure(waiting: number): string {
  return waiting === 1 ? 'Not sure where this one goes.\nHelp me out?' : 'Not sure where these go.\nHelp me out?';
}

let overrideTimer: number | undefined;
export function overrideOwl(mood: OwlMood, message: string | null, ms = 5200) {
  window.clearTimeout(overrideTimer);
  setUi({ owlOverride: { mood, message } });
  overrideTimer = window.setTimeout(() => setUi({ owlOverride: null }), ms);
}
export function clearOwlOverride() {
  window.clearTimeout(overrideTimer);
  if (s.owlOverride) setUi({ owlOverride: null });
}
