/**
 * Where each history entry of this tab was opened from, so a screen can name the screen its Back goes to
 * ("Back to Timeline"). The router tells us every change of entry: a new entry remembers the entry it was
 * opened from, a replaced entry keeps that (and the entries opened from it follow the new one), and Back or
 * Forward only moves between entries already known.
 *
 * Kept in sessionStorage (this tab, survives a reload; a duplicated tab gets a copy, as it gets the history).
 * An entry opened straight from the address bar or in a new tab has nothing before it in the app: the
 * screen then offers its own way out (the dashboard).
 */
import type { Location, NavigationType } from 'react-router';

type RouterLike = {
  state: { location: Location; historyAction: NavigationType };
  subscribe: (fn: (state: { location: Location; historyAction: NavigationType }) => void) => () => void;
};

/** An entry: the screen it shows (path and query) and the id of the entry it was opened from. */
type Entry = { path: string; from: string | null };

const KEY = 'nameless:history-trail';
/** Enough for any Back a student will press; the oldest entries are forgotten first. */
const LIMIT = 200;

let entries: Map<string, Entry> | null = null;
/** The entry on screen, as last seen. */
let current: string | null = null;

function load(): Map<string, Entry> {
  if (!entries) {
    entries = new Map();
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
      if (Array.isArray(saved)) {
        for (const e of saved) {
          if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string' && (typeof e[2] === 'string' || e[2] === null)) {
            entries.set(e[0], { path: e[1], from: e[2] });
          }
        }
      }
    } catch {
      // storage blocked or a broken value: start afresh
    }
  }
  return entries;
}

function save(map: Map<string, Entry>) {
  while (map.size > LIMIT) map.delete(map.keys().next().value!);
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...map].map(([id, e]) => [id, e.path, e.from])));
  } catch {
    // Kept in memory for this visit.
  }
}

/** The router's position of the entry on screen: 0 for the first entry of the app in this tab, null when unknown. */
export function entryIndex(): number | null {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}

/**
 * A stable id for the entry on screen. The router gives each entry it makes a key; the first entry of a load
 * and an address typed into the address bar have none ("default"), so those are told apart by position.
 */
function entryId(key: string): string {
  if (key !== 'default') return key;
  const idx = entryIndex();
  return `default:${idx ?? 'typed'}`;
}

function record(location: Location, action: NavigationType) {
  const map = load();
  const id = entryId(location.key);
  const path = location.pathname + location.search;
  const known = map.get(id);
  if (id === current) {
    // The same entry again (a second report of one change): only the screen can have changed.
    if (known && known.path !== path) map.set(id, { ...known, path });
  } else if (action === 'PUSH') {
    map.delete(id);
    map.set(id, { path, from: current });
  } else if (action === 'REPLACE') {
    // Same place in the history, new id: it keeps where it was opened from, and the entries
    // opened from it (still ahead in the history, for Forward) now come from the new one.
    const before = current ? map.get(current) : undefined;
    map.set(id, { path, from: before?.from ?? known?.from ?? null });
    if (current) {
      for (const [k, e] of map) if (e.from === current) map.set(k, { ...e, from: id });
      map.delete(current);
    }
  } else {
    // Back, Forward, a reload or the first load: the entry keeps where it was opened from.
    map.set(id, { path, from: known?.from ?? null });
  }
  current = id;
  save(map);
}

/** Start following the router's history (once, where the router is made). */
export function trackHistory(router: RouterLike) {
  record(router.state.location, router.state.historyAction);
  router.subscribe((s) => record(s.location, s.historyAction));
}

/**
 * The screen (path and query) the entry with this router key was opened from: where history Back goes.
 * Null when the app has nothing before it, or it is not known.
 */
export function openedFrom(key: string): string | null {
  const map = load();
  const from = map.get(entryId(key))?.from;
  return (from && map.get(from)?.path) ?? null;
}
