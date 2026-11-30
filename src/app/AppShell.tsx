import { useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { TopBar, type TopBarCurrent } from '../components/TopBar';
import { APP_NAME } from '../config';
import { actions, docById, findModule, getState, useStore } from '../state/store';
import { clearOwlOverride, hideToast, pauseToast, resumeToast, useUi, type Toast } from '../state/ui';
import { CornerOwl } from './CornerOwl';
import { DropOverlay } from './DropOverlay';
import { useRouteFocus } from '../lib/useScreenFocus';
import './AppShell.css';
import { Icon } from '../components/Icon';

function currentFor(path: string): TopBarCurrent {
  if (path.startsWith('/dashboard')) return 'dashboard';
  if (path.startsWith('/timeline')) return 'timeline';
  if (path.startsWith('/settings')) return 'settings';
  return 'none';
}

/** Dashboard and Timeline share one page so switching tabs slides instead of reloading. */
function pageKey(path: string): string {
  if (path.startsWith('/dashboard') || path.startsWith('/timeline')) return 'main';
  if (path.startsWith('/doc/')) return `doc-${path.split('/')[2]}`;
  return path;
}

/** Window title per screen, so screen readers and the tab strip say where you are. */
function titleFor(path: string): string {
  const s = getState();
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

export function AppShell() {
  const onboarded = useStore((s) => s.onboarded);
  const signedIn = useStore((s) => !!s.account);
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useRouteFocus(pathname, mainRef);
  // The page dissolve explains a change of screen, so the first screen after a load appears at once.
  const [firstPage] = useState(() => pageKey(pathname));
  const [navigated, setNavigated] = useState(false);
  if (!navigated && pageKey(pathname) !== firstPage) setNavigated(true);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    document.title = titleFor(pathname);
    clearOwlOverride();
    // New-file highlights (2.5c) end once the student leaves the main views and the drop flow.
    if (!/^\/(dashboard|timeline|review|drop)(\/|$)/.test(pathname)) actions.clearNewFlags();
  }, [pathname]);

  if (!signedIn) return <Navigate to="/" replace />;
  if (!onboarded) return <Navigate to="/setup" replace />;

  return (
    <div className="shell">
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
      <TopBar current={currentFor(pathname)} />
      <main id="main" ref={mainRef} className="shell__main" tabIndex={-1}>
        <div key={pageKey(pathname)} className={`page-dissolve${navigated ? ' page-dissolve--in' : ''}`}>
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

/** The live region stays mounted so screen readers announce each new toast. */
function ToastHost() {
  const { toast: current } = useUi();
  const navigate = useNavigate();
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
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div
          className={`toast${isLeaving ? ' toast--leaving' : ''}`}
          key={toast.id}
          inert={isLeaving}
          onPointerEnter={pauseToast}
          onPointerLeave={resumeToast}
          onFocus={pauseToast}
          onBlur={resumeToast}
        >
          <span className="toast__text">{toast.text}</span>
          {toast.actionLabel && toast.actionTo && (
            <button
              type="button"
              className="toast__action"
              onClick={() => {
                hideToast();
                navigate(toast.actionTo!);
              }}
            >
              {toast.actionLabel}
            </button>
          )}
          <button type="button" className="toast__close" aria-label="Dismiss" onClick={hideToast}>
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
