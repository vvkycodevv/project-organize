import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Dashboard } from './Dashboard';
import { Timeline } from './Timeline';
import { ACCEPT_ATTR } from '../config';
import { eatFiles } from '../app/dropFlow';
import { filedDocs, unsortedDocs, useAppState } from '../state/store';
import { useCornerOwl } from '../state/ui';
import './MainViews.css';

/**
 * Dashboard and Timeline sit side by side (the prototype places Timeline Content
 * at x + 1920) and the tab switch slides between them in 450 ms ease-in-out.
 * New-file highlights (2.5c) are cleared by the shell once the student leaves the
 * main views and the drop flow (AppShell), so a trip through Review keeps them.
 */
export function MainViews({ view }: { view: 'dashboard' | 'timeline' }) {
  const state = useAppState();
  const navigate = useNavigate();
  const empty = filedDocs(state).length === 0 && unsortedDocs(state).length === 0;
  // One file chooser for both views: every "Drop documents" button opens it and feeds the owl.
  const picker = useRef<HTMLInputElement>(null);
  const pickFiles = () => picker.current?.click();

  useCornerOwl('idle', empty && view === 'dashboard' ? 'Drop your first files' : 'Drop files on me');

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
      <input
        ref={picker}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) void eatFiles(files);
        }}
      />
      <div className="views__track">
        <section className="views__panel" aria-hidden={view !== 'dashboard'} inert={view !== 'dashboard'}>
          <Dashboard active={view === 'dashboard'} onPickFiles={pickFiles} />
        </section>
        <section className="views__panel" aria-hidden={view !== 'timeline'} inert={view !== 'timeline'}>
          <Timeline active={view === 'timeline'} onPickFiles={pickFiles} />
        </section>
      </div>
    </div>
  );
}
