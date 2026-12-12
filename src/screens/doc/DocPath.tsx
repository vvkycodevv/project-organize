import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../components/Icon';
import { ModuleChip } from '../../components/ModuleChip';
import type { Doc } from '../../state/types';
import { useBack, useBackIfFrom } from './useBack';
import './DocPath.css';

/** Labels longer than this may be cut short on a narrow window: the tooltip then shows them in full. */
const LONG_LABEL = 28;

/** "< Back to Timeline": back to the screen this one was opened from (see useBack). */
export function BackLink({ fallback }: { fallback?: string }) {
  const back = useBack(fallback);
  return (
    <Link to={back.to} onClick={back.onClick} className="doc-back" title={back.label.length > LONG_LABEL ? back.label : undefined}>
      <Icon name="back" />
      <span className="doc-back__label">{back.label}</span>
    </Link>
  );
}

function Sep() {
  return (
    <span className="doc-path__sep" aria-hidden="true">
      <Icon name="back" size={14} />
    </span>
  );
}

/**
 * Where a document screen is: "ITPRB > Week 9 screens" (module, then the screen's own heading), with the
 * document as a step in between on its details. An unsorted document's first step is Sort Review.
 * `children` is the current step, the screen's heading, marked aria-current="page".
 */
export function DocPath({ doc, color, withDoc = false, children }: { doc: Doc; color: string; withDoc?: boolean; children: ReactNode }) {
  const backIfFrom = useBackIfFrom();
  const moduleTo = doc.module ? `/modules/${doc.module}` : '/review';
  const docTo = `/doc/${doc.id}`;
  return (
    <nav className="doc-path" aria-label="Breadcrumb">
      <ol className="doc-path__list">
        <li className="doc-path__item">
          {doc.module ? (
            <Link to={moduleTo} onClick={backIfFrom(moduleTo)} className="doc-path__link" aria-label={`Module ${doc.module}`}>
              <ModuleChip code={doc.module} color={color} />
            </Link>
          ) : (
            <Link to={moduleTo} onClick={backIfFrom(moduleTo)} className="doc-path__link" aria-label="Unsorted, in Sort Review" title="Sort Review">
              <ModuleChip label="Unsorted" color="var(--color-text-muted)" />
            </Link>
          )}
        </li>
        {withDoc && (
          <li className="doc-path__item doc-path__item--doc">
            <Sep />
            <Link to={docTo} onClick={backIfFrom(docTo)} className="doc-path__link doc-path__doc" title={doc.title}>
              <ModuleChip label={doc.title} />
            </Link>
          </li>
        )}
        <li className="doc-path__item doc-path__item--current">
          <Sep />
          {children}
        </li>
      </ol>
    </nav>
  );
}
