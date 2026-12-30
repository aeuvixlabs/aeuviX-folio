/// <reference lib="webworker" />

import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { PageRotation } from '@/src/coords';
import { applyDestructiveRedactions } from '@/src/pdf/redactionEngine';
import { extractPageUnicodeText, searchDocumentText } from '@/src/pdf/searchEngine';
import type { PdfDocumentMeta, PdfPageMeta, RenderPriority } from '@/src/pdf/types';
import type { WorkerRequest, WorkerResponse } from './protocol';

// PDFium render flags (fpdfview.h)
const FPDF_ANNOT = 0x01;
const FPDF_LCD_TEXT = 0x02;
const FPDF_REVERSE_BYTE_ORDER = 0x10;
const RENDER_FLAGS = FPDF_ANNOT | FPDF_LCD_TEXT | FPDF_REVERSE_BYTE_ORDER;

// PDFium bitmap format
const FPDF_BITMAP_BGRA = 4;

// PDFium error codes
const PDFIUM_ERRORS: Record<number, string> = {
  1: 'Unknown error while opening PDF.',
  2: 'File could not be read.',
  3: 'File is not a valid PDF document or is corrupted.',
  4: 'This PDF is password-protected and cannot be opened yet.',
  5: 'Unsupported PDF security handler.',
  6: 'Page could not be loaded.',
};

const PRIORITY_RANK: Record<RenderPriority, number> = {
  visible: 0,
  buffer: 1,
  thumbnail: 2,
};

interface QueuedRender {
  id: number;
  pageIndex: number;
  width: number;
  height: number;
  rotation: PageRotation;
  priority: RenderPriority;
  cacheKey: string;
}

type RuntimeWithHeaps = WrappedPdfiumModule['pdfium'] & {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
};

let pdfiumPromise: Promise<WrappedPdfiumModule> | null = null;
let pdfiumInstance: WrappedPdfiumModule | null = null;
let docHandle = 0;
let docDataPtr = 0;
let docGeneration = 0;

const renderQueue: QueuedRender[] = [];
const cancelledIds = new Set<number>();
let processingQueue = false;

function getRuntime(mod: WrappedPdfiumModule): RuntimeWithHeaps {
  return mod.pdfium as RuntimeWithHeaps;
}

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(msg, transfer);
}

function rotationToQuarterTurns(rotation: PageRotation): number {
  switch (rotation) {
    case 90:
      return 1;
    case 180:
      return 2;
    case 270:
      return 3;
    case 0:
    default:
      return 0;
  }
}

async function ensurePdfium(): Promise<WrappedPdfiumModule> {
  if (pdfiumInstance) return pdfiumInstance;
  if (!pdfiumPromise) {
    pdfiumPromise = (async () => {
      const wasmResponse = await fetch('/wasm/pdfium.wasm');
      if (!wasmResponse.ok) {
        throw new Error(`Failed to load PDFium WebAssembly (${wasmResponse.status}).`);
      }
      const wasmBinary = await wasmResponse.arrayBuffer();
      const mod = await init({ wasmBinary });
      mod.PDFiumExt_Init();
      pdfiumInstance = mod;
      return mod;
    })().catch((err) => {
      pdfiumPromise = null;
      throw err;
    });
  }
  return pdfiumPromise;
}

function closeActiveDocument(): void {
  docGeneration += 1;
  renderQueue.length = 0;
  cancelledIds.clear();

  if (pdfiumInstance) {
    const runtime = getRuntime(pdfiumInstance);
    if (docHandle !== 0) {
      pdfiumInstance.FPDF_CloseDocument(docHandle);
      docHandle = 0;
    }
    if (docDataPtr !== 0) {
      runtime.wasmExports.free(docDataPtr);
      docDataPtr = 0;
    }
  }
}

function readTitle(mod: WrappedPdfiumModule, doc: number): string | undefined {
  try {
    const byteLen = mod.FPDF_GetMetaText(doc, 'Title', 0, 0);
    if (!byteLen || byteLen <= 2) return undefined;
    const runtime = getRuntime(mod);
    const ptr = runtime.wasmExports.malloc(byteLen);
    if (!ptr) return undefined;
    try {
      mod.FPDF_GetMetaText(doc, 'Title', ptr, byteLen);
      const bytes = runtime.HEAPU8.slice(ptr, ptr + byteLen);
      const decoded = new TextDecoder('utf-16le').decode(bytes).replace(/\0+$/, '').trim();
      return decoded.length > 0 ? decoded : undefined;
    } finally {
      runtime.wasmExports.free(ptr);
    }
  } catch {
    return undefined;
  }
}

async function handleLoad(id: number, fileName: string, buffer: ArrayBuffer): Promise<void> {
  try {
    const mod = await ensurePdfium();
    closeActiveDocument();

    const runtime = getRuntime(mod);
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength === 0) {
      throw new Error('Selected file is empty.');
    }

    const ptr = runtime.wasmExports.malloc(bytes.byteLength);
    if (!ptr) {
      throw new Error('Out of WebAssembly memory while loading PDF.');
    }

    getRuntime(mod).HEAPU8.set(bytes, ptr);

    const handle = mod.FPDF_LoadMemDocument(ptr, bytes.byteLength, '');
    if (handle === 0) {
      const code = mod.FPDF_GetLastError();
      runtime.wasmExports.free(ptr);
      throw new Error(PDFIUM_ERRORS[code] ?? `PDFium failed to open document (code ${code}).`);
    }

    docHandle = handle;
    docDataPtr = ptr;

    const pageCount = mod.FPDF_GetPageCount(handle);
    if (pageCount <= 0) {
      throw new Error('Document contains no readable pages.');
    }

    const pages: PdfPageMeta[] = new Array(pageCount);
    const sizePtr = runtime.wasmExports.malloc(8);
    try {
      for (let i = 0; i < pageCount; i++) {
        let widthPt = 612;
        let heightPt = 792;
        if (sizePtr && mod.FPDF_GetPageSizeByIndexF(handle, i, sizePtr)) {
          const heapF32 = getRuntime(mod).HEAPF32;
          const floatIdx = sizePtr >> 2;
          const w = heapF32[floatIdx];
          const h = heapF32[floatIdx + 1];
          if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
            widthPt = w;
            heightPt = h;
          }
        }
        pages[i] = { index: i, widthPt, heightPt, rotation: 0 };
      }
    } finally {
      if (sizePtr) {
        runtime.wasmExports.free(sizePtr);
      }
    }

    const title = readTitle(mod, handle);
    const meta: PdfDocumentMeta = {
      fileName,
      byteLength: bytes.byteLength,
      pageCount,
      pages,
      title,
    };
    post({ id, type: 'loaded', meta });
  } catch (error) {
    post({
      id,
      type: 'error',
      errorName: error instanceof Error ? error.name : undefined,
      message: error instanceof Error ? error.message : 'Unable to open PDF document.',
    });
  }
}

async function handleRedact(
  id: number,
  buffer: ArrayBuffer,
  targets: Extract<WorkerRequest, { type: 'redact' }>['targets']
): Promise<void> {
  try {
    const mod = await ensurePdfium();
    const report = await applyDestructiveRedactions(mod, new Uint8Array(buffer), targets);
    const copy = new Uint8Array(report.bytes.byteLength);
    copy.set(report.bytes);
    post(
      {
        id,
        type: 'redacted',
        buffer: copy.buffer,
        redactionCount: report.redactionCount,
        removedObjectCount: report.removedObjectCount,
        removedTextCharCount: report.removedTextCharCount,
        metadataStripped: report.metadataStripped,
        verified: report.verified,
      },
      [copy.buffer]
    );
  } catch (error) {
    post({
      id,
      type: 'error',
      errorName: error instanceof Error ? error.name : undefined,
      message: error instanceof Error ? error.message : 'Destructive redaction failed.',
    });
  }
}

async function handleRenderSnapshot(
  id: number,
  pageIndex: number,
  width: number,
  height: number,
  rotation: PageRotation
): Promise<void> {
  if (!pdfiumInstance || docHandle === 0) {
    post({ id, type: 'error', message: 'No PDF document is open.' });
    return;
  }
  const mod = pdfiumInstance;
  const runtime = getRuntime(mod);
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const stride = w * 4;
  const byteLength = stride * h;
  const pageHandle = mod.FPDF_LoadPage(docHandle, pageIndex);
  if (!pageHandle) {
    post({ id, type: 'error', message: `Failed to load page ${pageIndex + 1}.` });
    return;
  }

  let bitmapPtr = 0;
  let bitmapHandle = 0;
  try {
    bitmapPtr = runtime.wasmExports.malloc(byteLength);
    if (!bitmapPtr) throw new Error('Out of WebAssembly memory rendering snapshot.');
    bitmapHandle = mod.FPDFBitmap_CreateEx(w, h, FPDF_BITMAP_BGRA, bitmapPtr, stride);
    if (!bitmapHandle) throw new Error('Failed to create PDFium snapshot bitmap.');
    mod.FPDFBitmap_FillRect(bitmapHandle, 0, 0, w, h, 0xffffffff);
    mod.FPDF_RenderPageBitmap(
      bitmapHandle,
      pageHandle,
      0,
      0,
      w,
      h,
      rotationToQuarterTurns(rotation),
      RENDER_FLAGS
    );
    const rgbaCopy = new Uint8ClampedArray(byteLength);
    rgbaCopy.set(getRuntime(mod).HEAPU8.subarray(bitmapPtr, bitmapPtr + byteLength));
    const bitmap = await createImageBitmap(new ImageData(rgbaCopy, w, h));
    post({ id, type: 'snapshot', pageIndex, width: w, height: h, bitmap }, [bitmap]);
  } catch (error) {
    post({
      id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Failed to render page snapshot.',
    });
  } finally {
    if (bitmapHandle) mod.FPDFBitmap_Destroy(bitmapHandle);
    if (bitmapPtr) getRuntime(mod).wasmExports.free(bitmapPtr);
    mod.FPDF_ClosePage(pageHandle);
  }
}

function handleSearch(id: number, query: string): void {
  if (!pdfiumInstance || docHandle === 0) {
    post({ id, type: 'searchResults', query, matches: [] });
    return;
  }
  try {
    const matches = searchDocumentText(pdfiumInstance, docHandle, query);
    post({ id, type: 'searchResults', query, matches });
  } catch (error) {
    post({
      id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Text search failed.',
    });
  }
}

function handleExtractText(id: number, pageIndex: number): void {
  if (!pdfiumInstance || docHandle === 0) {
    post({ id, type: 'extractedText', pageIndex, text: '' });
    return;
  }
  try {
    const text = extractPageUnicodeText(pdfiumInstance, docHandle, pageIndex);
    post({ id, type: 'extractedText', pageIndex, text });
  } catch (error) {
    post({
      id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Text extraction failed.',
    });
  }
}

async function renderOne(job: QueuedRender, expectedGeneration: number): Promise<void> {
  if (!pdfiumInstance || docHandle === 0 || expectedGeneration !== docGeneration) return;
  if (cancelledIds.has(job.id)) {
    cancelledIds.delete(job.id);
    post({ id: job.id, type: 'cancelled', targetId: job.id });
    return;
  }

  const mod = pdfiumInstance;
  const runtime = getRuntime(mod);
  const width = Math.max(1, Math.round(job.width));
  const height = Math.max(1, Math.round(job.height));
  const stride = width * 4;
  const byteLength = stride * height;

  const pageHandle = mod.FPDF_LoadPage(docHandle, job.pageIndex);
  if (pageHandle === 0) {
    post({ id: job.id, type: 'error', message: `Failed to load page ${job.pageIndex + 1}.` });
    return;
  }

  let bitmapPtr = 0;
  let bitmapHandle = 0;

  try {
    bitmapPtr = runtime.wasmExports.malloc(byteLength);
    if (!bitmapPtr) {
      throw new Error(`Out of WebAssembly memory rendering page ${job.pageIndex + 1}.`);
    }

    bitmapHandle = mod.FPDFBitmap_CreateEx(width, height, FPDF_BITMAP_BGRA, bitmapPtr, stride);
    if (bitmapHandle === 0) {
      throw new Error(`Failed to allocate bitmap for page ${job.pageIndex + 1}.`);
    }

    mod.FPDFBitmap_FillRect(bitmapHandle, 0, 0, width, height, 0xffffffff);
    mod.FPDF_RenderPageBitmap(
      bitmapHandle,
      pageHandle,
      0,
      0,
      width,
      height,
      rotationToQuarterTurns(job.rotation),
      RENDER_FLAGS
    );

    if (cancelledIds.has(job.id) || expectedGeneration !== docGeneration) {
      cancelledIds.delete(job.id);
      post({ id: job.id, type: 'cancelled', targetId: job.id });
      return;
    }

    const rgbaCopy = new Uint8ClampedArray(byteLength);
    rgbaCopy.set(getRuntime(mod).HEAPU8.subarray(bitmapPtr, bitmapPtr + byteLength));

    const imageData = new ImageData(rgbaCopy, width, height);
    const bitmap = await createImageBitmap(imageData);

    if (cancelledIds.has(job.id) || expectedGeneration !== docGeneration) {
      bitmap.close();
      cancelledIds.delete(job.id);
      post({ id: job.id, type: 'cancelled', targetId: job.id });
      return;
    }

    post(
      {
        id: job.id,
        type: 'rendered',
        pageIndex: job.pageIndex,
        width,
        height,
        cacheKey: job.cacheKey,
        bitmap,
      },
      [bitmap]
    );
  } catch (error) {
    post({
      id: job.id,
      type: 'error',
      message: error instanceof Error ? error.message : `Failed to render page ${job.pageIndex + 1}.`,
    });
  } finally {
    if (bitmapHandle !== 0) {
      mod.FPDFBitmap_Destroy(bitmapHandle);
    }
    if (bitmapPtr !== 0) {
      getRuntime(mod).wasmExports.free(bitmapPtr);
    }
    mod.FPDF_ClosePage(pageHandle);
  }
}

function enqueueRender(job: QueuedRender): void {
  const rank = PRIORITY_RANK[job.priority];
  let insertIdx = renderQueue.length;
  for (let i = 0; i < renderQueue.length; i++) {
    if (PRIORITY_RANK[renderQueue[i].priority] > rank) {
      insertIdx = i;
      break;
    }
  }
  renderQueue.splice(insertIdx, 0, job);
  if (!processingQueue) {
    void drainQueue();
  }
}

async function drainQueue(): Promise<void> {
  processingQueue = true;
  try {
    while (renderQueue.length > 0) {
      const next = renderQueue.shift()!;
      if (cancelledIds.has(next.id)) {
        cancelledIds.delete(next.id);
        post({ id: next.id, type: 'cancelled', targetId: next.id });
        continue;
      }
      await renderOne(next, docGeneration);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    processingQueue = false;
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'load':
      void handleLoad(msg.id, msg.fileName, msg.buffer);
      break;
    case 'redact':
      void handleRedact(msg.id, msg.buffer, msg.targets);
      break;
    case 'renderSnapshot':
      void handleRenderSnapshot(msg.id, msg.pageIndex, msg.width, msg.height, msg.rotation ?? 0);
      break;
    case 'search':
      handleSearch(msg.id, msg.query);
      break;
    case 'extractText':
      handleExtractText(msg.id, msg.pageIndex);
      break;
    case 'render':
      enqueueRender({
        id: msg.id,
        pageIndex: msg.pageIndex,
        width: msg.width,
        height: msg.height,
        rotation: msg.rotation ?? 0,
        priority: msg.priority,
        cacheKey: msg.cacheKey,
      });
      break;
    case 'cancel': {
      const idx = renderQueue.findIndex((item) => item.id === msg.targetId);
      if (idx !== -1) {
        renderQueue.splice(idx, 1);
        post({ id: msg.id, type: 'cancelled', targetId: msg.targetId });
      } else {
        cancelledIds.add(msg.targetId);
      }
      break;
    }
    case 'close':
      closeActiveDocument();
      post({ id: msg.id, type: 'closed' });
      break;
  }
};
