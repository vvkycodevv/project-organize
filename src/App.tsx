import { useEffect, useSyncExternalStore } from 'react';
import { createHashRouter, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
// The DOM build of RouterProvider honours navigate(..., { flushSync: true }).
import { RouterProvider } from 'react-router/dom';
import { loadScenario, type Scenario } from './state/demo';
import { setState } from './state/store';
import { markSession, newAccount, resetSession } from './state/account';
import { useScreenTitle } from './lib/useScreenFocus';
import { trackHistory } from './lib/historyTrail';
import { APP_NAME } from './config';
import { ButtonLink } from './components/Button';
import { AppShell } from './app/AppShell';
import { Auth } from './screens/Auth';
import { Setup } from './screens/Setup';
import { MainViews } from './screens/MainViews';
import { DropPage } from './screens/DropPage';
import { SortReview } from './screens/SortReview';
import { ModuleView } from './screens/ModuleView';
import { DocumentViewer } from './screens/DocumentViewer';
import { DocumentDetails } from './screens/DocumentDetails';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';
import { useStore } from './state/store';

/*
 * Screen map (Figma "2. Detailed Screens"):
 *   /                  2.0 Sign in / Create account (?mode=signup)
 *   /setup             2.2     /setup/modules  2.3
 *   /dashboard         2.4 / 2.5 / 2.5c        /timeline       2.8 / 2.8e
 *   /drop              2.6 / 2.6e              /review         2.7 / 2.7e
 *   /modules/:code     2.9 / 2.9e
 *   /doc/:id           2.10 (?panel=notes -> 2.11 / 2.11e)
 *   /doc/:id/details   2.13                    /search         2.12 / 2.12e
 *   /settings          2.14
 * 2.5a / 2.5b (drag over, eating) are an overlay available on every app screen.
 */
const router = createHashRouter([
  { path: '/', element: <Auth /> },
  { path: '/demo/:scenario', element: <DemoLink /> },
  { path: '/welcome', element: <Navigate to="/" replace /> },
  { path: '/setup', element: <Setup step={1} /> },
  { path: '/setup/modules', element: <Setup step={2} /> },
  {
    element: <AppShell />,
    children: [
      { path: '/dashboard', element: <MainViews view="dashboard" /> },
      { path: '/timeline', element: <MainViews view="timeline" /> },
      { path: '/drop', element: <DropPage /> },
      { path: '/review', element: <SortReview /> },
      { path: '/modules/:code', element: <ModuleView /> },
      { path: '/doc/:id', element: <DocumentViewer /> },
      { path: '/doc/:id/details', element: <DocumentDetails /> },
      { path: '/search', element: <Search /> },
      { path: '/settings', element: <Settings /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
// Where each history entry was opened from, so document screens can say where Back leads.
trackHistory(router);

const SCENARIOS: readonly Scenario[] = ['fresh', 'returning', 'empty'];

/**
 * A `to` screen inside the app ("/timeline", "/search?q=risk"), or null for anything else. The check is made
 * on the address the browser builds from it: that drops tabs and line breaks, reads "\" as "/" and removes
 * "/." segments, so "/\t/host" or "/.//host" would point at another site, which the router refuses with an error.
 */
function appRoute(to: string | null): string | null {
  if (!to || !to.startsWith('/') || /[\p{Cc}\\]/u.test(to)) return null;
  try {
    const base = new URL('http://app.invalid/');
    const url = new URL(to, base);
    return url.origin === base.origin && !url.pathname.startsWith('//') ? to : null;
  } catch {
    return null;
  }
}

/** Demo libraries load one after another, so a link left before its turn (React's StrictMode test run, a corrected link) loads nothing. */
let demoQueue: Promise<void> = Promise.resolve();

/**
 * Facilitator deep links for test sessions: #/demo/returning?to=/timeline loads a scenario
 * (fresh | returning | empty), signs in the demo student and opens the given screen.
 * Not linked from the app itself. An unknown scenario changes nothing and says so; correcting it
 * in the address bar loads the corrected one.
 */
function DemoLink() {
  const { scenario } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Any letter case, like the rest of the address ("#/demo/Returning").
  const name = scenario?.toLowerCase();
  const s = SCENARIOS.find((x) => x === name);
  const to = appRoute(params.get('to'));
  useEffect(() => {
    if (!s) return;
    let live = true;
    const job = demoQueue.then(async () => {
      if (!live) return;
      // The session first: another tab that reads the signed-in library must find it, or it shows Sign in.
      markSession();
      await loadScenario(s);
      // Once loaded, the library is signed in even if the link was left meanwhile, so it is never half set up.
      setState((st) => ({ ...st, account: newAccount(st.settings.userName, 'lena.meier@stud.hslu.ch') }));
      // Nothing from the previous tester stays: Drop page list, toast, filter, owl, overlay, drafts.
      resetSession();
      if (!live) return;
      const home = s === 'fresh' ? '/setup' : '/dashboard';
      try {
        await navigate(to ?? home, { replace: true });
      } catch {
        // The router refused the screen: open the scenario's usual start instead of a blank page.
        await navigate(home, { replace: true });
      }
    });
    // A failed load is reported, and the next link still gets its turn.
    demoQueue = job.catch((e: unknown) => console.error(e));
    return () => {
      live = false;
    };
  }, [s, to, navigate]);
  return s ? null : <UnknownDemo name={scenario ?? ''} />;
}

function UnknownDemo({ name }: { name: string }) {
  useScreenTitle('Unknown demo link');
  return (
    <main className="page docnf" style={{ minHeight: '100%' }}>
      <div className="empty-state docnf__box">
        <h1 className="empty-state__title">Unknown demo link</h1>
        <p className="empty-state__text">
          There is no demo called “{name}”. Use fresh, returning or empty, for example #/demo/returning. Nothing was changed.
        </p>
        <ButtonLink to="/" variant="secondary">
          Open {APP_NAME}
        </ButtonLink>
      </div>
    </main>
  );
}

const LIGHT_QUERY = '(prefers-color-scheme: light)';
const subscribeScheme = (l: () => void) => {
  const mq = window.matchMedia?.(LIGHT_QUERY);
  mq?.addEventListener('change', l);
  return () => mq?.removeEventListener('change', l);
};
const systemIsLight = () => !!window.matchMedia?.(LIGHT_QUERY).matches;

/** Light or Dark as chosen; System (the default) follows the computer's setting, live. */
function useAppearance() {
  const appearance = useStore((s) => s.settings.appearance);
  const light = useSyncExternalStore(subscribeScheme, systemIsLight, () => false);
  const theme = appearance === 'light' || appearance === 'dark' ? appearance : light ? 'light' : 'dark';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4ede2' : '#2e2822');
  }, [theme]);
}

/**
 * Outside the app shell (sign-in, setup) nothing takes dropped files, and the browser would open
 * them in a new tab. Show the "not here" cursor instead. Inside the shell, the drop overlay handles drops.
 */
function useDropGuard() {
  useEffect(() => {
    const outsideShell = (e: DragEvent) => !document.querySelector('.shell') && !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const over = (e: DragEvent) => {
      if (!outsideShell(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'none';
    };
    const drop = (e: DragEvent) => {
      if (outsideShell(e)) e.preventDefault();
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
}

export function App() {
  useAppearance();
  useDropGuard();
  return <RouterProvider router={router} />;
}
