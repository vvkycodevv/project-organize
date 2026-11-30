import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Owl } from '../components/Owl/Owl';
import { SpeechBubble } from '../components/SpeechBubble';
import { hasFiles } from '../components/DropZone';
import { useUi } from '../state/ui';
import { useStore } from '../state/store';
import { ACCEPT_ATTR } from '../config';
import { handleWindowDrop } from './dropFlow';
import './CornerOwl.css';

/**
 * Mascot Drop Target (43:740): bubble + owl in the bottom-right corner.
 * Drop files on it, or click it to pick files. Hidden while the owl is in
 * the centre during the drop animation.
 */
export function CornerOwl() {
  const ui = useUi();
  const { speechBubbles, cornerOwl } = useStore((s) => ({ speechBubbles: s.settings.speechBubbles, cornerOwl: s.settings.cornerOwl }));
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  // Dragging across the owl enters and leaves its drawing's parts; the ring stays lit until the drag leaves the owl itself.
  const dragDepth = useRef(0);
  const cfg = ui.owlOverride ?? ui.owl;
  const covering = useCoversContent(speechBubbles && !!cfg.message, cornerOwl && !ui.owl.hidden && ui.overlay === 'none');
  const away = ui.overlay !== 'none';
  // An inert owl gets no drag events: a drag that was over it when it went away must not leave it lit.
  if (away && over) setOver(false);

  // While the owl is away (in the centre, eating) the corner one is inert. If it had focus (its file
  // picker was used), focus waits on the page and comes back to the owl when the meal is over.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (away) {
      dragDepth.current = 0;
      if (wrap.current?.contains(document.activeElement)) {
        refocus.current = true;
        document.getElementById('main')?.focus({ preventScroll: true });
      }
    } else if (refocus.current) {
      refocus.current = false;
      const el = document.activeElement;
      // Only if nothing else took focus in the meantime.
      if (!el || el === document.body || el.id === 'main') ring.current?.focus({ preventScroll: true });
    }
  }, [away]);

  if (!cornerOwl || ui.owl.hidden) return null;
  // While page content continues under the corner, tuck the owl away (no bubble, smaller) so it
  // never sits on top of buttons. Post-drop messages still show in full.
  const compact = covering && !ui.owlOverride;

  return (
    <div ref={wrap} className={`corner-owl${away ? ' corner-owl--away' : ''}${compact ? ' corner-owl--compact' : ''}`} inert={away}>
      {/* Not a live region: route changes are announced by focus and title, drop results by the toast. */}
      {speechBubbles && cfg.message && !compact && <SpeechBubble className="corner-owl__bubble">{cfg.message}</SpeechBubble>}
      <button
        ref={ring}
        type="button"
        className={`corner-owl__ring${over ? ' corner-owl__ring--over' : ''}`}
        aria-label="Add documents: drop files on the owl or click to choose files"
        onClick={() => input.current?.click()}
        onDragEnter={(e) => {
          if (!hasFiles(e.dataTransfer)) return;
          dragDepth.current += 1;
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!hasFiles(e.dataTransfer)) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setOver(false);
        }}
        onDrop={() => {
          dragDepth.current = 0;
          setOver(false);
        }}
      >
        <Owl mood={cfg.mood} size={100} />
      </button>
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
          if (files.length) handleWindowDrop(files);
        }}
      />
    </div>
  );
}

/* Full-size geometry from CornerOwl.css: 112px ring, 40px from the corner, bubble to its left. */
const EDGE = 40;
const RING = 112;
const BUBBLE_W = 230;
const BUBBLE_H = 64;

/** Text, controls, images and boxes with their own fill or border count as content; page wrappers do not. */
function isContent(el: Element, x: number, y: number, pageBg: string): boolean {
  if (el.closest('.corner-owl') || el.matches('html, body, main, .shell, .page-dissolve')) return false;
  if (el.matches('a, button, input, select, textarea, img, svg, [role="button"], [tabindex]:not([tabindex="-1"])')) return true;
  const cs = getComputedStyle(el);
  if (cs.visibility === 'hidden') return false;
  const bg = cs.backgroundColor;
  if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && bg !== pageBg) return true;
  if (parseFloat(cs.borderTopWidth) || parseFloat(cs.borderLeftWidth) || parseFloat(cs.borderRightWidth) || parseFloat(cs.borderBottomWidth)) return true;
  for (const n of el.childNodes) {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  return false;
}

/**
 * True while page content sits where the full-size owl (and its bubble) would be drawn, so the
 * owl would cover it. Checked by sampling the screen under that area, ignoring empty padding.
 */
function useCoversContent(withBubble: boolean, enabled: boolean): boolean {
  const [covers, setCovers] = useState(false);
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main || !enabled) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      // While the Dashboard / Timeline slide runs, the panel being left is already inert (skipped by
      // hit testing) and the new one is still off-screen, so nothing would count as content. Keep the
      // current state; transitionend measures again once the slide is over.
      const track = document.querySelector('.views__track');
      if (track && typeof track.getAnimations === 'function' && track.getAnimations().some((a) => a.playState === 'running')) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const right = vw - EDGE;
      const bottom = vh - EDGE;
      const top = bottom - RING;
      const left = right - RING - (withBubble ? BUBBLE_W : 0);
      const pageBg = getComputedStyle(document.body).backgroundColor;
      const pts: [number, number][] = [];
      for (let i = 0; i <= 5; i++) {
        for (let j = 0; j <= 3; j++) {
          const x = left + ((right - left) * i) / 5;
          const y = top + ((bottom - top) * j) / 3;
          // Outside the ring the bubble is shorter than the owl: skip its empty corners.
          if (x < right - RING && Math.abs(y - (top + RING / 2)) > BUBBLE_H / 2) continue;
          pts.push([Math.min(x, vw - 1), Math.min(y, vh - 1)]);
        }
      }
      const hit = pts.some(([x, y]) => document.elementsFromPoint(x, y).some((el) => main.contains(el) && isContent(el, x, y, pageBg)));
      setCovers(hit);
    };
    const check = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    check();
    main.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    // Slides and fades (the Dashboard / Timeline switch) move content without a resize or a DOM change:
    // measure again once they end. Owls on the page animate on their own and never move content.
    const onTransition = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest('.owl'))) check();
    };
    main.addEventListener('transitionend', onTransition);
    main.addEventListener('transitioncancel', onTransition);
    const ro = new ResizeObserver(check);
    ro.observe(main);
    // Owls on the page animate by changing styles: those changes never move content, so skip them.
    const mo = new MutationObserver((records) => {
      if (records.some((r) => !(r.target instanceof Element && r.target.closest('.owl')))) check();
    });
    mo.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    // Page transitions fade in; measure again once they have settled.
    const late = window.setTimeout(check, 400);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(late);
      main.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
      main.removeEventListener('transitionend', onTransition);
      main.removeEventListener('transitioncancel', onTransition);
      ro.disconnect();
      mo.disconnect();
    };
  }, [withBubble, enabled]);
  return covers;
}
