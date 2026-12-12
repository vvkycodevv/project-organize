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
 *
 * A page can set text side by side (two columns, two text boxes on a slide, table cells), and the layer keeps it in
 * reading order: all of one column, then the next. So the text on one row of the page is not one line. A line is
 * runs that follow each other in the layer along a row with no wide gap between them, and lines stacked one under
 * the next make a block (a column, or a paragraph of one). The pointer goes to the block with the line nearest to
 * it, so a press in a column's margin, beside a short line or below a column stays in that column, and a triple
 * click selects the line in that column only.
 */

type Box = { left: number; right: number; top: number; bottom: number };
type Run = Box & { node: Text };
/** Runs that follow each other in the layer along one row (a line of one column), in layer order. */
type Line = Box & { runs: Run[] };
/** Lines stacked one under the next, top to bottom: a column, or a paragraph of one. */
type Block = Line[];
type Point = { node: Text; offset: number };

const height = (b: Box) => b.bottom - b.top;
/** Whether two boxes are on one row: they overlap by at least half the height of the shorter one. */
const sameRow = (a: Box, b: Box) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= Math.min(height(a), height(b)) / 2;

/** The layer's text as blocks of lines, in layer coordinates. */
function readBlocks(layer: HTMLElement): Block[] {
  const box = layer.getBoundingClientRect();
  const lines: Line[] = [];
  let line: Line | null = null;
  for (const span of layer.querySelectorAll('span')) {
    const node = span.firstChild;
    // The spaces pdf.js puts between runs are nothing to point at. Text turned on its side (a label up a paper's
    // margin) is on no row: its box would make one line of every line beside it.
    if (!(node instanceof Text) || !node.data.trim()) continue;
    const angle = parseFloat(span.style.getPropertyValue('--rotate')) || 0;
    if (Math.abs(Math.sin((angle * Math.PI) / 180)) > Math.SQRT1_2) continue;
    const r = span.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const run: Run = { node, left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top };
    // A run goes on the line before it when it is on that row and close to the line's last run, on either side. The
    // next column starts a new row in the layer; a gap of two line heights is a gutter or the space between cells.
    const last = line?.runs[line.runs.length - 1];
    const gap = last ? Math.max(run.left - last.right, last.left - run.right) : Infinity;
    if (line && last && sameRow(line, run) && gap < 2 * Math.max(height(last), height(run))) {
      line.runs.push(run);
      line.left = Math.min(line.left, run.left);
      line.right = Math.max(line.right, run.right);
      line.top = Math.min(line.top, run.top);
      line.bottom = Math.max(line.bottom, run.bottom);
    } else {
      line = { runs: [run], left: run.left, right: run.right, top: run.top, bottom: run.bottom };
      lines.push(line);
    }
  }
  // Blocks, from the top: a line goes under the block whose last line is just above it (at most a line's height
  // between them) and overlaps it sideways, so columns side by side stay apart.
  const blocks: Block[] = [];
  for (const l of lines.sort((a, b) => a.top - b.top || a.left - b.left)) {
    let into: Block | null = null;
    let nearest = Infinity;
    for (const block of blocks) {
      const above = block[block.length - 1];
      const gap = l.top - above.bottom;
      if (sameRow(above, l) || gap > Math.max(height(above), height(l))) continue;
      if (l.left >= above.right || l.right <= above.left) continue;
      if (gap < nearest) {
        into = block;
        nearest = gap;
      }
    }
    if (into) into.push(l);
    else blocks.push([l]);
  }
  return blocks;
}

/**
 * Where (x, y) falls in the text: the line at that height in the block with the line nearest to it, or past the
 * start or the end of that block (more than half a line above its first line or below its last).
 */
function placeAt(blocks: Block[], x: number, y: number): { line: Line; past: 'start' | 'end' | null } {
  let block = blocks[0];
  let best = Infinity;
  for (const b of blocks) {
    for (const l of b) {
      const d = Math.hypot(Math.max(l.left - x, 0, x - l.right), Math.max(l.top - y, 0, y - l.bottom));
      if (d < best) {
        best = d;
        block = b;
      }
    }
  }
  const first = block[0];
  const last = block[block.length - 1];
  if (y < first.top - height(first) / 2) return { line: first, past: 'start' };
  if (y > last.bottom + height(last) / 2) return { line: last, past: 'end' };
  // The space between two lines goes half to each.
  let i = 0;
  while (i < block.length - 1 && y >= (block[i].bottom + block[i + 1].top) / 2) i++;
  return { line: block[i], past: null };
}

const startOf = (line: Line): Point => ({ node: line.runs[0].node, offset: 0 });
const endOf = (line: Line): Point => {
  const run = line.runs[line.runs.length - 1];
  return { node: run.node, offset: run.node.data.length };
};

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

/** The text position nearest to (x, y), in layer coordinates. Above a block is its start, below it its end. */
function pointNear(layer: HTMLElement, blocks: Block[], x: number, y: number): Point {
  const { line, past } = placeAt(blocks, x, y);
  if (past === 'start') return startOf(line);
  if (past === 'end') return endOf(line);
  // The run x is on, or past the end of (the line's end, or a gap before the next run): the one starting last before x.
  let run: Run | null = null;
  for (const r of line.runs) if (r.left <= x && (!run || r.left > run.left)) run = r;
  if (!run) {
    const first = line.runs.reduce((a, r) => (r.left < a.left ? r : a));
    return { node: first.node, offset: 0 };
  }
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
    const blocks = readBlocks(layer);
    if (!blocks.length) return;
    const sel = window.getSelection();
    if (!sel) return;
    e.preventDefault();
    // As a press on the page would: whatever had focus (the note being typed) lets go of it.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();

    const at = (cx: number, cy: number) => {
      const box = layer.getBoundingClientRect();
      return pointNear(layer, blocks, cx - box.left, cy - box.top);
    };

    if (e.detail >= 3) {
      // The line under the pointer, in its column only.
      const box = layer.getBoundingClientRect();
      const { line } = placeAt(blocks, e.clientX - box.left, e.clientY - box.top);
      const [from, to] = [startOf(line), endOf(line)];
      sel.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
      return;
    }

    // Shift extends a selection already on this page from its anchor.
    const keep = e.shiftKey && !sel.isCollapsed && sel.anchorNode && layer.contains(sel.anchorNode);
    const anchor: Point = keep ? { node: sel.anchorNode as Text, offset: sel.anchorOffset } : at(e.clientX, e.clientY);
    if (keep) {
      const focus = at(e.clientX, e.clientY);
      sel.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    } else sel.removeAllRanges();

    const scroller = scrollerOf(layer);
    const start = { x: e.clientX, y: e.clientY };
    let last = start;
    let moved = !!keep;
    let frame = 0;

    const update = () => {
      const focus = at(last.x, last.y);
      sel.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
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
