import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import type { Doc } from '../state/types';
import { getFile, getTexts } from '../lib/fileStore';
import { openPdf, pdfjs } from '../lib/pdf';
import { enableTextSelection } from '../lib/textLayerSelect';
import { PaperPage } from './PaperPage';
import './DocPreview.css';

/**
 * Opened PDFs (most recently used last, at most MAX_PDFS) and page texts per document id, each with the
 * fileAt it was read for. A file stored again (dropped again, in this tab or another) has a newer fileAt,
 * so it is read again. A read that found nothing is not kept: the next draw looks in storage again.
 */
type Cached<T> = { at: number; p: Promise<T | null> };
const MAX_PDFS = 4;
const pdfCache = new Map<string, Cached<PDFDocumentProxy>>();
const textCache = new Map<string, Cached<string[]>>();

const destroyPdf = (c: Cached<PDFDocumentProxy> | undefined) => void c?.p.then((d) => d?.loadingTask.destroy()).catch(() => undefined);

/** The document's cached read for this version of its file, else a new read (forgotten again if it finds nothing). */
function cached<T>(cache: Map<string, Cached<T>>, doc: Doc, read: () => Promise<T | null>, stale?: (c: Cached<T>) => void): Cached<T> {
  const at = doc.fileAt ?? 0;
  const hit = cache.get(doc.id);
  if (hit && hit.at >= at) return hit;
  if (hit) stale?.(hit);
  const entry: Cached<T> = { at, p: read().catch(() => null) };
  void entry.p.then((v) => {
    if (v === null && cache.get(doc.id) === entry) cache.delete(doc.id);
  });
  cache.set(doc.id, entry);
  return entry;
}

export function loadPdf(doc: Doc): Promise<PDFDocumentProxy | null> {
  if (!doc.hasFile || doc.kind !== 'PDF') return Promise.resolve(null);
  const entry = cached(pdfCache, doc, () => getFile(doc.id).then((b) => (b ? openPdf(b) : null)), destroyPdf);
  // Re-inserted as the most recent.
  pdfCache.delete(doc.id);
  pdfCache.set(doc.id, entry);
  // Keep memory bounded: older documents are closed (they reopen from storage if shown again).
  while (pdfCache.size > MAX_PDFS) {
    const [oldest, op] = pdfCache.entries().next().value as [string, Cached<PDFDocumentProxy>];
    pdfCache.delete(oldest);
    destroyPdf(op);
  }
  return entry.p;
}

export function loadTexts(doc: Doc): Promise<string[] | null> {
  return cached(textCache, doc, () => getTexts(doc.id).then((t) => t ?? null)).p;
}

/** Forget cached data (after a document is deleted or replaced). */
export function forgetPreview(id: string) {
  destroyPdf(pdfCache.get(id));
  pdfCache.delete(id);
  textCache.delete(id);
}

/** The Figma page (534 x 755): text pages, placeholders and the frame shown while a PDF page loads. */
export const PAGE_ASPECT = 534 / 755;

type Props = {
  doc: Doc;
  page?: number; // 1-based
  /** Highlighted line indexes for the placeholder page (demo docs). */
  highlights?: number[];
  markers?: [number, string][];
  showPageNumber?: boolean;
  className?: string;
  /**
   * Text pages: 'clip' (thumbnails, previews) keeps the page shape and fades out what does not fit;
   * 'grow' (the viewer) lets the page grow with its text, so every word can be read.
   */
  fit?: 'clip' | 'grow';
  /** CSS width a PDF page is drawn for (default: the box width). A new width redraws the page in place. */
  width?: number;
  /** Selectable text over a PDF page, also read by screen readers (the viewer page; not thumbnails). */
  textLayer?: boolean;
  /** Width / height of the PDF page, once known. */
  onAspect?: (aspect: number) => void;
  /**
   * Whether the page shown has text to select, once known: a PDF page made from a scan or photo without text
   * recognition has none, nor does a page that could not be read.
   */
  onPageText?: (page: number, hasText: boolean) => void;
};

type Mode = 'loading' | 'pdf' | 'text' | 'placeholder' | 'error' | 'page-error';

/**
 * One page of a document on paper:
 * - real PDFs render with pdf.js (optionally with a text layer),
 * - MD / DOCX / PPTX show their extracted text,
 * - demo documents (no file) show the Figma placeholder page.
 */
export function DocPreview({
  doc,
  page = 1,
  highlights,
  markers,
  showPageNumber = true,
  className,
  fit = 'clip',
  width,
  textLayer = false,
  onAspect,
  onPageText,
}: Props) {
  const [mode, setMode] = useState<Mode>(doc.hasFile ? 'loading' : 'placeholder');
  const [text, setText] = useState('');
  const [textPage, setTextPage] = useState(0);
  const [aspect, setAspect] = useState(PAGE_ASPECT);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  /** The PDF page drawn on the canvas right now, the width (pt) it is laid out from, and whether it has text. */
  const shown = useRef<{ docId: string; page: number; baseWidth: number; hasText: boolean } | null>(null);
  const onAspectRef = useRef(onAspect);
  const onPageTextRef = useRef(onPageText);
  const reported = useRef<number | null>(null);
  useEffect(() => {
    onAspectRef.current = onAspect;
    onPageTextRef.current = onPageText;
  }, [onAspect, onPageText]);
  // Only a PDF page is drawn for a width; text pages lay themselves out.
  const drawWidth = doc.kind === 'PDF' ? width : undefined;

  useEffect(() => {
    let cancelled = false;
    let task: RenderTask | null = null;
    let layer: TextLayer | null = null;
    // No canvas while a placeholder or text page shows.
    if (!doc.hasFile || doc.kind !== 'PDF') shown.current = null;
    if (!doc.hasFile) {
      setMode('placeholder');
      return;
    }
    const samePage = doc.kind === 'PDF' && shown.current?.docId === doc.id && shown.current.page === page;
    // Same page at a new size (zoom, resized window): keep showing it, scaled, until the sharper copy is ready.
    if (samePage && drawWidth && shown.current) {
      const lay = layerRef.current?.firstElementChild as HTMLElement | null;
      lay?.style.setProperty('--total-scale-factor', String(drawWidth / shown.current.baseWidth));
    } else setMode('loading');
    // A page that cannot be shown has no text to select either.
    const fail = (m: Mode) => {
      setMode(m);
      onPageTextRef.current?.(page, false);
    };
    (async () => {
      if (doc.kind === 'PDF') {
        const pdf = await loadPdf(doc);
        if (cancelled) return;
        if (!pdf) return fail('error');
        const p = await pdf.getPage(Math.min(Math.max(1, page), pdf.numPages));
        if (cancelled) return;
        const base = p.getViewport({ scale: 1 });
        const a = base.width / base.height;
        setAspect(a);
        // Only a new shape is news (a same-shape page must not re-render the viewer around it).
        if (a !== reported.current) {
          reported.current = a;
          onAspectRef.current?.(a);
        }
        const box = boxRef.current;
        if (!box) return;
        const cssScale = (drawWidth ?? (box.clientWidth || 534)) / base.width;
        const vp = p.getViewport({ scale: cssScale * Math.min(window.devicePixelRatio || 1, 2) });
        // A fresh canvas for every draw: pdf.js refuses two renders on one canvas, and the page on screen
        // stays until the new one is complete (no blank frame while paging or zooming).
        const off = document.createElement('canvas');
        off.width = Math.floor(vp.width);
        off.height = Math.floor(vp.height);
        task = p.render({ canvas: off, viewport: vp });
        await task.promise;
        task = null;
        if (cancelled) return;

        let lay: HTMLDivElement | null = null;
        // The same page at a new size keeps its text layer, so what is known about its text stays too.
        let hasText = samePage && !!shown.current?.hasText;
        if (textLayer && !(samePage && layerRef.current?.firstElementChild)) {
          const { TextLayer } = await pdfjs();
          const content = await p.getTextContent();
          if (cancelled) return;
          hasText = content.items.some((item) => 'str' in item && item.str.trim() !== '');
          lay = document.createElement('div');
          lay.className = 'textLayer';
          // Which page's text this is: a passage looked for after paging waits for the new page's text.
          lay.dataset.page = String(page);
          lay.style.setProperty('--total-scale-factor', String(cssScale));
          lay.style.setProperty('--scale-round-x', '1px');
          lay.style.setProperty('--scale-round-y', '1px');
          layer = new TextLayer({ textContentSource: content, container: lay, viewport: p.getViewport({ scale: cssScale }) });
          await layer.render();
          layer = null;
          if (cancelled) return;
          // pdf.js' trick for smooth drag-selection past the last line.
          const end = document.createElement('div');
          end.className = 'endOfContent';
          lay.append(end);
          enableTextSelection(lay);
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext('2d')?.drawImage(off, 0, 0);
        off.width = off.height = 0;
        if (lay) layerRef.current?.replaceChildren(lay);
        shown.current = { docId: doc.id, page, baseWidth: base.width, hasText };
        setMode('pdf');
        if (textLayer) onPageTextRef.current?.(page, hasText);
      } else {
        const pages = await loadTexts(doc);
        if (cancelled) return;
        if (!pages) return fail('error');
        const t = pages[page - 1] ?? '';
        setText(t);
        setTextPage(page);
        setMode('text');
        onPageTextRef.current?.(page, t.trim() !== '');
      }
    })().catch(() => {
      // A cancelled draw (page or size changed) is not an error: the next draw is already on its way.
      if (!cancelled) fail(doc.kind === 'PDF' ? 'page-error' : 'error');
    });
    return () => {
      cancelled = true;
      task?.cancel();
      layer?.cancel();
    };
  }, [doc, page, drawWidth, textLayer]);

  const pageNumber = showPageNumber ? page : undefined;
  if (mode === 'placeholder') {
    return (
      <PaperPage
        className={className}
        highlights={page === 1 ? (highlights ?? doc.highlights) : highlights}
        markers={markers}
        seed={page > 1 ? page : 0}
        pageNumber={pageNumber}
      />
    );
  }

  // Real files: the box stays mounted in every state, so a later page can always draw into it.
  return (
    <div ref={boxRef} className={`doc-preview${className ? ` ${className}` : ''}`}>
      {mode === 'loading' && <div className="doc-preview__loading" style={{ aspectRatio: aspect }} aria-label="Loading page" />}
      {(mode === 'error' || mode === 'page-error') && (
        <PaperPage pageNumber={pageNumber}>
          <div className="text-page text-page--empty" role="note">
            {mode === 'error' ? "Couldn't open this file. Drop it again to bring it back." : "Couldn't show this page. You can still download the file."}
          </div>
        </PaperPage>
      )}
      {doc.kind === 'PDF' ? (
        <div className="doc-preview__sheet" hidden={mode !== 'pdf'}>
          <canvas ref={canvasRef} className="doc-preview__canvas" role="img" aria-label={`${doc.title}, page ${page}`} />
          {textLayer && <div ref={layerRef} className="doc-preview__text" />}
        </div>
      ) : (
        mode === 'text' && (
          <PaperPage className={fit === 'grow' ? 'paper--grow' : undefined} pageNumber={pageNumber}>
            <TextPage text={text} kind={doc.kind} page={textPage} />
          </PaperPage>
        )
      )}
    </div>
  );
}

/** Extracted text laid out on a page; Markdown headings and bullets get light styling. */
export function TextPage({ text, kind, page }: { text: string; kind: Doc['kind']; /** Marks which page this is (data-page). */ page?: number }) {
  const lines = text.split('\n').filter((l) => l.trim());
  if (!lines.length) return <div className="text-page text-page--empty">No text on this page</div>;
  return (
    <div className={`text-page text-page--${kind.toLowerCase()}`} data-page={page}>
      {lines.map((l, i) => {
        const h = l.match(/^(#{1,3})\s+(.*)$/);
        if (h) return <p key={i} className={`text-page__h${h[1].length}`}>{h[2]}</p>;
        const li = l.match(/^\s*[-*•]\s+(.*)$/);
        if (li) return <p key={i} className="text-page__li">{li[1]}</p>;
        if (i === 0 && kind === 'PPTX') return <p key={i} className="text-page__h1">{l}</p>;
        return <p key={i}>{l.replace(/\*\*(.*?)\*\*/g, '$1')}</p>;
      })}
    </div>
  );
}
