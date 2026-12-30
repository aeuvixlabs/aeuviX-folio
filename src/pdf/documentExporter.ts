import { degrees, PDFDocument } from 'pdf-lib';
import type { SessionPageEntry } from '@/src/state/commandStack';

/**
 * Materializes logical session page order, deletions, and rotation deltas
 * into real PDF bytes using pdf-lib.
 */
export async function materializeSessionPdf(
  sourceBytes: Uint8Array,
  pageOrder: readonly SessionPageEntry[]
): Promise<Uint8Array> {
  if (pageOrder.length === 0) {
    throw new Error('Cannot export a document with zero pages.');
  }

  const srcDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false });
  const outDoc = await PDFDocument.create({ updateMetadata: false });

  const indices = pageOrder.map((p) => p.sourceIndex);
  const copiedPages = await outDoc.copyPages(srcDoc, indices);

  for (let i = 0; i < copiedPages.length; i++) {
    const page = copiedPages[i];
    const entry = pageOrder[i];
    if (entry.rotationDelta !== 0) {
      const currentDeg = page.getRotation().angle;
      const nextDeg = ((currentDeg + entry.rotationDelta) % 360 + 360) % 360;
      page.setRotation(degrees(nextDeg));
    }
    outDoc.addPage(page);
  }

  return await outDoc.save({ useObjectStreams: false });
}

/**
 * Saves exported PDF bytes using the File System Access API when supported,
 * and falls back cleanly to a browser download link otherwise.
 */
export async function saveExportedPdf(
  bytes: Uint8Array,
  suggestedName: string
): Promise<'fsa' | 'download' | 'cancelled'> {
  const safeName = suggestedName.toLowerCase().endsWith('.pdf')
    ? suggestedName
    : `${suggestedName}.pdf`;

  const w = window as unknown as {
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<FileSystemFileHandle>;
  };

  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: safeName,
        types: [
          {
            description: 'PDF Document',
            accept: { 'application/pdf': ['.pdf'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(bytes as unknown as BufferSource);
      await writable.close();
      return 'fsa';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to standard download if File System Access API is blocked in an iframe
    }
  }

  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 1500);
  return 'download';
}
