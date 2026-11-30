import { useEffect, useRef, useState } from 'react';
import { Owl } from '../components/Owl/Owl';
import { SpeechBubble } from '../components/SpeechBubble';
import { filesFromDataTransfer, hasFiles } from '../components/DropZone';
import { emptyFolderDropped, getUi, setUi, useUi } from '../state/ui';
import { useStore } from '../state/store';
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion';
import { getPageDropHandler, handleWindowDrop } from './dropFlow';
import './DropOverlay.css';

const MIME_KIND: Record<string, string> = {
  'application/pdf': 'PDF',
  'text/markdown': 'MD',
  'text/x-markdown': 'MD',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
};

function draggedKinds(dt: DataTransfer | null): string[] {
  if (!dt) return [];
  const items = Array.from(dt.items ?? []).filter((i) => i.kind === 'file');
  return items.map((i) => MIME_KIND[i.type] ?? 'FILE');
}

type Phase = 'hidden' | 'enter' | 'center' | 'leave';

/** Full-window drop target with the owl animation (2.5a Drag over, 2.5b Eating). */
export function DropOverlay() {
  const ui = useUi();
  const speechBubbles = useStore((st) => st.settings.speechBubbles);
  const reduced = usePrefersReducedMotion();
  const [phase, setPhase] = useState<Phase>('hidden');
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const [dragKinds, setDragKinds] = useState<string[]>([]);
  const depth = useRef(0);
  const lastCursor = useRef({ x: 0, y: 0 });
  // While the owl flies back to the corner, keep the last phase (no flash of the hungry bubble after eating).
  const [lastPhase, setLastPhase] = useState<'hungry' | 'eating'>('hungry');
  useEffect(() => {
    if (ui.overlay !== 'none') setLastPhase(ui.overlay);
  }, [ui.overlay]);

  // Window-level drag tracking
  useEffect(() => {
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer) || getPageDropHandler()) return;
      depth.current += 1;
      if (getOverlay() === 'none') {
        setDragKinds(draggedKinds(e.dataTransfer));
        setUi({ overlay: 'hungry' });
      }
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      lastCursor.current = { x: e.clientX, y: e.clientY };
      setCursor(lastCursor.current);
    };
    const onLeave = (e: DragEvent) => {
      depth.current = Math.max(0, depth.current - 1);
      if ((depth.current === 0 || e.relatedTarget === null) && getOverlay() === 'hungry') {
        depth.current = 0;
        setUi({ overlay: 'none' });
      }
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      depth.current = 0;
      void filesFromDataTransfer(e.dataTransfer).then((files) => {
        if (!files.length) {
          setUi({ overlay: 'none' });
          emptyFolderDropped();
          return;
        }
        handleWindowDrop(files);
      });
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // Phase machine: corner -> centre (300 ms) -> back to corner
  useEffect(() => {
    if (ui.overlay !== 'none') {
      if (phase === 'hidden' || phase === 'leave') {
        setPhase('enter');
        const r = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('center')));
        return () => cancelAnimationFrame(r);
      }
    } else if (phase === 'center' || phase === 'enter') {
      setPhase('leave');
      const t = window.setTimeout(() => setPhase('hidden'), 340);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.overlay]);

  if (phase === 'hidden') return null;

  const eating = (ui.overlay === 'none' ? lastPhase : ui.overlay) === 'eating';
  // Scripted demo (no real drag): kinds come from the UI store, cursor sits where Figma draws it.
  const kinds = eating ? ui.overlayKinds : dragKinds.length ? dragKinds : ui.overlayKinds;
  const pos = cursor.x || cursor.y ? cursor : { x: window.innerWidth * 0.697, y: window.innerHeight * 0.333 };
  const stack = (kinds.length ? kinds : ['FILE']).slice(0, 3);
  const count = kinds.length;
  const frontLabel = kinds.find((k) => k !== 'FILE') ?? '';

  return (
    <div className={`drop-overlay drop-overlay--${phase}`} aria-hidden="true">
      <div className="drop-overlay__dim" />
      <div className="drop-overlay__border" />

      <div className={`drop-owl${phase === 'center' ? ' drop-owl--center' : ''}`}>
        <Owl mood={eating ? 'eating' : 'hungry'} size={320} interactive={false} moodTransitionMs={180} />
        {speechBubbles && (
          <SpeechBubble className={`drop-owl__bubble${eating ? ' drop-owl__bubble--eating' : ''}`}>
          {eating ? 'Nom nom…' : "Drop them here,\nI'm hungry"}
        </SpeechBubble>
        )}
      </div>

      {!eating && phase !== 'leave' && (
        <div className="drag-stack" style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}>
          {stack.map((_, i) => (
            <span key={i} className="dragged-doc" style={{ left: -86 + i * 16, top: -94 + i * 13 }}>
              {i === stack.length - 1 ? frontLabel : ''}
            </span>
          ))}
          {count > 0 && <span className="drag-count">{count}</span>}
        </div>
      )}

      {eating && !reduced && (
        <div className="fly-layer">
          {kinds.slice(0, 6).map((k, i) => (
            <span
              key={i}
              className="dragged-doc dragged-doc--fly"
              style={
                {
                  '--fx': `${lastCursor.current.x || window.innerWidth * 0.68}px`,
                  '--fy': `${lastCursor.current.y || window.innerHeight * 0.32}px`,
                  animationDelay: `${i * 160}ms`,
                } as React.CSSProperties
              }
            >
              {k === 'FILE' ? '' : k}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const getOverlay = () => getUi().overlay;
