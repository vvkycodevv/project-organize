/**
 * The viewer page's passage tools: "Add note to selection" by text selected on the page, and the passage of a
 * note shown for a moment when its page reference is used. Both sit over the page (.viewer__page) and scroll
 * with it. Styles: DocumentViewer.css.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { usePrefersReducedMotion } from '../../lib/usePrefersReducedMotion';
import type { Doc, Note } from '../../state/types';
import { noteSlotLines } from './notes';
import { clipToHost, findPassage, pageHost, pageSelection, textRects, type PickedPassage } from './passage';

/** Where the button goes, in page coordinates: by the selection's end (`x`), under its last line or over its first. */
type Spot = { x: number; top: number; bottom: number; prefer: 'above' | 'below'; touch: boolean };

/**
 * "Add note to selection": a small button by text selected on the page. It is a real button placed right after
 * the page's text, so Tab reaches it from a selection made with the keyboard. On touch screens it sits under the
 * selection, clear of the phone's own selection menu above it.
 */
export function SelectionNote({ page, onAdd }: { page: number; onAdd: (passage: PickedPassage) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  // Read when the press starts: on touch screens the tap can clear the selection before the click, and the
  // button stays until the click (it would otherwise go with the selection, and the tap land on the page).
  const picked = useRef<PickedPassage | null>(null);
  const pressing = useRef(false);

  useEffect(() => {
    let down = false;
    let timer = 0;
    // How the last selection was made: by touch, the button goes under it with room for the selection handles.
    let pointer = window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse';
    const evaluate = () => {
      window.clearTimeout(timer);
      if (pressing.current) return;
      const box = ref.current?.parentElement ?? document.querySelector<HTMLElement>('.viewer__page');
      const host = pageHost();
      const sel = window.getSelection();
      const range = host && sel && !sel.isCollapsed && sel.rangeCount ? clipToHost(sel.getRangeAt(0), host) : null;
      const rects = range ? textRects(range) : [];
      if (!box || !range || !rects.length || !sel) return setSpot(null);
      const b = box.getBoundingClientRect();
      const first = rects[0];
      const last = rects[rects.length - 1];
      const backward =
        !!sel.anchorNode &&
        !!sel.focusNode &&
        (sel.anchorNode === sel.focusNode
          ? sel.focusOffset < sel.anchorOffset
          : !!(sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING));
      const touch = pointer === 'touch';
      // By the end the pointer let go of: under the last line, or over the first for a selection made upwards.
      const up = backward && !touch;
      setSpot({
        x: (up ? first.left : last.right) - b.left,
        top: first.top - b.top,
        bottom: last.bottom - b.top,
        prefer: up ? 'above' : 'below',
        touch,
      });
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(evaluate, 120);
    };
    const onSelection = () => {
      if (!down) later();
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      pointer = e.pointerType === 'touch' || e.pointerType === 'pen' ? 'touch' : 'mouse';
      down = true;
      window.clearTimeout(timer);
      setSpot(null);
    };
    const onUp = () => {
      // A press on the button that never became a click (dragged off it) lets the button follow the selection again.
      if (pressing.current) {
        window.setTimeout(() => {
          pressing.current = false;
          later();
        }, 500);
      }
      if (!down) return;
      down = false;
      later();
    };
    document.addEventListener('selectionchange', onSelection);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    // A new zoom or window size moves the text under the selection.
    const box = ref.current?.parentElement ?? document.querySelector<HTMLElement>('.viewer__page');
    const ro = box ? new ResizeObserver(later) : null;
    if (box) ro?.observe(box);
    later();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      ro?.disconnect();
    };
  }, [page]);

  // Placed from its measured size before it paints: the preferred side when it fits in the visible part of the
  // page, else the other side, and never past the page's edges.
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    const stage = box?.closest<HTMLElement>('.viewer__stage');
    if (!el || !box || !spot) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const b = box.getBoundingClientRect();
    const s = stage?.getBoundingClientRect();
    const minY = Math.max(4, s ? s.top - b.top + 4 : 4);
    const maxY = Math.min(box.clientHeight - 4, s ? s.bottom - b.top - 4 : Infinity);
    const below = spot.bottom + (spot.touch ? 30 : 8);
    const above = spot.top - (spot.touch ? 12 : 8) - h;
    const fitsBelow = below + h <= maxY;
    const fitsAbove = above >= minY;
    const y = spot.prefer === 'below' ? (fitsBelow || !fitsAbove ? below : above) : fitsAbove || !fitsBelow ? above : below;
    const x = Math.min(Math.max(spot.x - w / 2, 4), box.clientWidth - w - 4);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(Math.min(Math.max(y, 4), box.clientHeight - h - 4))}px`;
  }, [spot]);

  if (!spot) return null;
  return (
    <button
      ref={ref}
      type="button"
      className={`btn btn--primary btn--sm viewer__sel-note${spot.touch ? ' viewer__sel-note--touch' : ''}`}
      // Keeps the selection on the page (and focus where it is) when the button is pressed with a mouse.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={() => {
        pressing.current = true;
        picked.current = pageSelection();
      }}
      onClick={() => {
        const passage = picked.current ?? pageSelection();
        picked.current = null;
        pressing.current = false;
        setSpot(null);
        if (passage) onAdd(passage);
      }}
    >
      <Icon name="plus" />
      Add note to selection
    </button>
  );
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * Where the page's scroller (the stage) goes to bring a passage (its boxes, in page coordinates) into view: down to a
 * third of the way from the top, and sideways, on a page zoomed wider than the stage, to show the whole passage, or
 * where it starts when it is wider than the stage. Each way stays as it is when the passage already shows that way.
 */
function intoView(stage: HTMLElement, page: HTMLElement, boxes: Box[]): { top: number; left: number } {
  const s = stage.getBoundingClientRect();
  const b = page.getBoundingClientRect();
  // The part of the page the stage shows (without its scroll bars), in page coordinates.
  const view = { left: s.left + stage.clientLeft - b.left, top: s.top + stage.clientTop - b.top, width: stage.clientWidth, height: stage.clientHeight };
  const to = { top: stage.scrollTop, left: stage.scrollLeft };
  const top = Math.min(...boxes.map((r) => r.top));
  const bottom = Math.max(...boxes.map((r) => r.top + r.height));
  if (top < view.top || bottom > view.top + view.height) to.top += top - view.top - view.height / 3;
  const pad = 16;
  let left = Math.min(...boxes.map((r) => r.left));
  let right = Math.max(...boxes.map((r) => r.left + r.width));
  if (right - left > view.width - 2 * pad) {
    left = boxes[0].left;
    right = Math.min(left + boxes[0].width, left + view.width - 2 * pad);
  }
  if (left < view.left) to.left += left - view.left - pad;
  else if (right > view.left + view.width) to.left += right - view.left - view.width + pad;
  return to;
}

/** How long a note's passage stays highlighted after its page reference is used (it fades over the last part). */
const FLASH_MS = 2400;

/**
 * A note's passage highlighted for a moment on its page: found in the page's text (real files) or on the
 * placeholder lines that show the note's highlight (demo documents). If it cannot be found the page still shows,
 * without a highlight. No fading with reduced motion: it shows, then goes.
 */
export function PassageFlash({ doc, flash, onDone }: { doc: Doc; flash: { key: number; page: number; note: Note } | null; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Boxes of the flash they were measured for, so a new flash never shows the last one's boxes.
  const [shown, setShown] = useState<{ key: number; boxes: Box[] } | null>(null);
  const reduced = usePrefersReducedMotion();
  // Read when the flash starts; a change while it shows need not restart it.
  const latest = useRef({ doc, onDone, reduced });
  useEffect(() => {
    latest.current = { doc, onDone, reduced };
  });

  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!flash || !box) return;
    const { key, page, note } = flash;
    const setBoxes = (boxes: Box[]) => setShown({ key, boxes });
    const started = performance.now();
    let frame = 0;
    let timer = 0;
    let ro: ResizeObserver | null = null;
    let measure: () => Box[] = () => [];
    const done = () => latest.current.onDone();

    const toBoxes = (rects: DOMRect[]) => {
      const b = box.getBoundingClientRect();
      return rects.map((r) => ({ left: r.left - b.left - 1, top: r.top - b.top - 1, width: r.width + 2, height: r.height + 2 }));
    };
    const show = () => {
      const first = measure();
      if (!first.length) return done();
      setBoxes(first);
      // Brought into view inside the page's scroller, unless it shows already.
      const stage = box.closest<HTMLElement>('.viewer__stage');
      if (stage) stage.scrollTo({ ...intoView(stage, box, first), behavior: latest.current.reduced ? 'auto' : 'smooth' });
      ro = new ResizeObserver(() => setBoxes(measure()));
      ro.observe(box);
      timer = window.setTimeout(done, FLASH_MS);
      // The page that just came in can still be settling (web fonts, and with reduced motion every change of size
      // is a 0.01 ms transition that reads as the old size in its first frame): measure again for a few frames.
      let frames = 8;
      const settle = () => {
        setBoxes(measure());
        frame = --frames > 0 ? requestAnimationFrame(settle) : 0;
      };
      frame = requestAnimationFrame(settle);
    };
    const look = () => {
      frame = 0;
      if (latest.current.doc.hasFile) {
        // The page's text for this page, once drawn (a PDF page shows only when its drawing is complete).
        const host = pageHost(box.parentElement ?? document);
        if (host?.dataset.page === String(page) && !host.closest('[hidden]')) {
          const range = findPassage(host, note.quote ?? '', note.quoteAt ?? 0);
          if (!range) return done();
          measure = () => (range.startContainer.isConnected ? toBoxes(textRects(range)) : []);
          return show();
        }
      } else {
        // The placeholder of this page (its number shows at the foot), not the one being left.
        const lines = box.querySelectorAll<HTMLElement>('.paper .paper__line');
        if (lines.length && box.querySelector('.paper__num')?.textContent === String(page)) {
          const slots = noteSlotLines(latest.current.doc, note.id);
          measure = () => toBoxes(slots.map((i) => lines[i]?.getBoundingClientRect()).filter((r): r is DOMRect => !!r));
          return show();
        }
      }
      // Still loading: look again, for a few seconds at most.
      if (performance.now() - started < 6000) frame = requestAnimationFrame(look);
      else done();
    };
    frame = requestAnimationFrame(look);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      ro?.disconnect();
    };
  }, [flash]);

  const boxes = flash && shown?.key === flash.key ? shown.boxes : [];
  return (
    <div ref={ref} className="viewer__flash" aria-hidden="true">
      {boxes.map((b, i) => (
        <span key={`${flash?.key}-${i}`} className="viewer__flash-box" style={{ left: b.left, top: b.top, width: b.width, height: b.height }} />
      ))}
    </div>
  );
}
