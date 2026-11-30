import { useEffect } from 'react';
import { createHashRouter, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
// The DOM build of RouterProvider honours navigate(..., { flushSync: true }).
import { RouterProvider } from 'react-router/dom';
import { loadScenario, type Scenario } from './state/demo';
import { setState } from './state/store';
import { markSession } from './state/account';
import { clearSetupDraft } from './state/setupDraft';
import { setUi } from './state/ui';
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

const SCENARIOS: readonly Scenario[] = ['fresh', 'returning', 'empty'];

/** A `to` screen inside the app ("/timeline", "/search?q=risk"); anything else (other sites, "//host") is ignored. */
function appRoute(to: string | null): string | null {
  return to && to.startsWith('/') && !/^\/[/\\]/.test(to) ? to : null;
}

/**
 * Facilitator deep links for test sessions: #/demo/returning?to=/timeline loads a scenario
 * (fresh | returning | empty), signs in the demo student and opens the given screen.
 * Not linked from the app itself. An unknown scenario changes nothing and says so.
 */
function DemoLink() {
  const { scenario } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const s = SCENARIOS.find((x) => x === scenario);
  useEffect(() => {
    if (!s) return;
    clearSetupDraft();
    void loadScenario(s).then(() => {
      setState((st) => ({ ...st, account: { name: st.settings.userName, email: 'lena.meier@stud.hslu.ch' } }));
      markSession();
      setUi({ moduleFilter: 'all', toast: null, owlOverride: null });
      navigate(appRoute(params.get('to')) ?? (s === 'fresh' ? '/setup' : '/dashboard'), { replace: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (s) return null;
  return (
    <main className="page docnf" style={{ minHeight: '100%' }}>
      <div className="empty-state docnf__box">
        <h1 className="empty-state__title">Unknown demo link</h1>
        <p className="empty-state__text">
          There is no demo called “{scenario}”. Use fresh, returning or empty, for example #/demo/returning. Nothing was changed.
        </p>
        <ButtonLink to="/" variant="secondary">
          Open {APP_NAME}
        </ButtonLink>
      </div>
    </main>
  );
}

function useAppearance() {
  const appearance = useStore((s) => s.settings.appearance);
  useEffect(() => {
    document.documentElement.dataset.theme = appearance;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', appearance === 'light' ? '#f4ede2' : '#2e2822');
  }, [appearance]);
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
