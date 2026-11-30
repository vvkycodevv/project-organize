/** pdf.js, loaded on demand and run fully in the browser (worker bundled by Vite). */
import type { PDFDocumentProxy } from 'pdfjs-dist';

let lib: Promise<typeof import('pdfjs-dist')> | null = null;

export function pdfjs() {
  if (!lib) {
    lib = import('pdfjs-dist').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      return m;
    });
  }
  return lib;
}

export async function openPdf(data: Blob | ArrayBuffer): Promise<PDFDocumentProxy> {
  const m = await pdfjs();
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
  return m.getDocument({ data: new Uint8Array(bytes) }).promise;
}

export async function pdfPageTexts(doc: PDFDocumentProxy, maxPages = 60): Promise<string[]> {
  const out: string[] = [];
  const n = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= n; i++) {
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
