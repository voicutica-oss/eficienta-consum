import jsPDF from 'jspdf';
import html2canvas from 'html2canvas-pro';
import { saveJsPdf } from './nativeFileSave';

export function pdfSafe(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/[șş]/g, 's')
    .replace(/[ȘŞ]/g, 'S')
    .replace(/[țţ]/g, 't')
    .replace(/[ȚŢ]/g, 'T')
    .replace(/[ă]/g, 'a')
    .replace(/[Ă]/g, 'A')
    .replace(/[î]/g, 'i')
    .replace(/[Î]/g, 'I')
    .replace(/[â]/g, 'a')
    .replace(/[Â]/g, 'A');
}

export function addPdfFooter(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const nowStr = new Date().toLocaleString('ro-RO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(`ConsumFlota - Generat ${nowStr}`), 12, pageHeight - 7);
    doc.text(pdfSafe(`Pagina ${i} din ${pageCount}`), pageWidth - 12, pageHeight - 7, {
      align: 'right',
    });
  }
}

export function drawPdfHeader(
  doc: jsPDF,
  title: string,
  subtitle?: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 12;

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(pdfSafe(title), marginX, 13);

  let nextY = 18;
  if (subtitle) {
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(pdfSafe(subtitle), marginX, nextY);
    nextY += 4;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(marginX, nextY, pageWidth - marginX, nextY);
  return nextY + 4;
}

const PDF_CAPTURE_ATTR = 'data-pdf-capture-target';

export async function captureElementCanvas(
  element: HTMLElement,
  backgroundColor = '#ffffff'
): Promise<HTMLCanvasElement> {
  const liveSvgs = Array.from(element.querySelectorAll('svg'));
  const svgRects = liveSvgs.map((svg) => svg.getBoundingClientRect());

  const uid = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  element.setAttribute(PDF_CAPTURE_ATTR, uid);

  try {
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor,
      logging: false,
      windowWidth: Math.max(element.scrollWidth, element.clientWidth, 1024),
      onclone: (clonedDoc) => {
        const clonedTarget = clonedDoc.querySelector<HTMLElement>(
          `[${PDF_CAPTURE_ATTR}="${uid}"]`
        );
        if (!clonedTarget) return;

        // Hide action buttons / UI controls not meant for print
        clonedTarget
          .querySelectorAll<HTMLElement>('[data-pdf-hide="true"]')
          .forEach((el) => {
            el.style.display = 'none';
          });

        // Ensure Recharts and icon SVGs have explicit pixel dimensions
        const clonedSvgs = Array.from(clonedTarget.querySelectorAll('svg'));
        clonedSvgs.forEach((svg, idx) => {
          const rect = svgRects[idx];
          if (rect && rect.width > 0 && rect.height > 0) {
            svg.setAttribute('width', `${Math.round(rect.width)}`);
            svg.setAttribute('height', `${Math.round(rect.height)}`);
            svg.style.width = `${rect.width}px`;
            svg.style.height = `${rect.height}px`;
          }
        });
      },
    });
    return canvas;
  } finally {
    element.removeAttribute(PDF_CAPTURE_ATTR);
  }
}

function appendCanvasToPdf(
  doc: jsPDF,
  canvas: HTMLCanvasElement,
  cursorY: number,
  marginX: number,
  marginTop: number,
  marginBottom: number
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const printableW = pageWidth - marginX * 2;
  const maxPageH = pageHeight - marginTop - marginBottom;

  if (canvas.width <= 0 || canvas.height <= 0) return cursorY;

  const imgW = printableW;
  const imgH = (canvas.height * imgW) / canvas.width;

  // Fits cleanly on remaining current page
  if (cursorY + imgH <= pageHeight - marginBottom) {
    const dataUrl = canvas.toDataURL('image/png');
    doc.addImage(dataUrl, 'PNG', marginX, cursorY, imgW, imgH, undefined, 'FAST');
    return cursorY + imgH + 4;
  }

  // Fits on a fresh page as a single intact block (avoids splitting Recharts charts)
  if (imgH <= maxPageH) {
    doc.addPage();
    const dataUrl = canvas.toDataURL('image/png');
    doc.addImage(dataUrl, 'PNG', marginX, marginTop, imgW, imgH, undefined, 'FAST');
    return marginTop + imgH + 4;
  }

  // Block is taller than one page: slice vertically across pages
  if (cursorY > marginTop + 8) {
    doc.addPage();
    cursorY = marginTop;
  }

  const pxPerMm = canvas.width / imgW;
  let remainingPx = canvas.height;
  let offsetPx = 0;
  let firstSlice = true;

  while (remainingPx > 0) {
    const availMm = (firstSlice ? pageHeight - cursorY - marginBottom : maxPageH);
    const slicePx = Math.max(1, Math.min(remainingPx, Math.floor(availMm * pxPerMm)));

    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = slicePx;
    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        offsetPx,
        canvas.width,
        slicePx,
        0,
        0,
        canvas.width,
        slicePx
      );
    }

    const sliceHm = slicePx / pxPerMm;
    const yPos = firstSlice ? cursorY : marginTop;
    doc.addImage(
      sliceCanvas.toDataURL('image/png'),
      'PNG',
      marginX,
      yPos,
      imgW,
      sliceHm,
      undefined,
      'FAST'
    );

    offsetPx += slicePx;
    remainingPx -= slicePx;
    if (remainingPx > 0) {
      doc.addPage();
    } else {
      cursorY = yPos + sliceHm + 4;
    }
    firstSlice = false;
  }

  return cursorY;
}

export interface ExportDomPdfOptions {
  blocks: HTMLElement[];
  title: string;
  subtitle?: string;
  filename: string;
  orientation?: 'landscape' | 'portrait';
  backgroundColor?: string;
  afterBlocks?: (doc: jsPDF, nextY: number) => void;
}

export async function exportDomSectionsToPdf({
  blocks,
  title,
  subtitle,
  filename,
  orientation = 'landscape',
  backgroundColor = '#ffffff',
  afterBlocks,
}: ExportDomPdfOptions): Promise<void> {
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const marginX = 12;
  const marginTop = 12;
  const marginBottom = 14;

  let cursorY = drawPdfHeader(doc, title, subtitle);

  for (const el of blocks) {
    if (!el || el.offsetHeight === 0 || el.offsetWidth === 0) continue;
    const canvas = await captureElementCanvas(el, backgroundColor);
    cursorY = appendCanvasToPdf(doc, canvas, cursorY, marginX, marginTop, marginBottom);
  }

  if (afterBlocks) {
    afterBlocks(doc, cursorY);
  }

  addPdfFooter(doc);
  await saveJsPdf(doc, filename);
}

export async function exportSingleElementToPdf(options: {
  element: HTMLElement;
  title: string;
  subtitle?: string;
  filename: string;
  orientation?: 'landscape' | 'portrait';
  backgroundColor?: string;
}): Promise<void> {
  return exportDomSectionsToPdf({
    blocks: [options.element],
    title: options.title,
    subtitle: options.subtitle,
    filename: options.filename,
    orientation: options.orientation ?? 'landscape',
    backgroundColor: options.backgroundColor ?? '#ffffff',
  });
}

export function collectPdfBlocks(container: HTMLElement): HTMLElement[] {
  const marked = Array.from(
    container.querySelectorAll<HTMLElement>('[data-pdf-block]')
  ).filter((el) => el.offsetHeight > 0 && el.offsetWidth > 0);
  if (marked.length > 0) return marked;
  return [container];
}
