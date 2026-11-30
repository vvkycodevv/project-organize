import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { Dashboard } from './Dashboard';
import { Timeline } from './Timeline';
import { actions, filedDocs, unsortedDocs, useAppState } from '../state/store';
import { useCornerOwl } from '../state/ui';
import './MainViews.css';

let clearTimer: number | undefined;

/**
 * Dashboard and Timeline sit side by side (the prototype places Timeline Content
 * at x + 1920) and the tab switch slides between them in 450 ms ease-in-out.
 */
export function MainViews({ view }: { view: 'dashboard' | 'timeline' }) {
  const state = useAppState();
  const navigate = useNavigate();
  const empty = filedDocs(state).length === 0 && unsortedDocs(state).length === 0;

  useCornerOwl('idle', empty && view === 'dashboard' ? 'Drop your first files' : 'Drop files on me');

  // New-file highlights (2.5c) stay until the student leaves the main views for
  // something other than the drop flow (Sort Review, Drop page), so a trip through
  // Review and back still shows what just arrived. The clear is deferred so React's
  // StrictMode test remount (unmount + mount) cancels it, and so the next route is known.
  useEffect(() => {
    window.clearTimeout(clearTimer);
    return () => {
      clearTimer = window.setTimeout(() => {
        if (/^#\/(review|drop)\b/.test(window.location.hash)) return;
        actions.clearNewFlags();
      }, 0);
    };
  }, []);

  // Keyboard: Alt+1 / Alt+2 switch views (not in Figma, handy in demos).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === '1') navigate('/dashboard');
      if (e.key === '2') navigate('/timeline');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  return (
    <div className={`views views--${view}`}>
      <div className="views__track">
        <section className="views__panel" aria-hidden={view !== 'dashboard'} inert={view !== 'dashboard'}>
          <Dashboard active={view === 'dashboard'} />
        </section>
        <section className="views__panel" aria-hidden={view !== 'timeline'} inert={view !== 'timeline'}>
          <Timeline active={view === 'timeline'} />
        </section>
      </div>
    </div>
  );
}
