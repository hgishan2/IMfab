import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfDocumentHandle {
  numPages: number;
  renderPageToPng: (pageNumber: number, scale?: number) => Promise<{
    dataUrl: string;
    base64: string;
    width: number;
    height: number;
  }>;
}

export async function loadPdfDocument(buffer: ArrayBuffer): Promise<PdfDocumentHandle> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  return {
    numPages: pdf.numPages,
    renderPageToPng: async (pageNumber: number, scale = 2.0) => {
      const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNumber));
      const page = await pdf.getPage(clampedPage);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not acquire 2D canvas context for PDF page rendering.');
      }

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');

      return {
        dataUrl,
        base64,
        width: canvas.width,
        height: canvas.height,
      };
    },
  };
}
