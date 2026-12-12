/**
 * Passages on the viewer's page: reading the student's selection as a passage to link, and finding a linked
 * passage again to highlight it. The page's text is the PDF text layer or a text page (DOCX, PPTX, MD);
 * demo documents draw placeholder lines and have none.
 */

/** Longest linked passage, the ellipsis included (the passage input has the same maxLength). */
export const QUOTE_MAX = 240;

/** A long passage is cut at a word and ends in "…", so it never stops mid-word without a sign. */
export function shortQuote(text: string): string {
  if (text.length <= QUOTE_MAX) return text;
  const cut = text.slice(0, QUOTE_MAX - 1);
  return `${(/\s/.test(text[QUOTE_MAX - 1]) ? cut : cut.replace(/\s+\S*$/, '')).trimEnd()}…`;
}

/** The text of the page on screen in the viewer, or null (a demo page, or still loading). */
export function pageHost(root: ParentNode = document): HTMLElement | null {
  return root.querySelector<HTMLElement>('.viewer__stage .textLayer, .viewer__stage .text-page:not(.text-page--empty)');
}

/** The part of `range` that lies on `host`'s text, or null when none of it does. */
export function clipToHost(range: Range, host: HTMLElement): Range | null {
  if (!range.intersectsNode(host)) return null;
  const page = document.createRange();
  page.selectNodeContents(host);
  if (range.compareBoundaryPoints(Range.START_TO_START, page) > 0) page.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, page) < 0) page.setEnd(range.endContainer, range.endOffset);
  return page.collapsed ? null : page;
}

/** The page's characters without white space, and the text node and offset each one comes from. */
function textMap(host: HTMLElement): { text: string; at: [Text, number][] } {
  let text = '';
  const at: [Text, number][] = [];
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const data = n.data;
    for (let i = 0; i < data.length; i++) {
      if (/\s/.test(data[i])) continue;
      text += data[i];
      at.push([n, i]);
    }
  }
  return { text, at };
}

/** What a passage is matched by: its characters without white space or the "…" of a shortened passage. */
const keyOf = (quote: string) => quote.replace(/…$/, '').replace(/\s+/g, '');

/** Where `key` starts in `text`, every time (overlaps included). */
function matches(text: string, key: string): number[] {
  const out: number[] = [];
  if (!key) return out;
  for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + 1)) out.push(i);
  return out;
}

export type PickedPassage = {
  /** The passage as linked: one line, shortened to QUOTE_MAX. */
  quote: string;
  /** Which match of the passage on its page was picked (0: the first), so the same words elsewhere are not shown. */
  at: number;
};

/**
 * The part of the current selection that lies on the page's own text, as a passage to link, or null when none
 * of it does. A drag that runs past the page is trimmed to the page, so marker digits, the page number and the
 * notes panel's own words never become a linked passage (the selection on screen shrinks to match).
 */
export function pageSelection(): PickedPassage | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const host = pageHost();
  const range = host && clipToHost(sel.getRangeAt(0), host);
  if (!host || !range) return null;
  // Read through the selection, which keeps the page's line breaks as spaces.
  sel.removeAllRanges();
  sel.addRange(range);
  const quote = shortQuote(sel.toString().replace(/\s+/g, ' ').trim());
  if (!quote) return null;
  // The match that starts where the selection does.
  const map = textMap(host);
  let start = map.at.findIndex(([node, offset]) => range.comparePoint(node, offset) >= 0);
  if (start < 0) start = map.text.length;
  const at = matches(map.text, keyOf(quote)).filter((i) => i < start).length;
  return { quote, at };
}

/**
 * The linked passage on the page, as a range over its text: the `at`-th match (the first when there are fewer),
 * matched without white space, then ignoring letter case (a passage typed by hand). Null when it is not there.
 */
export function findPassage(host: HTMLElement, quote: string, at = 0): Range | null {
  const key = keyOf(quote);
  if (!key) return null;
  const map = textMap(host);
  let hits = matches(map.text, key);
  if (!hits.length) hits = matches(map.text.toLowerCase(), key.toLowerCase());
  if (!hits.length) return null;
  const first = hits[Math.min(at, hits.length - 1)];
  const [startNode, startOffset] = map.at[first];
  const [endNode, endOffset] = map.at[first + key.length - 1];
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset + 1);
  return range;
}

/** The boxes of a range's text, line by line (one per text node part), without empty ones. */
export function textRects(range: Range): DOMRect[] {
  const out: DOMRect[] = [];
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(root.nodeType === Node.TEXT_NODE ? root.parentNode ?? root : root, NodeFilter.SHOW_TEXT);
  const part = document.createRange();
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(n)) continue;
    const from = n === range.startContainer ? range.startOffset : 0;
    const to = n === range.endContainer ? range.endOffset : n.data.length;
    if (to <= from || !n.data.slice(from, to).trim()) continue;
    part.setStart(n, from);
    part.setEnd(n, to);
    for (const r of part.getClientRects()) if (r.width > 0.5 && r.height > 0.5) out.push(r);
  }
  return out;
}
