/** pdf.js, loaded on demand and run fully in the browser (worker bundled by Vite). */
import type { PDFDocumentProxy, PDFWorker } from 'pdfjs-dist';

let lib: Promise<typeof import('pdfjs-dist')> | null = null;
let worker: PDFWorker | null = null;

export function pdfjs() {
  if (!lib) {
    lib = import('pdfjs-dist').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      return m;
    });
  }
  return lib;
}

/**
 * Opens a PDF on one shared worker. Without it pdf.js starts a new worker (about 15-20 MB)
 * for every document and keeps it until the page is closed. Callers destroy (doc.loadingTask.destroy()) documents
 * they no longer need; that frees the document, not the shared worker.
 */
export async function openPdf(data: Blob | ArrayBuffer): Promise<PDFDocumentProxy> {
  const m = await pdfjs();
  worker ??= new m.PDFWorker();
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
  return m.getDocument({ data: new Uint8Array(bytes), worker }).promise;
}

export async function pdfPageTexts(doc: PDFDocumentProxy, maxPages = 60, from = 1): Promise<string[]> {
  const out: string[] = [];
  const n = Math.min(doc.numPages, maxPages);
  for (let i = from; i <= n; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if ('str' in item) {
        text += item.str;
        text += item.hasEOL ? '\n' : ' ';
      }
    }
    out.push(text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim());
  }
  return out;
}
