import { useRef, useState, type ReactNode } from 'react';
import dropArrow from '../assets/icons/drop-arrow.svg';
import { Button } from './Button';
import { ACCEPT_ATTR, ACCEPTED_LABEL } from '../config';
import { getUi, setUi } from '../state/ui';
import './DropZone.css';

type Props = {
  heading: string;
  sub?: ReactNode;
  onFiles: (files: File[]) => void;
  className?: string;
  /** Fill the remaining height (empty dashboard, drop page). */
  grow?: boolean;
};

export function filesFromDataTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  return Array.from(dt.files ?? []);
}

export function hasFiles(dt: DataTransfer | null): boolean {
  return !!dt && Array.from(dt.types ?? []).includes('Files');
}

/** Drop Zone (43:690). Drop files on it or browse; the whole app also accepts drops. */
export function DropZone({ heading, sub, onFiles, className, grow }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  return (
    <div
      className={`dropzone${over ? ' dropzone--over' : ''}${grow ? ' dropzone--grow' : ''}${className ? ` ${className}` : ''}`}
      data-dropzone
      onDragEnter={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        depth.current += 1;
        setOver(true);
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setOver(false);
      }}
      onDragOver={(e) => {
        if (hasFiles(e.dataTransfer)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        depth.current = 0;
        setOver(false);
        const files = filesFromDataTransfer(e.dataTransfer);
        if (files.length) onFiles(files);
        // The window-level drag overlay may be showing; if the handler didn't take it over, close it.
        if (getUi().overlay === 'hungry') setUi({ overlay: 'none' });
      }}
    >
      <span className="dropzone__icon" aria-hidden="true">
        <img src={dropArrow} alt="" width={26} height={26} />
      </span>
      <p className="dropzone__heading">{heading}</p>
      <p className="dropzone__sub">{sub ?? `${ACCEPTED_LABEL} · Everything stays on your computer`}</p>
      <Button variant="secondary" onClick={() => input.current?.click()}>
        Browse files
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
