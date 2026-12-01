/**
 * Local full-text search for 2.12 Search: titles, file names, module code/name,
 * notes and the extracted page text. Case-insensitive, every word must match.
 * Text is compared in one Unicode form (NFC) and "ß" matches "ss", so "Grössenordnungen"
 * finds "Größenordnungen" and decomposed umlauts from PDFs match typed ones.
 */
import type { Doc, FileKind, Module } from '../../state/types';
import { addDays, mondayOf } from '../../lib/dates';

export type DateFilter = 'any' | 'week' | 'last4' | 'semester';
export type KindFilter = 'all' | FileKind;

export interface SearchFilters {
  module: string; // 'all' or a module code
  kind: KindFilter;
  date: DateFilter;
}

export const NO_FILTERS: SearchFilters = { module: 'all', kind: 'all', date: 'any' };

export interface SearchMatch {
  /** Where the hit is: a page, a note, or a field (title / file name / module). */
  where: 'page' | 'note' | 'title' | 'file' | 'module';
  page: number | null;
  label: string;
  snippet: string;
  /** The note a note hit is in (the viewer scrolls to it). */
  noteId?: string;
}

export interface SearchResult {
  doc: Doc;
  score: number;
  /** Page and note hits (the "Matches" list in the preview). */
  matches: SearchMatch[];
  /**
   * The title, file name or module rows that hold query words: shown when no page or note
   * matched, or when some words were only found there (e.g. "likelihood ITPRB").
   */
  fieldMatches: SearchMatch[];
  /** Page to preview: the first page with a hit, or 1. */
  previewPage: number;
}

/** The form text is compared in: NFC, lower case, "ß" as "ss". */
export function fold(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/ß/g, 'ss');
}

export function searchWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

export function dateRange(f: DateFilter, today: string, semesterStart: string, weeks: number): [string, string] | null {
  if (f === 'week') {
    const s = mondayOf(today);
    return [s, addDays(s, 6)];
  }
  if (f === 'last4') return [addDays(today, -27), today];
  if (f === 'semester' && semesterStart) {
    const s = mondayOf(semesterStart);
    return [s, addDays(s, Math.max(1, weeks) * 7 - 1)];
  }
  return null;
}

export function applyFilters(docs: Doc[], f: SearchFilters, range: [string, string] | null): Doc[] {
  return docs.filter(
    (d) =>
      (f.module === 'all' || d.module === f.module) &&
      (f.kind === 'all' || d.kind === f.kind) &&
      (!range || (d.date >= range[0] && d.date <= range[1])),
  );
}

const STOP = new Set(['a', 'an', 'and', 'or', 'the', 'to', 'of', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'is', 'are', 'und', 'der', 'die', 'das', 'im', 'mit']);

/** A line that starts a new item: a bullet or dash, "1." or "2)", "a)". */
const ITEM_START = /^(?:[•◦▪▫‣∙○●■□►▸➢✓✔–—*+-]\s|\(?\d{1,3}[.)]\s|\(?[a-z][.)]\s)/iu;

/** True when the text ends in a way no writer ends a line: on a comma, a hyphen or a word like "and". */
function cutShort(text: string): boolean {
  const t = text.trimEnd();
  if (/[,;(]$|\p{L}-$/u.test(t)) return true;
  const last = t.match(/\p{L}+$/u)?.[0].toLowerCase();
  return !!last && STOP.has(last);
}

/**
 * True when the break between two lines is only where the layout wrapped a sentence (PDF text
 * breaks at every printed line; Markdown is often wrapped by hand). A line that ends a sentence,
 * and a line that starts an item, keep their break.
 */
function softBreak(line: string, next: string): boolean {
  const a = line.trimEnd();
  const b = next.trimStart();
  if (!a || !b || ITEM_START.test(b)) return false;
  if (/[.!?:]["'”’»)\]]*$/u.test(a)) return false;
  return /^\p{Ll}/u.test(b) || cutShort(a);
}

/** Two wrapped lines as one ("estimate" + "varies", "well-" + "known"). */
const joinWrapped = (a: string, b: string) => (/\p{L}-$/u.test(a.trimEnd()) ? a.trimEnd() + b.trimStart() : `${a.trimEnd()} ${b.trimStart()}`);

/** Lines the layout wrapped, joined back into the sentence they belong to. */
export function joinSoftWraps(text: string): string {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (out.length && softBreak(out[out.length - 1], line)) out[out.length - 1] = joinWrapped(out[out.length - 1], line);
    else out.push(line);
  }
  return out.join('\n');
}

const MD_RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const MD_LEAD = /^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d{1,3}[.)]\s+|\[[ xX]\]\s+)/;
const MD_FENCE = /^\s*(`{3,}|~{3,})/;

/** One line of Markdown without emphasis, link and code markup. Code spans keep their text as written. */
function inlinePlain(line: string): string {
  const code: string[] = [];
  return line
    .replace(/(`+)(.+?)\1(?!`)/g, (_, _ticks: string, inner: string) => `\uE000${code.push(inner) - 1}\uE001`)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+/g, '')
    .replace(/(\*\*|__)(?=\S)(.*?\S)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}*])\*(?=\S)([^*]*?\S)\*(?![\p{L}\p{N}*])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/\uE000(\d+)\uE001/g, (_, i: string) => code[Number(i)]);
}

/**
 * Markdown as plain text: no heading, list, quote or rule markers, no emphasis or code ticks,
 * link and image text only. Code (spans and fenced blocks) stays as written. Lines wrapped by
 * hand inside a paragraph or list item are joined; other line breaks stay, so snippets can keep
 * to one item.
 */
export function plainMarkdown(text: string): string {
  const out: string[] = [];
  /** The last line is paragraph or item text that a wrapped line may continue. */
  let open = false;
  let fence = '';
  for (const line of text.split('\n')) {
    const f = line.match(MD_FENCE)?.[1];
    if (fence || f) {
      if (f && (!fence || (f[0] === fence[0] && f.length >= fence.length))) {
        fence = fence ? '' : f;
        out.push('');
      } else out.push(line);
      open = false;
      continue;
    }
    if (MD_RULE.test(line)) {
      out.push('');
      open = false;
      continue;
    }
    // Leading markers can stack ("> - [ ] item"), so strip them until none are left.
    let l = line;
    for (let prev = ''; prev !== l; ) {
      prev = l;
      l = l.replace(MD_LEAD, '');
    }
    const heading = /^\s*#{1,6}\s/.test(line);
    const table = /^\s*\|/.test(line);
    const marked = l.trim() !== line.trim();
    const plain = inlinePlain(heading ? l.replace(/\s+#+\s*$/, '') : l);
    if (open && !marked && !table && softBreak(out[out.length - 1], plain)) out[out.length - 1] = joinWrapped(out[out.length - 1], plain);
    else out.push(plain);
    open = !heading && !table && !!plain.trim();
  }
  return out.join('\n');
}

/** A folded copy of `text` and, for every folded character, its index in `text`. */
function foldWithIndex(text: string): { folded: string; index: number[] } {
  let folded = '';
  const index: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let f = text[i].toLowerCase();
    if (f === 'ß') f = 'ss';
    folded += f;
    for (let k = 0; k < f.length; k++) index.push(i);
  }
  index.push(text.length);
  return { folded, index };
}

/**
 * A short quote around the first hit, kept to the line it is on: a word of context before it
 * (two when the first is tiny, like "8:"), then up to ~52 characters, ending at the sentence
 * end or a word break. "…" marks where the quote was cut.
 */
export function snippetAround(raw: string, words: string[], max = 52): string {
  const text = raw.normalize('NFC');
  const { folded, index } = foldWithIndex(text);
  const phrase = words.join(' ');
  let hit = folded.indexOf(phrase);
  let hitLen = phrase.length;
  if (hit < 0) {
    const found = words.map((w): [number, number] => [folded.indexOf(w), w.length]).filter(([i]) => i >= 0);
    if (!found.length) return excerpt(text, 0, max);
    [hit, hitLen] = found.reduce((a, b) => (b[0] < a[0] ? b : a));
  }
  let at = index[hit];
  const hitEnd = index[Math.min(hit + hitLen, index.length - 1)];
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const nl = text.indexOf('\n', at);
  const lineEnd = nl < 0 ? text.length : nl;

  // Back to the start of the hit word, with any marks it starts with ("**kwargs", "(see"), but
  // not far: text without spaces (Chinese, a long link) would otherwise be quoted from its start.
  for (const hitAt = at; at > lineStart && hitAt - at < 24 && /\S/.test(text[at - 1]); ) at -= 1;
  // Context before the hit, in the same line and sentence.
  let start = at;
  for (let n = 0; n < 2; n++) {
    const m = text.slice(lineStart, start).match(/(\S+)(\s+)$/);
    if (!m || /[.!?]$/.test(m[1])) break;
    start -= m[0].length;
    if ((m[1].match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3) break;
  }

  let end = Math.max(hitEnd, Math.min(lineEnd, at + max));
  let complete = false;
  const sentence = text.slice(hitEnd, lineEnd).search(/[.!?](?=\s|$)/);
  if (sentence >= 0 && hitEnd + sentence <= end) {
    end = hitEnd + sentence;
    complete = true;
  } else if (end >= lineEnd) {
    end = lineEnd;
    // A line that stops on "and" or a comma goes on below it, so the quote is cut there.
    complete = !cutShort(text.slice(start, lineEnd));
  } else if (/\S/.test(text[end])) {
    const space = text.lastIndexOf(' ', end);
    if (space > hitEnd) end = space;
  }

  const tidy = (s: string) => s.replace(/[,;:(\s]+$/, '');
  let out = tidy(text.slice(start, end).replace(/\s+/g, ' ').trim());
  if (!complete) {
    // Drop dangling small words ("... and impact to" -> "... and impact"), never the hit itself.
    const keep = text.slice(start, hitEnd).replace(/\s+/g, ' ').trim().length;
    for (;;) {
      const m = out.match(/\s+(\S+)$/);
      if (!m || !STOP.has(m[1].toLowerCase()) || out.length - m[0].length < keep) break;
      out = tidy(out.slice(0, -m[0].length));
    }
  }
  const lead = start > lineStart && !/[.!?]\s*$/.test(text.slice(lineStart, start)) ? '…' : '';
  return `${lead}${out}${complete ? '' : '…'}`;
}

/** The start of the line at `from`, cut at a word break. */
function excerpt(text: string, from: number, max: number): string {
  const nl = text.indexOf('\n', from);
  const line = text.slice(from, nl < 0 ? text.length : nl).replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const cut = line.lastIndexOf(' ', max);
  return `${line.slice(0, cut > 0 ? cut : max)}…`;
}

/** Ignore a page's leading heading when it just repeats the document title (it already matched as the title). */
function pageBody(text: string, title: string): string {
  const m = text.match(/^\s*([^.!?\n]+)[.!?\n]\s*/);
  if (!m) return text;
  const head = fold(m[1].replace(/^[\s#>*+-]+/, '').trim());
  return head && fold(title).startsWith(head) ? text.slice(m[0].length) : text;
}

/** A page as it is searched and quoted, and (Markdown) the text as written, for literal searches like "## Decisions". */
interface ReadablePage {
  body: string;
  folded: string;
  raw?: { body: string; folded: string };
}

/**
 * Page texts as they are searched and quoted, per stored text array: NFC; PDF lines the layout
 * wrapped joined into sentences; Markdown as plain text.
 */
const readable = new WeakMap<string[], { title: string; pages: ReadablePage[] }>();
function readablePages(doc: Doc, stored: string[] | undefined): ReadablePage[] {
  if (!stored) return [];
  const hit = readable.get(stored);
  if (hit && hit.title === doc.title) return hit.pages;
  const pages = stored.map((p): ReadablePage => {
    const t = p.normalize('NFC');
    if (doc.kind === 'MD') {
      const body = pageBody(plainMarkdown(t), doc.title);
      const raw = pageBody(t, doc.title);
      return { body, folded: fold(body), raw: raw === body ? undefined : { body: raw, folded: fold(raw) } };
    }
    const body = doc.kind === 'PDF' ? joinSoftWraps(pageBody(t, doc.title)) : pageBody(t, doc.title);
    return { body, folded: fold(body) };
  });
  readable.set(stored, { title: doc.title, pages });
  return pages;
}

/** Folded search text per document, rebuilt only when the document or its page texts change. */
const haystacks = new WeakMap<Doc, { pages: string[] | undefined; mods: string; text: string }>();
function haystack(doc: Doc, moduleText: string, pages: string[] | undefined): string {
  const hit = haystacks.get(doc);
  if (hit && hit.pages === pages && hit.mods === moduleText) return hit.text;
  const notesText = doc.notes.map((n) => `${n.quote ?? ''} ${n.text}`).join('\n');
  const pageText = readablePages(doc, pages).flatMap((p) => (p.raw ? [p.body, p.raw.body] : [p.body]));
  const text = fold([doc.title, doc.fileName, moduleText, notesText, ...pageText].join('\n'));
  haystacks.set(doc, { pages, mods: moduleText, text });
  return text;
}

export function searchDocs(docs: Doc[], modules: Module[], texts: Map<string, string[]>, query: string): SearchResult[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const phrase = words.join(' ');
  const out: SearchResult[] = [];
  for (const doc of docs) {
    const mod = modules.find((m) => m.code === doc.module);
    const moduleText = mod ? `${mod.code} ${mod.name}` : (doc.module ?? '');
    const stored = texts.get(doc.id);
    const hay = haystack(doc, moduleText, stored);
    if (!words.every((w) => hay.includes(w))) continue;

    const title = fold(doc.title);
    const fileName = fold(doc.fileName);
    const moduleF = fold(moduleText);
    // Words found in the title, file name or module don't also have to be on the page.
    const inFields = words.filter((w) => title.includes(w) || fileName.includes(w) || moduleF.includes(w));
    const rest = words.filter((w) => !inFields.includes(w));
    const need = rest.length ? rest : words;

    const pages = readablePages(doc, stored);
    const notes = doc.notes.map((n) => {
      const t = `${n.quote ? `${n.quote}. ` : ''}${n.text}`;
      return { n, t, f: fold(t) };
    });
    const onPage = (p: ReadablePage, w: string) => p.folded.includes(w) || !!p.raw?.folded.includes(w);
    const pageMatch = (i: number, ws: string[]): SearchMatch => {
      const p = pages[i];
      // Quote the plain text, or the text as written when only that has the words ("## Decisions").
      const count = (f: string) => ws.filter((w) => f.includes(w)).length;
      const quote = p.raw && count(p.raw.folded) > count(p.folded) ? p.raw.body : p.body;
      return { where: 'page', page: i + 1, label: `Page ${i + 1}`, snippet: snippetAround(quote, ws) };
    };
    const noteMatch = (x: (typeof notes)[number], ws: string[]): SearchMatch => ({
      where: 'note',
      page: x.n.page,
      label: x.n.page ? `Note on page ${x.n.page}` : 'Note',
      snippet: snippetAround(x.t, ws),
      noteId: x.n.id,
    });

    const matches: SearchMatch[] = [];
    pages.forEach((p, i) => need.every((w) => onPage(p, w)) && matches.push(pageMatch(i, need)));
    for (const x of notes) if (need.every((w) => x.f.includes(w))) matches.push(noteMatch(x, need));
    if (!matches.length && rest.length) {
      // The words are spread over several pages or notes: list each one that has some of them.
      pages.forEach((p, i) => {
        const some = rest.filter((w) => onPage(p, w));
        if (some.length) matches.push(pageMatch(i, some));
      });
      for (const x of notes) {
        const some = rest.filter((w) => x.f.includes(w));
        if (some.length) matches.push(noteMatch(x, some));
      }
    }

    // Name the fields that hold the words not shown by a page or note match (title, then module, then file name).
    const fieldMatches: SearchMatch[] = [];
    if (inFields.length && (!matches.length || rest.length)) {
      let left = inFields;
      const field = (where: SearchMatch['where'], label: string, f: string, snippet: string) => {
        const got = left.filter((w) => f.includes(w));
        if (!got.length) return;
        fieldMatches.push({ where, page: null, label, snippet });
        left = left.filter((w) => !got.includes(w));
      };
      field('title', 'Title', title, doc.title);
      field('module', 'Module', moduleF, mod ? `${mod.code} (${mod.name})` : moduleText);
      field('file', 'File name', fileName, doc.fileName);
    }

    let score = title.includes(phrase) ? 10 : 0;
    for (const w of words) {
      if (title.includes(w)) score += 3;
      if (fileName.includes(w) || moduleF.includes(w)) score += 1;
    }
    score += Math.min(3, matches.length);

    const firstPage = matches.find((m) => m.where === 'page')?.page ?? 1;
    out.push({ doc, score, matches, fieldMatches, previewPage: firstPage });
  }
  return out.sort((a, b) => b.score - a.score || a.doc.date.localeCompare(b.doc.date) || a.doc.title.localeCompare(b.doc.title));
}
