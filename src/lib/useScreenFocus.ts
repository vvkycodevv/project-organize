import { useEffect, type RefObject } from 'react';
import { APP_NAME } from '../config';

/** The last route a screen announced. Shared by the shell and the full-screen pages. */
let lastPath: string | null = null;

/**
 * Mark the element a screen wants focused when you arrive on it (Search's field), instead of
 * the screen itself: `<input {...ROUTE_FOCUS} />`.
 */
export const ROUTE_FOCUS = { 'data-route-focus': '' } as const;

/** The screen's own focus target, if it names one and it is live (not in a hidden, inert panel). */
function routeFocusTarget(root: HTMLElement): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>('[data-route-focus]')) {
    if (!el.closest('[inert], [aria-hidden="true"]')) return el;
  }
  return null;
}

/**
 * After a route change, move focus to the new screen so keyboard and screen-reader users land
 * on it. Nothing moves on the first load, and React's StrictMode double run is a no-op because
 * the second run sees the same path.
 *
 * Focus always moves, even when the link you used is still on the page (Dashboard and Timeline
 * share one page, and the panel you left turns inert), so the change of screen is announced.
 * A screen that marks a field with ROUTE_FOCUS gets focus there instead of on the screen.
 */
export function useRouteFocus(pathname: string, target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const prev = lastPath;
    lastPath = pathname;
    if (prev === null || prev === pathname) return;
    const el = target.current;
    if (!el) return;
    (routeFocusTarget(el) ?? el).focus({ preventScroll: true });
  }, [pathname, target]);
}

/** Window title in the form "Screen · App name". */
export function useScreenTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
