import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type jsPDF from 'jspdf';
import * as XLSX from 'xlsx';

function sanitizeFilename(filename: string): string {
  return filename.replace(/[/\\?%*:|"<>]/g, '_');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Nu s-a putut converti fișierul pentru salvare.'));
        return;
      }
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Eroare la citirea fișierului.'));
    reader.readAsDataURL(blob);
  });
}

function triggerWebDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function saveBlobFile(blob: Blob, filename: string): Promise<void> {
  const safeName = sanitizeFilename(filename);

  if (!Capacitor.isNativePlatform()) {
    triggerWebDownload(blob, safeName);
    return;
  }

  const base64Data = await blobToBase64(blob);

  // Best-effort copy into Documents/ConsumFlota for offline access
  try {
    await Filesystem.writeFile({
      path: `ConsumFlota/${safeName}`,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    });
  } catch {
    // Ignore Scoped Storage / permission restrictions; Cache + Share always works
  }

  const cacheResult = await Filesystem.writeFile({
    path: safeName,
    data: base64Data,
    directory: Directory.Cache,
    recursive: true,
  });

  let shareUri = cacheResult.uri;
  if (!shareUri) {
    const uriRes = await Filesystem.getUri({
      path: safeName,
      directory: Directory.Cache,
    });
    shareUri = uriRes.uri;
  }

  await Share.share({
    title: safeName,
    url: shareUri,
    dialogTitle: `Salvează sau trimite ${safeName}`,
  });
}

export async function saveTextFile(
  content: string,
  filename: string,
  mimeType = 'application/json;charset=utf-8'
): Promise<void> {
  const blob = new Blob([content], { type: mimeType });
  await saveBlobFile(blob, filename);
}

export async function saveExcelWorkbook(wb: XLSX.WorkBook, filename: string): Promise<void> {
  const safeName = sanitizeFilename(filename);
  if (!Capacitor.isNativePlatform()) {
    XLSX.writeFile(wb, safeName);
    return;
  }
  const arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([arrayBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  await saveBlobFile(blob, safeName);
}

export async function saveJsPdf(doc: jsPDF, filename: string): Promise<void> {
  const safeName = sanitizeFilename(filename);
  if (!Capacitor.isNativePlatform()) {
    doc.save(safeName);
    return;
  }
  const blob = doc.output('blob');
  await saveBlobFile(blob, safeName);
}
