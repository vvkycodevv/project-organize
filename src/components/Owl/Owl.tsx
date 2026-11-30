import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import owlSvg from '../../assets/owl/owl.svg?raw';
import { ANIMATED_LAYERS, poseStyles, type PoseName } from './owlPoses';
import { usePrefersReducedMotion } from '../../lib/usePrefersReducedMotion';
import './Owl.css';

export type OwlMood = 'idle' | 'hungry' | 'eating' | 'happy' | 'sorted' | 'confused';

/*
 * Timings copied from the Mascot variant reactions in Figma:
 * each step = [pose, transition ms, easing, delay before the next step ms].
 * "After delay" timers start once the incoming Smart Animate has finished.
 */
type Ease = 'inOut' | 'out' | 'linear';
type Step = readonly [PoseName, number, Ease, number];
type Loop = { start: PoseName; startHold: number; steps: readonly Step[]; then?: OwlMood };

// Figma's own Smart Animate curves, kept literal so UI easing changes don't alter the owl.
const EASE: Record<Ease, string> = {
  inOut: 'cubic-bezier(0.42, 0, 0.58, 1)',
  out: 'cubic-bezier(0, 0, 0.58, 1)',
  linear: 'linear',
};

const BREATHE = 1250;

/*
 * Resting moods breathe for a couple of cycles and then hold still, so the owl doesn't
 * move beside the content forever. Hover, a new mood or a drop wakes it again.
 * Hungry and Eating only run while a drag or a sort is in progress, so they keep looping.
 */
const SETTLE_AFTER: Partial<Record<OwlMood, number>> = { idle: 2, confused: 2, happy: 3 };

const LOOPS: Record<OwlMood, Loop> = {
  idle: {
    start: 'Idle',
    startHold: 1,
    steps: [
      ['Idle Up', BREATHE, 'inOut', 1],
      ['Idle Mid', BREATHE, 'inOut', 1],
      ['Idle Up 2', BREATHE, 'inOut', 1],
      ['Idle Rest', BREATHE, 'inOut', 1],
      ['Idle Blink', 70, 'out', 30],
      ['Idle', 80, 'out', 1],
    ],
  },
  confused: {
    start: 'Confused',
    startHold: 1,
    steps: [
      ['Confused Up', BREATHE, 'inOut', 1],
      ['Confused Mid', BREATHE, 'inOut', 1],
      ['Confused Up 2', BREATHE, 'inOut', 1],
      ['Confused Rest', BREATHE, 'inOut', 1],
      ['Confused Blink', 70, 'out', 30],
      ['Confused', 80, 'out', 1],
    ],
  },
  hungry: {
    start: 'Hungry',
    startHold: 600,
    steps: [
      ['Hungry Up', 500, 'out', 1],
      ['Hungry', 900, 'inOut', 600],
    ],
  },
  eating: {
    start: 'Eating',
    startHold: 100,
    steps: [
      ['Eating Chew', 180, 'inOut', 1],
      ['Eating Mid', 180, 'inOut', 1],
      ['Eating Chew 2', 180, 'inOut', 1],
      ['Eating Rest', 220, 'inOut', 700],
      ['Eating', 0, 'linear', 100],
    ],
  },
  happy: {
    start: 'Happy',
    startHold: 1,
    steps: [
      ['Happy Up', BREATHE, 'inOut', 1],
      ['Happy', BREATHE, 'inOut', 1],
    ],
  },
  sorted: {
    start: 'Sorted',
    startHold: 1,
    steps: [
      ['Sorted Land', 120, 'out', 1],
      ['Sorted Wiggle L', 180, 'inOut', 1],
      ['Sorted Wiggle R', 220, 'inOut', 1],
      ['Sorted Settle', 200, 'inOut', 900],
      ['Idle', 450, 'inOut', 1],
    ],
    then: 'idle',
  },
};

/** Hover on the idle family: Flap (140 ease-out) -> Flap Settle (220 in-out); leave -> Idle (300 in-out). */
const IDLE_FAMILY = new Set<OwlMood>(['idle']);

type OwlProps = {
  mood?: OwlMood;
  /** Rendered width/height in px. Figma uses 100 (drop target), 160, 190, 200 and 320. */
  size?: number;
  /** Wing flap on hover (Idle only), as in the prototype. */
  interactive?: boolean;
  /** Optional transition used when the mood changes while mounted. */
  moodTransitionMs?: number;
  className?: string;
  label?: string;
};

export function Owl({ mood = 'idle', size = 200, interactive = true, moodTransitionMs = 300, className, label }: OwlProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const layersRef = useRef<Map<string, SVGGElement>>(new Map());
  const timerRef = useRef<number | undefined>(undefined);
  const hoverRef = useRef(false);
  const cyclesRef = useRef(0);
  const moodRef = useRef<OwlMood>(mood);
  const firstRef = useRef(true);
  const reduced = usePrefersReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  // Each owl gets its own clip-path id, otherwise every instance points at the first one.
  const svg = useMemo(() => owlSvg.replaceAll('owl-art-clip', `owl-art-clip-${uid}`), [uid]);

  const applyPose = (pose: PoseName, ms: number, ease: Ease) => {
    const host = hostRef.current;
    if (!host) return;
    host.style.setProperty('--owl-dur', `${ms}ms`);
    host.style.setProperty('--owl-ease', EASE[ease]);
    const styles = poseStyles(pose);
    for (const [slug, el] of layersRef.current) {
      const s = styles.get(slug);
      if (!s) continue;
      el.style.transform = s.transform;
      el.style.opacity = s.opacity;
    }
  };

  const clear = () => {
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
  };

  const runLoop = (m: OwlMood, i: number) => {
    const loop = LOOPS[m];
    const step = loop.steps[i];
    applyPose(step[0], step[1], step[2]);
    const next = i + 1;
    timerRef.current = window.setTimeout(() => {
      if (next < loop.steps.length) return runLoop(m, next);
      if (loop.then) return startMood(loop.then, 0, true);
      cyclesRef.current += 1;
      const limit = SETTLE_AFTER[m];
      if (limit !== undefined && cyclesRef.current >= limit) {
        // Every resting loop ends on its start pose, so holding here is seamless.
        timerRef.current = undefined;
        return;
      }
      runLoop(m, 0);
    }, step[1] + step[3]);
  };

  const startMood = (m: OwlMood, enterMs: number, continuing = false) => {
    clear();
    cyclesRef.current = 0;
    moodRef.current = m;
    const loop = LOOPS[m];
    if (!continuing) applyPose(loop.start, enterMs, 'inOut');
    if (reduced) return;
    timerRef.current = window.setTimeout(() => runLoop(m, 0), enterMs + loop.startHold);
  };

  // Collect the animated layers once and set the first pose without a transition.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const map = new Map<string, SVGGElement>();
    const wanted = new Set(ANIMATED_LAYERS);
    host.querySelectorAll<SVGGElement>('[data-l]').forEach((el) => {
      const slug = el.dataset.l;
      if (slug && wanted.has(slug)) map.set(slug, el);
    });
    layersRef.current = map;
    applyPose(LOOPS[mood].start, 0, 'linear');
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const enter = firstRef.current ? 0 : moodTransitionMs;
    firstRef.current = false;
    hoverRef.current = false;
    startMood(mood, enter, enter === 0);
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood, reduced]);

  const canFlap = interactive && !reduced;

  const onEnter = () => {
    if (!canFlap || !IDLE_FAMILY.has(moodRef.current)) return;
    hoverRef.current = true;
    clear();
    applyPose('Flap', 140, 'out');
    timerRef.current = window.setTimeout(() => {
      if (hoverRef.current) applyPose('Flap Settle', 220, 'inOut');
    }, 141);
  };

  const onLeave = () => {
    if (!hoverRef.current) return;
    hoverRef.current = false;
    clear();
    applyPose('Idle', 300, 'inOut');
    timerRef.current = window.setTimeout(() => runLoop('idle', 0), 301);
  };

  return (
    <div
      ref={hostRef}
      className={`owl${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
