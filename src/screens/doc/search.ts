/**
 * Local full-text search for 2.12 Search: titles, file names, module code/name,
 * notes and the extracted page text. Case-insensitive; every word must match.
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
  /** Where the hit is: a page, a note, or (when nothing inside matched) the title / file name / module. */
  where: 'page' | 'note' | 'title' | 'file' | 'module';
  page: number | null;
  label: string;
  snippet: string;
}

export interface SearchResult {
  doc: Doc;
  score: number;
  /** Page and note hits (the "Matches" list in the preview). */
  matches: SearchMatch[];
  /** Shown when no page or note matched. */
  fieldMatch: SearchMatch | null;
  /** Page to preview: the first page with a hit, or 1. */
  previewPage: number;
}

export function searchWords(query: string): string[] {
  return query
    .normalize('NFC')
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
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

const hasAll = (text: string, words: string[]) => {
  // PDFs often store umlauts decomposed ("u" + "¨"): compare in one Unicode form.
  const t = text.normalize('NFC').toLowerCase();
  return words.every((w) => t.includes(w));
};

const STOP = new Set(['a', 'an', 'and', 'or', 'the', 'to', 'of', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'is', 'are']);

/**
 * A short quote around the first hit: one word of context before it (same
 * sentence), then up to ~52 characters, ending at the sentence end or a word break.
 */
export function snippetAround(text: string, words: string[], max = 52): string {
  const lower = text.toLowerCase();
  const phrase = words.join(' ');
  let at = lower.indexOf(phrase);
  if (at < 0) {
    at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0));
    if (!Number.isFinite(at)) return text.slice(0, max).trim();
  }
  // Back to the start of the hit word.
  while (at > 0 && /\w/.test(text[at - 1])) at -= 1;
  // One word of context before, if it is in the same sentence.
  let start = at;
  const before = text.slice(0, at).match(/(\S+)\s+$/);
  if (before && !/[.!?]$/.test(before[1])) start = at - before[0].length;

  let end = at + max;
  const sentence = text.slice(at).search(/[.!?](\s|$)/);
  if (sentence >= 0 && at + sentence <= end) end = at + sentence;
  else if (end < text.length && /\S/.test(text[end])) {
    const space = text.lastIndexOf(' ', end);
    if (space > at) end = space;
  }
  let out = text.slice(start, end).trim().replace(/[,;:\s]+$/, '');
  // Drop dangling small words ("... and impact to" -> "... and impact").
  for (;;) {
    const m = out.match(/\s+(\S+)$/);
    if (!m || !STOP.has(m[1].toLowerCase())) break;
    out = out.slice(0, -m[0].length).replace(/[,;:\s]+$/, '');
  }
  return out.replace(/\s+/g, ' ');
}

/** Ignore a page's leading heading when it just repeats the document title (it already matched as the title). */
function pageBody(text: string, title: string): string {
  const m = text.match(/^\s*([^.!?\n]+)[.!?\n]\s*/);
  if (!m) return text;
  const head = m[1].trim().toLowerCase();
  return head && title.toLowerCase().startsWith(head) ? text.slice(m[0].length) : text;
}

/** Lower-cased search text per document, rebuilt only when the document or its page texts change. */
const haystacks = new WeakMap<Doc, { pages: string[] | undefined; mods: string; text: string }>();
function haystack(doc: Doc, moduleText: string, pages: string[] | undefined): string {
  const hit = haystacks.get(doc);
  if (hit && hit.pages === pages && hit.mods === moduleText) return hit.text;
  const notesText = doc.notes.map((n) => `${n.quote ?? ''} ${n.text}`).join('\n');
  const text = [doc.title, doc.fileName, moduleText, notesText, ...(pages ?? [])].join('\n').normalize('NFC').toLowerCase();
  haystacks.set(doc, { pages, mods: moduleText, text });
  return text;
}

export function searchDocs(docs: Doc[], modules: Module[], texts: Map<string, string[]>, query: string): SearchResult[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const out: SearchResult[] = [];
  for (const doc of docs) {
    const mod = modules.find((m) => m.code === doc.module);
    const moduleText = mod ? `${mod.code} ${mod.name}` : (doc.module ?? '');
    const stored = texts.get(doc.id);
    const pages = stored ?? [];
    const hay = haystack(doc, moduleText, stored);
    if (!words.every((w) => hay.includes(w))) continue;

    const matches: SearchMatch[] = [];
    pages.forEach((p, i) => {
      const body = pageBody(p, doc.title);
      if (hasAll(body, words)) matches.push({ where: 'page', page: i + 1, label: `Page ${i + 1}`, snippet: snippetAround(body, words) });
    });
    for (const n of doc.notes) {
      const t = `${n.quote ? `${n.quote}. ` : ''}${n.text}`;
      if (hasAll(t, words))
        matches.push({ where: 'note', page: n.page, label: n.page ? `Note on page ${n.page}` : 'Note', snippet: snippetAround(t, words) });
    }

    let fieldMatch: SearchMatch | null = null;
    if (!matches.length) {
      if (hasAll(doc.title, words)) fieldMatch = { where: 'title', page: null, label: 'Title', snippet: doc.title };
      else if (hasAll(doc.fileName, words)) fieldMatch = { where: 'file', page: null, label: 'File name', snippet: doc.fileName };
      else if (hasAll(moduleText, words)) fieldMatch = { where: 'module', page: null, label: 'Module', snippet: mod ? `${mod.code} (${mod.name})` : moduleText };
      else fieldMatch = { where: 'title', page: null, label: 'Title', snippet: doc.title };
    }

    const title = doc.title.toLowerCase();
    let score = title.includes(words.join(' ')) ? 10 : 0;
    for (const w of words) {
      if (title.includes(w)) score += 3;
      if (doc.fileName.toLowerCase().includes(w) || moduleText.toLowerCase().includes(w)) score += 1;
    }
    score += Math.min(3, matches.length);

    const firstPage = matches.find((m) => m.where === 'page')?.page ?? 1;
    out.push({ doc, score, matches, fieldMatch, previewPage: firstPage });
  }
  return out.sort((a, b) => b.score - a.score || a.doc.date.localeCompare(b.doc.date) || a.doc.title.localeCompare(b.doc.title));
}
