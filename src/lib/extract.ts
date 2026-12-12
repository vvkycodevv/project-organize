/**
 * Reads a dropped file locally and returns its text per page/slide plus a
 * likely heading. Everything runs in the browser; nothing is uploaded.
 */
import type { FileKind, Found } from '../state/types';
import { readZip, readZipText } from './zip';
import { openPdf, pdfPageTexts } from './pdf';

export interface Extracted {
  kind: FileKind;
  pages: string[]; // text per page (PDF), slide (PPTX) or chunk (MD, DOCX)
  heading: string | null;
  /** Where the heading was read: page 1 of a PDF, a slide, a styled heading or the first line of text. Set with the heading. */
  headingIn?: Found;
  pageCount: number;
}

export class UnsupportedFileError extends Error {}

export function kindFromName(name: string): FileKind | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'PDF';
  if (ext === 'md' || ext === 'markdown') return 'MD';
  if (ext === 'docx') return 'DOCX';
  if (ext === 'pptx') return 'PPTX';
  return null;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');

/*
 * Text pages are laid out on the 534 x 755 viewer page (DocPreview.css .text-page): body type at 2.5cqw
 * sets about 63 characters per line and 33 lines per page; headings are larger. Pages are filled by this
 * estimate so they look like pages, and the viewer lets a page grow if the estimate falls short.
 */
const PER_LINE = 60;
const PAGE_LINES = 31;
const SENTENCE_END = /(?<=[.!?…]["')\]]*\s)/;

/** Page lines one line of text takes (it becomes one paragraph on the page), with the gap after it. */
function lineCost(line: string): number {
  const t = line.trim();
  if (!t) return 0;
  const h = /^(#{1,3})\s/.exec(t);
  if (!h) return Math.ceil(t.length / PER_LINE) + 0.5;
  return h[1].length === 1 ? 1.5 * Math.ceil(t.length / 34) + 0.5 : 1.2 * Math.ceil(t.length / 50) + 0.5;
}

const textCost = (text: string) => text.split('\n').reduce((n, l) => n + lineCost(l), 0);

/**
 * Pieces of a paragraph longer than a page, each filling at most `lines` page lines (the first one at
 * most `first`, the room left on the current page). Cut at line ends, then at sentence ends, then (for
 * one very long sentence) between words. No character is dropped.
 */
function splitLong(paragraph: string, lines: number, first = lines): string[] {
  const maxChars = Math.max(1, Math.floor(lines - 1)) * PER_LINE;
  const words = new RegExp(`[\\s\\S]{1,${maxChars}}(?=\\s|$)\\s*|[\\s\\S]{1,${maxChars}}`, 'g');
  // Units: whole lines (ending in "\n"), or sentences / word runs of a line too long for one page.
  const units: string[] = [];
  for (const line of paragraph.split('\n')) {
    if (line.length <= maxChars) {
      units.push(`${line}\n`);
      continue;
    }
    for (const sentence of line.split(SENTENCE_END)) {
      if (sentence.length <= maxChars) units.push(sentence);
      else units.push(...(sentence.match(words) ?? [sentence]));
    }
    units[units.length - 1] = `${units[units.length - 1].trimEnd()}\n`;
  }
  const pieces: string[] = [];
  let cur = '';
  let done = 0; // page lines of the finished lines in `cur`
  let open = ''; // the line of `cur` still being filled
  for (const u of units) {
    if (cur && done + lineCost(open + u) > (pieces.length ? lines : first)) {
      pieces.push(cur.trim());
      cur = open = '';
      done = 0;
    }
    cur += u;
    if (u.endsWith('\n')) {
      done += lineCost(open + u);
      open = '';
    } else open += u;
  }
  if (cur.trim()) pieces.push(cur.trim());
  return pieces;
}

/** Split a document's paragraphs into pages for the viewer, previews and search hits. */
function paginate(paragraphs: string[], lines = PAGE_LINES): string[] {
  const pages: string[] = [];
  let cur = '';
  let used = 0;
  for (const p of paragraphs) {
    const cost = textCost(p);
    // A paragraph longer than a page starts in the room left on this page (when there is a fair amount).
    const room = lines - used;
    const pieces = cost > lines ? splitLong(p, lines, room >= lines / 4 ? room : lines) : [p];
    for (const piece of pieces) {
      const c = pieces.length === 1 ? cost : textCost(piece);
      if (cur && used + c > lines) {
        pages.push(cur.trim());
        cur = '';
        used = 0;
      }
      cur += `${piece}\n`;
      used += c;
    }
  }
  if (cur.trim()) pages.push(cur.trim());
  return pages.length ? pages : [''];
}

function sensibleHeading(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.replace(/\s+/g, ' ').trim().replace(/[:.]$/, '');
  if (t.length < 3 || t.length > 90) return null;
  if (!/[a-zA-ZäöüÄÖÜ]{3}/.test(t)) return null;
  return t;
}

async function extractMarkdown(file: File): Promise<Extracted> {
  const text = await file.text();
  const lines = text.split(/\r?\n/);
  const h = lines.find((l) => /^#{1,3}\s+\S/.test(l));
  const marked = sensibleHeading(h?.replace(/^#+\s+/, ''));
  const heading = marked ?? sensibleHeading(lines.find((l) => l.trim()));
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pages = paginate(paragraphs);
  return { kind: 'MD', pages, heading, ...(heading ? { headingIn: { in: marked ? 'heading' : 'firstLine' } } : {}), pageCount: pages.length };
}

async function extractDocx(file: File): Promise<Extracted> {
  const zip = await readZip(file);
  const xml = await readZipText(zip, 'word/document.xml');
  if (!xml) throw new UnsupportedFileError('This Word file has no readable text');
  const paragraphs: string[] = [];
  let heading: string | null = null;
  let styled = false;
  for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    const text = decodeEntities([...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join(''));
    if (!text.trim()) continue;
    const isHeading = /<w:pStyle w:val="(Heading1|Heading2|Title|berschrift1)"/i.test(p);
    if (!heading && isHeading) {
      heading = sensibleHeading(text);
      styled = !!heading;
    }
    paragraphs.push(text.trim());
  }
  heading = heading ?? sensibleHeading(paragraphs[0]);
  const pages = paginate(paragraphs);
  return { kind: 'DOCX', pages, heading, ...(heading ? { headingIn: { in: styled ? 'heading' : 'firstLine' } } : {}), pageCount: pages.length };
}

async function extractPptx(file: File): Promise<Extracted> {
  const zip = await readZip(file);
  const slideNames = [...zip.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  const pages: string[] = [];
  let heading: string | null = null;
  let headingIn: Found | undefined;
  for (const name of slideNames) {
    const xml = (await readZipText(zip, name)) ?? '';
    const paras = [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
      .map((p) => decodeEntities([...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => t[1]).join('')))
      .filter((t) => t.trim());
    if (!heading) {
      const title = xml.match(/<p:ph type="(?:title|ctrTitle)"[\s\S]*?<\/p:sp>/);
      const titleText = title ? [...title[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => t[1]).join(' ') : paras[0];
      heading = sensibleHeading(decodeEntities(titleText ?? ''));
      // The first slide with a usable title (or first line) gives the heading.
      if (heading) headingIn = { in: 'slide', page: pages.length + 1 };
    }
    pages.push(paras.join('\n'));
  }
  if (!pages.length) pages.push('');
  return { kind: 'PPTX', pages, heading, ...(headingIn ? { headingIn } : {}), pageCount: slideNames.length || 1 };
}

async function extractPdf(file: File): Promise<Extracted> {
  const doc = await openPdf(file);
  try {
    const pages = await pdfPageTexts(doc);
    const firstLine = pages[0]?.split('\n').find((l) => l.trim().length > 2);
    const heading = sensibleHeading(firstLine);
    return { kind: 'PDF', pages, heading, ...(heading ? { headingIn: { in: 'page', page: 1 } } : {}), pageCount: doc.numPages };
  } finally {
    // Extraction is done with this copy; the viewer opens its own when needed.
    void doc.loadingTask.destroy();
  }
}

export async function extract(file: File): Promise<Extracted> {
  const kind = kindFromName(file.name);
  if (!kind) throw new UnsupportedFileError(`${file.name.split('.').pop()?.toUpperCase() ?? 'This'} files are not supported yet`);
  switch (kind) {
    case 'MD':
      return extractMarkdown(file);
    case 'DOCX':
      return extractDocx(file);
    case 'PPTX':
      return extractPptx(file);
    case 'PDF':
      return extractPdf(file);
  }
}

/**
 * Long PDFs: dropping reads the first 60 pages so sorting stays quick; this reads the rest
 * afterwards, so Search finds text on every page.
 */
export async function extractRemainingPdfText(file: File, first: string[], pageCount: number): Promise<string[] | null> {
  if (first.length >= pageCount) return null;
  const doc = await openPdf(file);
  try {
    const rest = await pdfPageTexts(doc, pageCount, first.length + 1);
    return [...first, ...rest];
  } finally {
    void doc.loadingTask.destroy();
  }
}
