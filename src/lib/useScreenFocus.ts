import { useEffect, type RefObject } from 'react';
import { APP_NAME } from '../config';

/** The last route a screen announced. Shared by the shell and the full-screen pages. */
let lastPath: string | null = null;

/**
 * After a route change, move focus to the new screen so keyboard and screen-reader users land
 * on it. Nothing moves on the first load, and React's StrictMode double run is a no-op because
 * the second run sees the same path. A screen that already put focus somewhere inside itself
 * (Search's field with autoFocus, which React applies before this effect runs) keeps it.
 */
export function useRouteFocus(pathname: string, target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const prev = lastPath;
    lastPath = pathname;
    if (prev === null || prev === pathname) return;
    const el = target.current;
    const active = document.activeElement;
    if (el && active && active !== el && active !== document.body && el.contains(active)) return;
    el?.focus({ preventScroll: true });
  }, [pathname, target]);
}

/** Window title in the form "Screen · App name". */
export function useScreenTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
