import { useRef, useState, type ReactNode } from 'react';
import dropArrow from '../assets/icons/drop-arrow.svg';
import { Button } from './Button';
import { ACCEPT_ATTR, ACCEPTED_LABEL } from '../config';
import { emptyFolderDropped, getUi, setUi } from '../state/ui';
import './DropZone.css';

type Props = {
  heading: string;
  sub?: ReactNode;
  onFiles: (files: File[]) => void;
  className?: string;
  /** Fill the remaining height (empty dashboard, drop page). */
  grow?: boolean;
};

/**
 * The files in a drop, with dropped folders opened (sub-folders included, hidden files skipped),
 * so a whole course folder can be dropped at once. Call it inside the drop event: the browser
 * only lets the folder entries be read during it.
 */
export async function filesFromDataTransfer(dt: DataTransfer | null): Promise<File[]> {
  if (!dt) return [];
  const plain = Array.from(dt.files ?? []);
  const entries = Array.from(dt.items ?? [])
    .filter((i) => i.kind === 'file')
    .map((i) => (typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null));
  if (!entries.some((e) => e?.isDirectory)) return plain;

  const out: File[] = [];
  const readFile = (e: FileSystemFileEntry) => new Promise<File>((resolve, reject) => e.file(resolve, reject));
  const readDir = async (d: FileSystemDirectoryEntry) => {
    const reader = d.createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return;
      for (const e of batch) await walk(e);
    }
  };
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.name.startsWith('.')) return;
    if (e.isFile) out.push(await readFile(e as FileSystemFileEntry).catch(() => null as unknown as File));
    else if (e.isDirectory) await readDir(e as FileSystemDirectoryEntry).catch(() => undefined);
  };
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e) await walk(e);
    else if (plain[i]) out.push(plain[i]);
  }
  return out.filter(Boolean);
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
        void filesFromDataTransfer(e.dataTransfer).then((files) => {
          if (files.length) onFiles(files);
          else emptyFolderDropped();
          // The window-level drag overlay may be showing; if the handler didn't take it over, close it.
          if (getUi().overlay === 'hungry') setUi({ overlay: 'none' });
        });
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
