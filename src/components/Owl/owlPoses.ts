/**
 * Pose table for the owl rig, extracted read-only from the Figma Mascot
 * component set (43:672). Every variant shares the same layer tree; a pose is
 * the per-layer offset / rotation / scale / opacity of one variant.
 *
 * Each animated layer gets one CSS transform with a fixed function list, so a
 * CSS transition interpolates x, y, rotation and size linearly, the same way
 * Figma Smart Animate does between variants.
 */
import data from '../../assets/owl/owl-poses.json';

type NodeBase = { p: [number, number, number]; b: [number, number, number, number, number, number] };
type PoseValue = [number, number, number, number, number, number]; // x, y, rotate(deg, CSS), scaleX, scaleY, opacity
type PoseData = { nodes: Record<string, NodeBase>; poses: Record<string, Record<string, PoseValue>> };

const owlData = data as unknown as PoseData;

export type PoseName =
  | 'Idle' | 'Idle Up' | 'Idle Mid' | 'Idle Up 2' | 'Idle Rest' | 'Idle Blink'
  | 'Flap' | 'Flap Settle'
  | 'Hungry' | 'Hungry Up'
  | 'Eating' | 'Eating Chew' | 'Eating Mid' | 'Eating Chew 2' | 'Eating Rest'
  | 'Happy' | 'Happy Up'
  | 'Sorted' | 'Sorted Land' | 'Sorted Wiggle L' | 'Sorted Wiggle R' | 'Sorted Settle'
  | 'Confused' | 'Confused Up' | 'Confused Mid' | 'Confused Up 2' | 'Confused Rest' | 'Confused Blink';

export type LayerStyle = { transform: string; opacity: string };

function transformFor(node: NodeBase, v: PoseValue): string {
  const [px, py, pr] = node.p;
  const [x0, y0, r0] = node.b;
  const [x, y, r, sx, sy] = v;
  return (
    `translate(${px}px, ${py}px) rotate(${pr}deg) ` +
    `translate(${x}px, ${y}px) rotate(${r}deg) scale(${sx}, ${sy}) ` +
    `rotate(${-r0}deg) translate(${-x0}px, ${-y0}px) ` +
    `rotate(${-pr}deg) translate(${-px}px, ${-py}px)`
  );
}

export const ANIMATED_LAYERS = Object.keys(owlData.nodes);

const cache = new Map<string, Map<string, LayerStyle>>();

/** Style for every animated layer in a pose (layers not listed in a pose sit at their Idle value). */
export function poseStyles(pose: PoseName): Map<string, LayerStyle> {
  const hit = cache.get(pose);
  if (hit) return hit;
  const entries = owlData.poses[pose] ?? {};
  const out = new Map<string, LayerStyle>();
  for (const slug of ANIMATED_LAYERS) {
    const node = owlData.nodes[slug];
    const v = entries[slug] ?? node.b;
    out.set(slug, { transform: transformFor(node, v), opacity: String(v[5]) });
  }
  cache.set(pose, out);
  return out;
}
