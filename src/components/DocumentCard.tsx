import { Link } from 'react-router';
import type { Doc } from '../state/types';
import { fmtDate } from '../lib/dates';
import { moduleColor, useAppState } from '../state/store';
import './DocumentCard.css';

/**
 * File type tile: tinted with the module colour, as in the Figma screens. On a tinted card (new, selected,
 * hovered) `--thumb-lift` moves the label towards the text colour so it stays above 4.5:1.
 */
export function TypeThumb({ kind, color, size = 'md' }: { kind: string; color?: string; size?: 'md' | 'sm' }) {
  const c = color ?? 'var(--color-primary)';
  const ink = `color-mix(in oklab, ${c} var(--module-text-mix, 100%), black)`;
  return (
    <span className={`type-thumb type-thumb--${size}`} style={{ color: `color-mix(in oklab, ${ink}, var(--color-text) var(--thumb-lift, 0%))`, background: `color-mix(in srgb, ${c} 8%, transparent)` }} aria-hidden="true">
      {kind}
    </span>
  );
}

type Props = {
  doc: Doc;
  to?: string;
  onClick?: () => void;
  /** Override the meta line (defaults to "MODULE · dd/mm/yyyy"). */
  meta?: string;
  selected?: boolean;
  className?: string;
};

/** Document Card (43:682). Highlighted with a primary border and "· new" right after a drop. */
export function DocumentCard({ doc, to, onClick, meta, selected, className }: Props) {
  const state = useAppState();
  const color = moduleColor(state, doc.module);
  const metaText = meta ?? `${doc.module ?? 'Unsorted'} · ${fmtDate(doc.date)}`;
  const cls = `doc-card${doc.isNew ? ' doc-card--new' : ''}${selected ? ' doc-card--selected' : ''}${className ? ` ${className}` : ''}`;
  const body = (
    <>
      <TypeThumb kind={doc.kind} color={doc.module ? color : undefined} />
      <span className="doc-card__info">
        {/* The "new" marker sits beside the title, so a long title shortens before the marker is cut. */}
        <span className="doc-card__title-row">
          <span className="doc-card__title" title={doc.title}>
            {doc.title}
          </span>
          {doc.isNew && <span className="doc-card__new"> · new</span>}
        </span>
        <span className="doc-card__meta">{metaText}</span>
      </span>
    </>
  );
  if (to)
    return (
      <Link to={to} className={cls} onClick={onClick}>
        {body}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick} aria-pressed={selected}>
        {body}
      </button>
    );
  return <div className={cls}>{body}</div>;
}
