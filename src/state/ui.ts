/** Session-only UI state shared across screens (not persisted). */
import { useEffect, useSyncExternalStore } from 'react';
import type { OwlMood } from '../components/Owl/Owl';

export interface Toast {
  id: number;
  text: string;
  actionLabel?: string;
  actionTo?: string;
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
export function setUi(patch: Partial<UiState> | ((st: UiState) => Partial<UiState>)) {
  const p = typeof patch === 'function' ? patch(s) : patch;
  s = { ...s, ...p };
  listeners.forEach((l) => l());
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
export function showToast(t: Omit<Toast, 'id'>, ms = 9000) {
  window.clearTimeout(toastTimer);
  toastMs = ms;
  setUi({ toast: { ...t, id: ++toastId } });
  toastTimer = window.setTimeout(() => setUi({ toast: null }), ms);
}
export function hideToast() {
  window.clearTimeout(toastTimer);
  setUi({ toast: null });
}
/** Hover or keyboard focus keeps the toast open; leaving restarts the countdown. */
export function pauseToast() {
  window.clearTimeout(toastTimer);
}
export function resumeToast() {
  window.clearTimeout(toastTimer);
  if (s.toast) toastTimer = window.setTimeout(() => setUi({ toast: null }), Math.min(toastMs, 4000));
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
