/**
 * Mouse selection on a pdf.js text layer that always follows the text.
 *
 * The layer is invisible text runs (absolutely placed spans) with blank space between them. The browser's own
 * drag selection gets lost in that space: a drag that starts in a margin or between two lines selects nothing
 * or jumps to the top of the page, a drag that ends below the text can drop the selection, and at small zoom
 * levels a press on the edge of a letter misses. Here a mouse drag anywhere on the page selects from the text
 * nearest to where it started to the text nearest to the pointer (scrolling the page when the pointer leaves
 * it), and a triple click selects the whole line. Double clicks (a word), touch and the keyboard keep the
 * browser's own selection.
 */

type Run = { node: Text; left: number; right: number; top: number; bottom: number };
type Line = { runs: Run[]; left: number; right: number; top: number; bottom: number };
type Point = { node: Text; offset: number };

/** The layer's text runs, grouped into lines in reading order, in layer coordinates. */
function readLines(layer: HTMLElement): Line[] {
  const box = layer.getBoundingClientRect();
  const runs: Run[] = [];
  for (const span of layer.querySelectorAll('span')) {
    const node = span.firstChild;
    if (!(node instanceof Text) || !node.data.length) continue;
    const r = span.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    runs.push({ node, left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top });
  }
  runs.sort((a, b) => a.top + a.bottom - (b.top + b.bottom));
  const lines: Line[] = [];
  for (const run of runs) {
    const mid = (run.top + run.bottom) / 2;
    const line = lines.at(-1);
    if (line && mid >= line.top && mid <= line.bottom) {
      line.runs.push(run);
      line.left = Math.min(line.left, run.left);
      line.right = Math.max(line.right, run.right);
      line.top = Math.min(line.top, run.top);
      line.bottom = Math.max(line.bottom, run.bottom);
    } else lines.push({ runs: [run], left: run.left, right: run.right, top: run.top, bottom: run.bottom });
  }
  for (const line of lines) line.runs.sort((a, b) => a.left - b.left);
  return lines;
}

/** The line at height y, else the nearest one. */
function lineAt(lines: Line[], y: number): Line {
  let best = lines[0];
  let bestDist = Infinity;
  for (const line of lines) {
    const dist = y < line.top ? line.top - y : y > line.bottom ? y - line.bottom : 0;
    if (dist < bestDist) {
      best = line;
      bestDist = dist;
    }
  }
  return best;
}

/** The character boundary in `run` closest to x (layer coordinates). */
function offsetIn(run: Run, x: number, layerLeft: number): number {
  const range = document.createRange();
  const n = run.node.data.length;
  for (let k = 0; k < n; k++) {
    range.setStart(run.node, k);
    range.setEnd(run.node, k + 1);
    const r = range.getBoundingClientRect();
    if (x < r.left - layerLeft + r.width / 2) return k;
  }
  return n;
}

/** The text position nearest to (x, y), in layer coordinates. Above the text is its start, below it its end. */
function pointNear(layer: HTMLElement, lines: Line[], x: number, y: number): Point | null {
  if (!lines.length) return null;
  const first = lines[0];
  const last = lines[lines.length - 1];
  if (y < first.top) return { node: first.runs[0].node, offset: 0 };
  if (y > last.bottom) {
    const run = last.runs[last.runs.length - 1];
    return { node: run.node, offset: run.node.data.length };
  }
  const line = lineAt(lines, y);
  if (x <= line.left) return { node: line.runs[0].node, offset: 0 };
  // Past a run's end (the line's end, or a gap before the next run): the end of that run.
  let run = line.runs[0];
  for (const r of line.runs) if (r.left <= x) run = r;
  if (x >= run.right) return { node: run.node, offset: run.node.data.length };
  return { node: run.node, offset: offsetIn(run, x, layer.getBoundingClientRect().left) };
}

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(p);
    if (/(auto|scroll)/.test(overflowX + overflowY)) return p;
  }
  return null;
}

/** Turns on the selection described above for one rendered text layer. */
export function enableTextSelection(layer: HTMLElement) {
  let pointerType = 'mouse';
  layer.addEventListener('pointerdown', (e) => {
    pointerType = e.pointerType;
  });

  layer.addEventListener('mousedown', (e) => {
    // Right clicks (the menu with Copy), touch (long press and handles) and double clicks (a word) stay native.
    if (e.button !== 0 || pointerType !== 'mouse' || e.detail === 2 || e.ctrlKey || e.metaKey || e.altKey) return;
    const lines = readLines(layer);
    if (!lines.length) return;
    const sel = window.getSelection();
    if (!sel) return;
    e.preventDefault();
    // As a press on the page would: whatever had focus (the note being typed) lets go of it.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();

    const at = (cx: number, cy: number) => {
      const box = layer.getBoundingClientRect();
      return pointNear(layer, lines, cx - box.left, cy - box.top);
    };

    if (e.detail >= 3) {
      const box = layer.getBoundingClientRect();
      const line = lineAt(lines, e.clientY - box.top);
      const end = line.runs[line.runs.length - 1].node;
      sel.setBaseAndExtent(line.runs[0].node, 0, end, end.data.length);
      return;
    }

    // Shift extends a selection already on this page from its anchor.
    const keep = e.shiftKey && !sel.isCollapsed && sel.anchorNode && layer.contains(sel.anchorNode);
    const anchor: Point | null = keep ? { node: sel.anchorNode as Text, offset: sel.anchorOffset } : at(e.clientX, e.clientY);
    if (!anchor) return;
    if (keep) {
      const focus = at(e.clientX, e.clientY);
      if (focus) sel.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    } else sel.removeAllRanges();

    const scroller = scrollerOf(layer);
    const start = { x: e.clientX, y: e.clientY };
    let last = start;
    let moved = !!keep;
    let frame = 0;

    const update = () => {
      const focus = at(last.x, last.y);
      if (focus) sel.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    };
    // While the pointer is outside the page's scroller, scroll towards it (faster the further out it is).
    const tick = () => {
      frame = 0;
      if (!scroller) return;
      const r = scroller.getBoundingClientRect();
      const dy = last.y < r.top ? last.y - r.top : last.y > r.bottom ? last.y - r.bottom : 0;
      const dx = last.x < r.left ? last.x - r.left : last.x > r.right ? last.x - r.right : 0;
      if (!dx && !dy) return;
      const step = (d: number) => Math.sign(d) * Math.min(24, Math.ceil(Math.abs(d) / 4));
      const before = [scroller.scrollLeft, scroller.scrollTop];
      scroller.scrollBy(step(dx), step(dy));
      if (scroller.scrollLeft === before[0] && scroller.scrollTop === before[1]) return;
      update();
      frame = requestAnimationFrame(tick);
    };
    const onMove = (m: MouseEvent) => {
      last = { x: m.clientX, y: m.clientY };
      if (!moved && Math.hypot(last.x - start.x, last.y - start.y) < 3) return;
      moved = true;
      update();
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const onUp = () => {
      // A click without a drag leaves the caret there, as the browser would (caret browsing, Shift+arrow keys).
      if (!moved) sel.collapse(anchor.node, anchor.offset);
      cancelAnimationFrame(frame);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('blur', onUp);
    };
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('blur', onUp);
  });
}
