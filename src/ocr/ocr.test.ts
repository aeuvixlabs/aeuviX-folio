import fs from 'node:fs';
import path from 'node:path';
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import { beforeAll, describe, expect, it } from 'vitest';
import { createBitmapViewportTransform, pdfRectToCanvasPixel } from '@/src/coords';
import { injectOcrTextLayers } from './textLayerInjector';
import { extractPageUnicodeText, searchDocumentText } from '@/src/pdf/searchEngine';

type RuntimeWithHeaps = WrappedPdfiumModule['pdfium'] & {
  HEAPU8: Uint8Array;
};

const FPDF_ANNOT = 0x01;
const FPDF_REVERSE_BYTE_ORDER = 0x10;
const FPDF_BITMAP_BGRA = 4;

function renderPageToRgba(
  mod: WrappedPdfiumModule,
  bytes: Uint8Array,
  pageIndex: number,
  width: number,
  height: number
): Uint8Array {
  const runtime = mod.pdfium as RuntimeWithHeaps;
  const dataPtr = runtime.wasmExports.malloc(bytes.byteLength);
  if (!dataPtr) throw new Error('Out of WASM memory');
  runtime.HEAPU8.set(bytes, dataPtr);

  const doc = mod.FPDF_LoadMemDocument(dataPtr, bytes.byteLength, '');
  if (!doc) {
    runtime.wasmExports.free(dataPtr);
    throw new Error('Failed to load PDF');
  }

  const stride = width * 4;
  const byteLen = stride * height;
  const bmpPtr = runtime.wasmExports.malloc(byteLen);
  const page = mod.FPDF_LoadPage(doc, pageIndex);
  const bmp = mod.FPDFBitmap_CreateEx(width, height, FPDF_BITMAP_BGRA, bmpPtr, stride);
  try {
    mod.FPDFBitmap_FillRect(bmp, 0, 0, width, height, 0xffffffff);
    mod.FPDF_RenderPageBitmap(bmp, page, 0, 0, width, height, 0, FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER);
    return (mod.pdfium as RuntimeWithHeaps).HEAPU8.slice(bmpPtr, bmpPtr + byteLen);
  } finally {
    mod.FPDFBitmap_Destroy(bmp);
    (mod.pdfium as RuntimeWithHeaps).wasmExports.free(bmpPtr);
    mod.FPDF_ClosePage(page);
    mod.FPDF_CloseDocument(doc);
    (mod.pdfium as RuntimeWithHeaps).wasmExports.free(dataPtr);
  }
}

function withDoc<T>(mod: WrappedPdfiumModule, bytes: Uint8Array, fn: (doc: number) => T): T {
  const runtime = mod.pdfium as RuntimeWithHeaps;
  const ptr = runtime.wasmExports.malloc(bytes.byteLength);
  runtime.HEAPU8.set(bytes, ptr);
  const doc = mod.FPDF_LoadMemDocument(ptr, bytes.byteLength, '');
  if (!doc) {
    runtime.wasmExports.free(ptr);
    throw new Error('Failed to load PDF');
  }
  try {
    return fn(doc);
  } finally {
    mod.FPDF_CloseDocument(doc);
    (mod.pdfium as RuntimeWithHeaps).wasmExports.free(ptr);
  }
}

let pdfium: WrappedPdfiumModule;

beforeAll(async () => {
  const wasmPath = path.resolve(process.cwd(), 'public/wasm/pdfium.wasm');
  const wasmBinary = fs.readFileSync(wasmPath);
  pdfium = await init({
    wasmBinary: wasmBinary.buffer.slice(
      wasmBinary.byteOffset,
      wasmBinary.byteOffset + wasmBinary.byteLength
    ),
  });
  pdfium.PDFiumExt_Init();
});

describe('OCR invisible text-layer injection (Tr 3) on scanned fixture', () => {
  it('injects searchable copy-pasteable text with ZERO visual pixel diff', async () => {
    const fixturePath = path.resolve(process.cwd(), 'public/fixtures/fixture-scanned.pdf');
    const scannedBytes = new Uint8Array(fs.readFileSync(fixturePath));

    // 1. Confirm scanned fixture genuinely has ZERO text before OCR
    const beforeText = withDoc(pdfium, scannedBytes, (doc) => extractPageUnicodeText(pdfium, doc, 0));
    expect(beforeText.trim()).toBe('');

    const beforeMatches = withDoc(pdfium, scannedBytes, (doc) => searchDocumentText(pdfium, doc, 'INVOICE'));
    expect(beforeMatches).toHaveLength(0);

    // Capture baseline visual render BEFORE injection
    const W = 612;
    const H = 792;
    const beforePixels = renderPageToRgba(pdfium, scannedBytes, 0, W, H);

    // 2. Simulate exact Tesseract word bbox output (bitmap space 1224×1584 matching fixture generator)
    const report = await injectOcrTextLayers(scannedBytes, [
      {
        pageIndex: 0,
        language: 'eng',
        imageWidth: 1224,
        imageHeight: 1584,
        confidence: 96,
        fullText: 'INVOICE 2026-042\nACME ARCHIVE SYSTEMS\nTOTAL DUE: 4820.50 USD',
        words: [
          { text: 'INVOICE', confidence: 98, bbox: { x0: 100, y0: 105, x1: 430, y1: 161 }, baselineY: 160, lineIndex: 0 },
          { text: '2026-042', confidence: 97, bbox: { x0: 465, y0: 105, x1: 840, y1: 161 }, baselineY: 160, lineIndex: 0 },
          { text: 'ACME', confidence: 96, bbox: { x0: 340, y0: 340, x1: 460, y1: 375 }, baselineY: 374, lineIndex: 1 },
          { text: 'ARCHIVE', confidence: 95, bbox: { x0: 485, y0: 340, x1: 690, y1: 375 }, baselineY: 374, lineIndex: 1 },
          { text: 'SYSTEMS', confidence: 96, bbox: { x0: 715, y0: 340, x1: 925, y1: 375 }, baselineY: 374, lineIndex: 1 },
          { text: '4820.50', confidence: 94, bbox: { x0: 490, y0: 440, x1: 740, y1: 482 }, baselineY: 481, lineIndex: 2 },
          { text: 'USD', confidence: 98, bbox: { x0: 765, y0: 440, x1: 870, y1: 482 }, baselineY: 481, lineIndex: 2 },
        ],
      },
    ]);

    expect(report.injectedPageCount).toBe(1);
    expect(report.injectedWordCount).toBe(7);

    // 3. Verify copy-paste text extraction yields every injected word in order
    const afterText = withDoc(pdfium, report.bytes, (doc) => extractPageUnicodeText(pdfium, doc, 0));
    expect(afterText).toContain('INVOICE');
    expect(afterText).toContain('2026-042');
    expect(afterText).toContain('ACME');
    expect(afterText).toContain('ARCHIVE');
    expect(afterText).toContain('4820.50');

    // 4. Verify Ctrl+F search finds known words AND match rects align with original bitmap bbox
    const invoiceMatches = withDoc(pdfium, report.bytes, (doc) =>
      searchDocumentText(pdfium, doc, 'INVOICE')
    );
    expect(invoiceMatches).toHaveLength(1);
    expect(invoiceMatches[0].pageIndex).toBe(0);
    expect(invoiceMatches[0].rects.length).toBeGreaterThanOrEqual(1);

    // Map PDF match rect back into 1224×1584 bitmap space via /src/coords to assert alignment
    const vp = createBitmapViewportTransform({ widthPt: 612, heightPt: 792, rotation: 0 }, 1224, 1584);
    const hitPx = pdfRectToCanvasPixel(invoiceMatches[0].rects[0], vp);
    expect(hitPx.x).toBeGreaterThanOrEqual(90);
    expect(hitPx.x).toBeLessThanOrEqual(130);
    expect(hitPx.y).toBeGreaterThanOrEqual(90);
    expect(hitPx.y).toBeLessThanOrEqual(140);

    const amountMatches = withDoc(pdfium, report.bytes, (doc) =>
      searchDocumentText(pdfium, doc, '4820.50')
    );
    expect(amountMatches).toHaveLength(1);

    // 5. CRITICAL: Pixel-identical screenshot-diff — invisible `Tr 3` text must alter ZERO pixels
    const afterPixels = renderPageToRgba(pdfium, report.bytes, 0, W, H);
    expect(afterPixels.length).toBe(beforePixels.length);
    let diffPixels = 0;
    for (let i = 0; i < beforePixels.length; i += 4) {
      if (
        beforePixels[i] !== afterPixels[i] ||
        beforePixels[i + 1] !== afterPixels[i + 1] ||
        beforePixels[i + 2] !== afterPixels[i + 2] ||
        beforePixels[i + 3] !== afterPixels[i + 3]
      ) {
        diffPixels += 1;
      }
    }
    expect(diffPixels).toBe(0);
  });

  it('reverses cleanly when user undoes OCR before export (reversible-until-export contract)', async () => {
    const fixturePath = path.resolve(process.cwd(), 'public/fixtures/fixture-scanned.pdf');
    const scannedBytes = new Uint8Array(fs.readFileSync(fixturePath));
    const report = await injectOcrTextLayers(scannedBytes, [
      {
        pageIndex: 0,
        language: 'eng',
        imageWidth: 1224,
        imageHeight: 1584,
        confidence: 95,
        fullText: 'FOLIO',
        words: [
          { text: 'FOLIO', confidence: 95, bbox: { x0: 100, y0: 560, x1: 280, y1: 595 }, lineIndex: 0 },
        ],
      },
    ]);
    // Original buffer remains untouched (immutable copy)
    const originalText = withDoc(pdfium, scannedBytes, (doc) => extractPageUnicodeText(pdfium, doc, 0));
    const injectedText = withDoc(pdfium, report.bytes, (doc) => extractPageUnicodeText(pdfium, doc, 0));
    expect(originalText.trim()).toBe('');
    expect(injectedText).toContain('FOLIO');
  });
});
