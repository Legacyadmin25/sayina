/**
 * Offscreen PDF page renderer using the local PDF.js worker (/pdf.worker.min.js).
 * Produces crisp JPEG base64 images plus the exact scale=1.0 PDF viewport dimensions
 * so AI-detected bounding boxes align 1:1 with Sayina's FieldPlacer overlay.
 */

export interface RenderedPdfPage {
  imageBase64: string;
  mimeType: 'image/jpeg';
  pageWidth: number;
  pageHeight: number;
  numPages: number;
}

const MAX_RENDER_WIDTH = 1400;

export async function renderPdfPageToImage(
  file: File,
  pageNumber: number
): Promise<RenderedPdfPage> {
  if (typeof window === 'undefined') {
    throw new Error('PDF rendering is only available in the browser.');
  }

  // Lazy-import react-pdf so SSR never touches browser APIs
  const { pdfjs } = await import('react-pdf');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdfDoc = await loadingTask.promise;

  try {
    const safePage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
    const page = await pdfDoc.getPage(safePage);

    // Exact scale=1.0 dimensions matching <Page scale={scale} /> in DocumentViewer
    const baseViewport = page.getViewport({ scale: 1.0 });
    const renderScale = Math.min(2.0, Math.max(1.2, MAX_RENDER_WIDTH / baseViewport.width));
    const renderViewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(renderViewport.width);
    canvas.height = Math.round(renderViewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    // White background so transparent PDFs convert cleanly to JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const imageBase64 = dataUrl.replace(/^data:image\/jpeg;base64,/i, '');

    return {
      imageBase64,
      mimeType: 'image/jpeg',
      pageWidth: baseViewport.width,
      pageHeight: baseViewport.height,
      numPages: pdfDoc.numPages,
    };
  } finally {
    try {
      await pdfDoc.destroy();
    } catch (_) {}
  }
}
