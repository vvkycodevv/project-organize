import type { CSSProperties, ReactNode } from 'react';
import './PaperPage.css';

/**
 * Placeholder page from the Document Viewer (44:1823): a paper sheet with a
 * heading bar and text lines. Used for documents that have no real file
 * (demo library) and as the thumbnail look. Line widths are the Figma values
 * relative to the 428px text column. Scales with its container width.
 */
const LINES: (number | null)[] = [
  428, 382, 428, 344, 428, 287, null, 428, 392, 363, 428, 248, null, 428, 373, 428, 315, 428, 411, 428, 382, 428, 306, null, 306,
];

type Props = {
  /** Text-line indexes to show as yellow highlights. */
  highlights?: number[];
  /** Numbered markers next to highlighted lines: [lineIndex, label]. */
  markers?: [number, string][];
  pageNumber?: number | string;
  /** Vary the line pattern so different pages don't look identical. */
  seed?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  lines?: number;
};

export function PaperPage({ highlights = [], markers = [], pageNumber, seed = 0, className, style, children, lines }: Props) {
  const pattern = lines ? LINES.slice(0, lines) : LINES;
  let textIndex = -1;
  return (
    <div className={`paper${className ? ` ${className}` : ''}`} style={style} aria-hidden={children ? undefined : true}>
      {children ?? (
        <div className="paper__lines">
          <span className="paper__heading" />
          {pattern.map((w, i) => {
            if (w === null) return <span key={i} className="paper__gap" />;
            textIndex += 1;
            const idx = textIndex;
            const width = seed ? Math.min(428, w - ((seed * 37 + i * 53) % 90)) : w;
            const marker = markers.find((m) => m[0] === idx);
            return (
              <span key={i} className={`paper__line${highlights.includes(idx) ? ' paper__line--hl' : ''}`} style={{ width: `${(width / 428) * 100}%` }}>
                {marker && <span className="paper__marker">{marker[1]}</span>}
              </span>
            );
          })}
        </div>
      )}
      {pageNumber !== undefined && <span className="paper__num">{pageNumber}</span>}
    </div>
  );
}

/** Mini Page from the viewer's page rail (64 x 90). */
export function MiniPage({ active, className }: { active?: boolean; className?: string }) {
  return (
    <span className={`mini-page${active ? ' mini-page--active' : ''}${className ? ` ${className}` : ''}`} aria-hidden="true">
      <span className="mini-page__head" />
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="mini-page__line" />
      ))}
    </span>
  );
}
