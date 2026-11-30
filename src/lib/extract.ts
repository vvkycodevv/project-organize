/**
 * Reads a dropped file locally and returns its text per page/slide plus a
 * likely heading. Everything runs in the browser; nothing is uploaded.
 */
import type { FileKind } from '../state/types';
import { readZip, readZipText } from './zip';
import { openPdf, pdfPageTexts } from './pdf';

export interface Extracted {
  kind: FileKind;
  pages: string[]; // text per page (PDF), slide (PPTX) or chunk (MD, DOCX)
  heading: string | null;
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

/** Split a long list of paragraphs into "pages" of roughly 1800 characters for previews and search hits. */
function paginate(paragraphs: string[], size = 1800): string[] {
  const pages: string[] = [];
  let cur = '';
  for (const p of paragraphs) {
    if (cur && cur.length + p.length > size) {
      pages.push(cur.trim());
      cur = '';
    }
    cur += `${p}\n`;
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
  const heading = sensibleHeading(h?.replace(/^#+\s+/, '')) ?? sensibleHeading(lines.find((l) => l.trim()));
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pages = paginate(paragraphs);
  return { kind: 'MD', pages, heading, pageCount: pages.length };
}

async function extractDocx(file: File): Promise<Extracted> {
  const zip = await readZip(file);
  const xml = await readZipText(zip, 'word/document.xml');
  if (!xml) throw new UnsupportedFileError('This Word file has no readable text');
  const paragraphs: string[] = [];
  let heading: string | null = null;
  for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    const text = decodeEntities([...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join(''));
    if (!text.trim()) continue;
    const isHeading = /<w:pStyle w:val="(Heading1|Heading2|Title|berschrift1)"/i.test(p);
    if (!heading && isHeading) heading = sensibleHeading(text);
    paragraphs.push(text.trim());
  }
  heading = heading ?? sensibleHeading(paragraphs[0]);
  const pages = paginate(paragraphs);
  return { kind: 'DOCX', pages, heading, pageCount: pages.length };
}

async function extractPptx(file: File): Promise<Extracted> {
  const zip = await readZip(file);
  const slideNames = [...zip.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  const pages: string[] = [];
  let heading: string | null = null;
  for (const name of slideNames) {
    const xml = (await readZipText(zip, name)) ?? '';
    const paras = [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
      .map((p) => decodeEntities([...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => t[1]).join('')))
      .filter((t) => t.trim());
    if (!heading) {
      const title = xml.match(/<p:ph type="(?:title|ctrTitle)"[\s\S]*?<\/p:sp>/);
      const titleText = title ? [...title[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => t[1]).join(' ') : paras[0];
      heading = sensibleHeading(decodeEntities(titleText ?? ''));
    }
    pages.push(paras.join('\n'));
  }
  if (!pages.length) pages.push('');
  return { kind: 'PPTX', pages, heading, pageCount: slideNames.length || 1 };
}

async function extractPdf(file: File): Promise<Extracted> {
  const doc = await openPdf(file);
  try {
    const pages = await pdfPageTexts(doc);
    const firstLine = pages[0]?.split('\n').find((l) => l.trim().length > 2);
    return { kind: 'PDF', pages, heading: sensibleHeading(firstLine), pageCount: doc.numPages };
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
