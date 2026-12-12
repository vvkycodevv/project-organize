import type { MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { entryIndex, openedFrom } from '../../lib/historyTrail';
import { docById, findModule, useAppState } from '../../state/store';
import type { AppState } from '../../state/types';

/**
 * The name of the screen at a path, as its own title says it ("Timeline", "ITPRB", a document's title),
 * or null for a screen a document is never opened from.
 */
export function screenName(path: string, s: AppState): string | null {
  const [, a = '', b = '', c = ''] = path.split('?')[0].split('/');
  const decode = (v: string) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  switch (a.toLowerCase()) {
    case 'dashboard':
      return 'Dashboard';
    case 'timeline':
      return 'Timeline';
    case 'search':
      return 'Search';
    case 'review':
      return 'Sort Review';
    case 'drop':
      return 'Drop documents';
    case 'settings':
      return 'Settings';
    case 'modules':
      return b ? (findModule(s, decode(b))?.code ?? decode(b)) : null;
    case 'doc': {
      const doc = docById(s, decode(b));
      if (!doc) return null;
      return c.toLowerCase() === 'details' ? 'details' : doc.title;
    }
    default:
      return null;
  }
}

/** A plain click (not one that opens a new tab or window). */
const plainClick = (e: MouseEvent<HTMLAnchorElement>) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
const pathOf = (to: string) => to.split('?')[0].replace(/\/+$/, '');

/**
 * For a link up the path (a module, the document): when it leads to the screen this one was opened from,
 * go back to it instead of adding the same screen again, so it comes back as it was left and Back
 * afterwards still leads where it led before.
 */
export function useBackIfFrom() {
  const navigate = useNavigate();
  const { key } = useLocation();
  return (to: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!plainClick(e) || (entryIndex() ?? 0) === 0) return;
    const from = openedFrom(key);
    if (!from || pathOf(from) !== pathOf(to)) return;
    e.preventDefault();
    navigate(-1);
  };
}

export type Back = {
  /** "Back to Timeline"; just "Back" when the screen before is not known. */
  label: string;
  /** Where Back leads, for the link's address (middle click, a new tab). */
  to: string;
  /** Goes back in the history, so the screen before comes back as it was left (week, search, scroll). */
  onClick: (e: MouseEvent<HTMLAnchorElement>) => void;
};

/**
 * Back to the screen this one was opened from: history back when the app has an entry before this one,
 * else `fallback` (the dashboard, for a document opened straight from an address or in a new tab).
 */
export function useBack(fallback = '/dashboard'): Back {
  const navigate = useNavigate();
  const { key } = useLocation();
  const s = useAppState();
  // The router keeps the entry's position in history.state, already up to date while the screen renders.
  const idx = entryIndex() ?? 0;
  const from = idx > 0 ? openedFrom(key) : null;
  const target = idx > 0 ? from : fallback;
  const name = target ? screenName(target, s) : null;
  return {
    label: name ? `Back to ${name}` : 'Back',
    to: target ?? fallback,
    onClick: (e) => {
      // A new tab or window (Ctrl, Shift, middle click) opens the link's address as usual.
      if (!plainClick(e)) return;
      e.preventDefault();
      if ((entryIndex() ?? 0) > 0) navigate(-1);
      // Nothing before this screen in the app: the fallback takes its place, as Back would leave it behind
      // (so Back from a document's details, opened on their own, never comes back to the details).
      else navigate(fallback, { replace: true });
    },
  };
}
