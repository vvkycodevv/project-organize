import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { TopBar, type TopBarCurrent } from '../components/TopBar';
import { APP_NAME } from '../config';
import { actions, docById, findModule, useAppState, useStore } from '../state/store';
import type { AppState } from '../state/types';
import { clearOwlOverride, hasToastAction, hideToast, pauseToast, resumeToast, useUi, type Toast } from '../state/ui';
import { CornerOwl } from './CornerOwl';
import { DropOverlay } from './DropOverlay';
import { useRouteFocus } from '../lib/useScreenFocus';
import './AppShell.css';
import { Icon } from '../components/Icon';

/**
 * The router matches paths in any case ("#/Timeline" opens the Timeline). The shell's own checks, and the
 * address bar, use the routes' lower-case spelling. Module codes and document ids stay as typed (they are data).
 */
function canonicalPath(path: string): string {
  const parts = path.split('/');
  parts[1] = parts[1].toLowerCase();
  // "/doc/:id/details", also with the trailing slash the router accepts ("/doc/:id/Details/").
  if (parts[1] === 'doc' && parts.length >= 4) parts[3] = parts[3].toLowerCase();
  return parts.join('/');
}

function currentFor(path: string): TopBarCurrent {
  if (path.startsWith('/dashboard')) return 'dashboard';
  if (path.startsWith('/timeline')) return 'timeline';
  if (path.startsWith('/settings')) return 'settings';
  if (path.startsWith('/search')) return 'search';
  return 'none';
}

/** Dashboard and Timeline share one page so switching tabs slides instead of reloading. */
function pageKey(path: string): string {
  if (path.startsWith('/dashboard') || path.startsWith('/timeline')) return 'main';
  if (path.startsWith('/doc/')) return `doc-${path.split('/')[2]}`;
  return path;
}

/** Window title per screen, so screen readers and the tab strip say where you are. */
function titleFor(path: string, s: AppState): string {
  const [, a, b, c] = path.split('/');
  let t = '';
  if (a === 'dashboard') t = 'Dashboard';
  else if (a === 'timeline') t = 'Timeline';
  else if (a === 'drop') t = 'Drop documents';
  else if (a === 'review') t = 'Sort Review';
  else if (a === 'search') t = 'Search';
  else if (a === 'settings') t = 'Settings';
  else if (a === 'modules') t = findModule(s, b)?.code ?? 'Module';
  else if (a === 'doc') {
    const doc = docById(s, b);
    t = doc ? `${doc.title}${c === 'details' ? ' · Details' : ''}` : 'Document not found';
  }
  return t ? `${t} · ${APP_NAME}` : APP_NAME;
}

/** Keeps the window title in step with the screen and with the library (a rename or delete in another tab). */
function WindowTitle({ path }: { path: string }) {
  const title = titleFor(path, useAppState());
  useEffect(() => {
    document.title = title;
  }, [title]);
  return null;
}

export function AppShell() {
  const onboarded = useStore((s) => s.onboarded);
  const signedIn = useStore((s) => !!s.account);
  // A new library (a sign-in or demo link in another tab) is a new page, even on the same screen: an open
  // composer or Drop page list from the previous library does not stay.
  const library = useStore((s) => s.libraryId);
  const { pathname: typed, search, hash, state: routeState } = useLocation();
  const pathname = canonicalPath(typed);
  const mainRef = useRef<HTMLElement>(null);
  useRouteFocus(pathname, mainRef);
  // The page dissolve explains a change of screen, so the first screen after a load appears at once.
  const [firstPage] = useState(() => pageKey(pathname));
  const [navigated, setNavigated] = useState(false);
  if (!navigated && pageKey(pathname) !== firstPage) setNavigated(true);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    clearOwlOverride();
    // New-file highlights (2.5c) end once the student leaves the main views and the drop flow.
    if (!/^\/(dashboard|timeline|review|drop)(\/|$)/.test(pathname)) actions.clearNewFlags();
  }, [pathname]);

  if (!signedIn) return <Navigate to="/" replace />;
  if (!onboarded) return <Navigate to="/setup" replace />;

  return (
    <div className="shell">
      {/* The screen shows at once; only the address bar changes to the routes' spelling. */}
      {typed !== pathname && <Navigate to={{ pathname, search, hash }} state={routeState} replace />}
      <a
        href="#main"
        className="skip-link"
        onClick={(e) => {
          // A hash link would be read by the hash router as a route; move focus instead.
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      <WindowTitle path={pathname} />
      <TopBar current={currentFor(pathname)} />
      <main id="main" ref={mainRef} className="shell__main" tabIndex={-1}>
        <div key={`${library}:${pageKey(pathname)}`} className={`page-dissolve${navigated ? ' page-dissolve--in' : ''}`}>
          <Outlet />
        </div>
      </main>
      <CornerOwl />
      <ToastHost />
      <DropOverlay />
    </div>
  );
}

const TOAST_EXIT_MS = 160;
/** Moves keyboard focus to the toast from anywhere, as in common toast libraries (Radix uses F8). */
const TOAST_KEY = 'F8';
/** From AppShell.css: the toast's distance from the bottom edge. Lifted, it keeps this gap above the owl. */
const TOAST_BOTTOM = 48;
const OWL_GAP = 12;
/** A toast closer than this to the owl's speech bubble (with its shadow) counts as sitting on it. */
const BUBBLE_GAP = 8;

type Box = { left: number; top: number; right: number; bottom: number };
const meets = (a: Box, b: Box, gap = 0) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

/**
 * How the toast `el` makes room for the corner owl. The toast never moves while it shows (a jump can
 * put the page under the pointer): one that would cover the owl starts above it (`lift`, px from the
 * bottom), and the owl's speech bubble steps aside while the toast sits on it. Read from layout boxes,
 * so entrance animations and the compact owl's scale don't count.
 */
function owlRoom(el: HTMLElement): { lift: number | null; overBubble: boolean } {
  const owl = document.querySelector<HTMLElement>('.corner-owl');
  const ring = owl?.querySelector<HTMLElement>('.corner-owl__ring');
  if (!owl || !ring) return { lift: null, overBubble: false };
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const cs = getComputedStyle(owl);
  const ox = vw - parseFloat(cs.right) - owl.offsetWidth;
  const oy = vh - parseFloat(cs.bottom) - owl.offsetHeight;
  const boxOf = (e: HTMLElement): Box => ({ left: ox + e.offsetLeft, top: oy + e.offsetTop, right: ox + e.offsetLeft + e.offsetWidth, bottom: oy + e.offsetTop + e.offsetHeight });
  const ringBox = boxOf(ring);
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const across = { left: (vw - w) / 2, right: (vw + w) / 2 };
  const home = { ...across, top: vh - TOAST_BOTTOM - h, bottom: vh - TOAST_BOTTOM };
  const lift = meets(home, ringBox) ? vh - ringBox.top + OWL_GAP : null;
  const at = lift === null ? home : { ...across, top: vh - lift - h, bottom: vh - lift };
  // Hidden bubbles keep their room (visibility), so this answer holds while the bubble is hidden.
  const bubble = owl.querySelector<HTMLElement>('.corner-owl__bubble');
  return { lift, overBubble: !!bubble?.offsetWidth && meets(at, boxOf(bubble), BUBBLE_GAP) };
}

/** The live region stays mounted so screen readers announce each new toast. */
function ToastHost() {
  const { toast: current } = useUi();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const toastRef = useRef<HTMLDivElement>(null);
  // Where focus was before F8 moved it into the toast; it goes back there when the toast closes.
  const returnTo = useRef<HTMLElement | null>(null);

  // A toast without a countdown belongs to the screen it was shown on.
  const shownOn = useRef<{ id: number; path: string } | null>(null);
  useEffect(() => {
    if (!current) return;
    if (shownOn.current?.id !== current.id) shownOn.current = { id: current.id, path: pathname };
    else if (current.sticky && shownOn.current.path !== pathname) hideToast();
  }, [current, pathname]);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== TOAST_KEY || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const box = toastRef.current;
      const target = box?.querySelector<HTMLElement>('.toast__action') ?? box?.querySelector<HTMLElement>('.toast__close');
      if (!box || !target) return;
      e.preventDefault();
      if (!box.contains(document.activeElement)) returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      target.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current]);

  /**
   * Close the toast; focus inside it goes back to where it came from instead of dropping to the page.
   * `used`: closed by its action, so what the action could undo does not end (Toast.onExpire).
   */
  const close = (used = false) => {
    if (toastRef.current?.contains(document.activeElement)) {
      const back = returnTo.current;
      (back?.isConnected ? back : document.getElementById('main'))?.focus({ preventScroll: true });
    }
    returnTo.current = null;
    hideToast(used);
  };

  // Room for the corner owl: decided when the toast appears and again when the window or the owl changes.
  const [room, setRoom] = useState<{ id: number; lift: number | null; overBubble: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = toastRef.current;
    // No toast: the last answer stays, so a leaving toast fades out where it was.
    if (!current || !el) return;
    const id = current.id;
    const measure = () => {
      const r = owlRoom(el);
      setRoom((p) => (p?.id === id && p.lift === r.lift && p.overBubble === r.overBubble ? p : { id, ...r }));
    };
    measure();
    // The owl comes and goes with the screen; its bubble with what it says (and whether it is tucked away),
    // and the bubble changes size when its font arrives.
    const shell = el.closest('.shell');
    const ro = new ResizeObserver(measure);
    const mo = new MutationObserver(() => {
      watchOwl();
      measure();
    });
    const watchOwl = () => {
      const owl = shell?.querySelector(':scope > .corner-owl');
      if (!owl) return;
      mo.observe(owl, { childList: true, subtree: true, characterData: true });
      const bubble = owl.querySelector('.corner-owl__bubble');
      if (bubble) ro.observe(bubble);
    };
    if (shell) mo.observe(shell, { childList: true });
    ro.observe(el);
    watchOwl();
    window.addEventListener('resize', measure);
    return () => {
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [current]);

  // Keep the last toast on screen briefly after it is dismissed so it can fade out.
  const [leaving, setLeaving] = useState<Toast | null>(null);
  const lastRef = useRef<Toast | null>(null);
  useEffect(() => {
    const last = lastRef.current;
    lastRef.current = current;
    if (current || !last) return setLeaving(null);
    setLeaving(last);
    const t = window.setTimeout(() => setLeaving(null), TOAST_EXIT_MS);
    return () => window.clearTimeout(t);
  }, [current]);
  const toast = current ?? leaving;
  const isLeaving = !current && !!leaving;
  const withAction = !!toast && hasToastAction(toast);
  // A leaving toast fades out where it was.
  const lift = room && toast && room.id === toast.id ? room.lift : null;
  return (
    <div className="toast-region" role="status" aria-live="polite" data-over-bubble={current && room?.id === current.id && room.overBubble ? '' : undefined}>
      {toast && (
        <div
          ref={isLeaving ? undefined : toastRef}
          className={`toast${isLeaving ? ' toast--leaving' : ''}`}
          style={lift === null ? undefined : { bottom: lift }}
          key={toast.id}
          inert={isLeaving}
          onPointerEnter={pauseToast}
          onPointerLeave={resumeToast}
          onFocus={pauseToast}
          onBlur={resumeToast}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              close();
            }
          }}
        >
          <span className="toast__text">{toast.text}</span>
          {toast.sticky && <span className="visually-hidden"> Press {TOAST_KEY} to reach it.</span>}
          {withAction && (
            <button
              type="button"
              className="toast__action"
              aria-keyshortcuts={TOAST_KEY}
              onClick={() => {
                const { actionTo: to, actionState: state, onAction } = toast;
                close(true);
                // A callback (Undo) runs after the toast closed, so the screen can move focus where its work landed.
                if (onAction) onAction();
                else navigate(to!, { state });
              }}
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            className="toast__close"
            aria-label="Dismiss"
            aria-keyshortcuts={withAction ? undefined : TOAST_KEY}
            onClick={() => close()}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
