import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Doc } from '../state/types';
import { getFile, getTexts } from '../lib/fileStore';
import { openPdf } from '../lib/pdf';
import { PaperPage } from './PaperPage';
import './DocPreview.css';

/** Opened PDFs (most recently used last, at most MAX_PDFS) and page texts per document id. */
const MAX_PDFS = 4;
const pdfCache = new Map<string, Promise<PDFDocumentProxy | null>>();
const textCache = new Map<string, Promise<string[] | null>>();

const destroyPdf = (p: Promise<PDFDocumentProxy | null> | undefined) => void p?.then((d) => d?.loadingTask.destroy()).catch(() => undefined);

export function loadPdf(doc: Doc): Promise<PDFDocumentProxy | null> {
  if (!doc.hasFile || doc.kind !== 'PDF') return Promise.resolve(null);
  let p = pdfCache.get(doc.id);
  if (p) pdfCache.delete(doc.id); // re-inserted below as the most recent
  else
    p = getFile(doc.id)
      .then((b) => (b ? openPdf(b) : null))
      .catch(() => null);
  pdfCache.set(doc.id, p);
  // Keep memory bounded: older documents are closed (they reopen from storage if shown again).
  while (pdfCache.size > MAX_PDFS) {
    const [oldest, op] = pdfCache.entries().next().value as [string, Promise<PDFDocumentProxy | null>];
    pdfCache.delete(oldest);
    destroyPdf(op);
  }
  return p;
}

export function loadTexts(doc: Doc): Promise<string[] | null> {
  let p = textCache.get(doc.id);
  if (!p) {
    p = getTexts(doc.id)
      .then((t) => t ?? null)
      .catch(() => null);
    textCache.set(doc.id, p);
  }
  return p;
}

/** Forget cached data (after a document is deleted or replaced). */
export function forgetPreview(id: string) {
  destroyPdf(pdfCache.get(id));
  pdfCache.delete(id);
  textCache.delete(id);
}

type Props = {
  doc: Doc;
  page?: number; // 1-based
  /** Highlighted line indexes for the placeholder page (demo docs). */
  highlights?: number[];
  markers?: [number, string][];
  showPageNumber?: boolean;
  className?: string;
};

/**
 * One page of a document on paper:
 * - real PDFs render with pdf.js,
 * - MD / DOCX / PPTX show their extracted text,
 * - demo documents (no file) show the Figma placeholder page.
 */
export function DocPreview({ doc, page = 1, highlights, markers, showPageNumber = true, className }: Props) {
  const [mode, setMode] = useState<'loading' | 'pdf' | 'text' | 'placeholder' | 'error'>(doc.hasFile ? 'loading' : 'placeholder');
  const [text, setText] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    if (!doc.hasFile) {
      setMode('placeholder');
      return;
    }
    setMode('loading');
    (async () => {
      if (doc.kind === 'PDF') {
        const pdf = await loadPdf(doc);
        if (cancelled) return;
        if (!pdf) return setMode('error');
        const n = Math.min(Math.max(1, page), pdf.numPages);
        const p = await pdf.getPage(n);
        const canvas = canvasRef.current;
        const box = boxRef.current;
        if (cancelled || !canvas || !box) return;
        const width = box.clientWidth || 534;
        const base = p.getViewport({ scale: 1 });
        const scale = (width / base.width) * Math.min(window.devicePixelRatio || 1, 2);
        const vp = p.getViewport({ scale });
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        await p.render({ canvas, viewport: vp }).promise;
        if (!cancelled) setMode('pdf');
      } else {
        const pages = await loadTexts(doc);
        if (cancelled) return;
        if (!pages) return setMode('error');
        setText(pages[page - 1] ?? '');
        setMode('text');
      }
    })().catch(() => !cancelled && setMode('error'));
    return () => {
      cancelled = true;
    };
  }, [doc, page]);

  if (mode === 'error') {
    return (
      <PaperPage className={className} pageNumber={showPageNumber ? page : undefined}>
        <div className="text-page text-page--empty" role="note">
          Couldn't open this file. Drop it again to bring it back.
        </div>
      </PaperPage>
    );
  }
  if (mode === 'placeholder') {
    return (
      <PaperPage
        className={className}
        highlights={page === 1 ? (highlights ?? doc.highlights) : highlights}
        markers={markers}
        seed={page > 1 ? page : 0}
        pageNumber={showPageNumber ? page : undefined}
      />
    );
  }

  return (
    <div ref={boxRef} className={`doc-preview${className ? ` ${className}` : ''}`}>
      {mode === 'loading' && <div className="doc-preview__loading" aria-label="Loading page" />}
      {doc.kind === 'PDF' ? (
        <canvas ref={canvasRef} className="doc-preview__canvas" hidden={mode !== 'pdf'} aria-label={`${doc.title}, page ${page}`} />
      ) : (
        mode === 'text' && (
          <PaperPage pageNumber={showPageNumber ? page : undefined}>
            <TextPage text={text} kind={doc.kind} />
          </PaperPage>
        )
      )}
    </div>
  );
}

/** Extracted text laid out on a page; Markdown headings and bullets get light styling. */
export function TextPage({ text, kind }: { text: string; kind: Doc['kind'] }) {
  const lines = text.split('\n').filter((l) => l.trim());
  if (!lines.length) return <div className="text-page text-page--empty">No text on this page</div>;
  return (
    <div className={`text-page text-page--${kind.toLowerCase()}`}>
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
