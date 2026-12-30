import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import { PDFDocument, PDFName } from 'pdf-lib';
import {
  getDisplayPageSizePt,
  pdfRectToCanvasCss,
  canvasCssToPdfRect,
  type PageRotation,
  type PdfRect,
} from '@/src/coords';

// PDFium object type constants (fpdf_edit.h)
export const FPDF_PAGEOBJ_UNKNOWN = 0;
export const FPDF_PAGEOBJ_TEXT = 1;
export const FPDF_PAGEOBJ_PATH = 2;
export const FPDF_PAGEOBJ_IMAGE = 3;
export const FPDF_PAGEOBJ_SHADING = 4;
export const FPDF_PAGEOBJ_FORM = 5;

const FPDF_FILLMODE_WINDING = 2;

export interface RedactionTarget {
  /** Zero-based page index inside the materialized PDF being redacted. */
  pageIndex: number;
  /** Redaction rect in display-oriented PDF points (72 DPI, bottom-left origin). */
  rect: PdfRect;
}

export interface RedactionReport {
  bytes: Uint8Array;
  redactionCount: number;
  removedObjectCount: number;
  removedTextCharCount: number;
  metadataStripped: boolean;
  verified: boolean;
}

export class RedactionUnsupportedError extends Error {
  readonly pageIndex: number;
  readonly objectType: 'Form XObject' | 'Image XObject';
  readonly objectCount: number;

  constructor(pageIndex: number, objectType: 'Form XObject' | 'Image XObject', objectCount: number) {
    super(
      `Cannot safely redact page ${pageIndex + 1}: ${objectCount} intersecting ${objectType}${
        objectCount === 1 ? '' : 's'
      } detected. PDFium WebAssembly cannot guarantee leak-free destructive rewriting of ${objectType} streams without risking residual data or cross-page corruption. Redaction was aborted and nothing was blacked out.`
    );
    this.name = 'RedactionUnsupportedError';
    this.pageIndex = pageIndex;
    this.objectType = objectType;
    this.objectCount = objectCount;
  }
}

export class RedactionVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedactionVerificationError';
  }
}

type RuntimeWithHeaps = WrappedPdfiumModule['pdfium'] & {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  HEAPF64: Float64Array;
};

function runtimeOf(mod: WrappedPdfiumModule): RuntimeWithHeaps {
  return mod.pdfium as RuntimeWithHeaps;
}

function rectsIntersect(a: PdfRect, b: PdfRect, epsilon = 0.5): boolean {
  const ax2 = a.x + a.width;
  const ay2 = a.y + a.height;
  const bx2 = b.x + b.width;
  const by2 = b.y + b.height;
  return a.x - epsilon < bx2 && ax2 + epsilon > b.x && a.y - epsilon < by2 && ay2 + epsilon > b.y;
}

function isRectNearlyEqual(a: PdfRect, b: PdfRect, tol = 1.5): boolean {
  return (
    Math.abs(a.x - b.x) <= tol &&
    Math.abs(a.y - b.y) <= tol &&
    Math.abs(a.width - b.width) <= tol &&
    Math.abs(a.height - b.height) <= tol
  );
}

function normalizeRotation(deg: number): PageRotation {
  const mod = ((Math.round(deg) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

/**
 * Converts a display-space redaction rectangle (from the viewer overlay where
 * intrinsic page rotation is already reflected in width/height) into unrotated
 * PDF user space (where FPDFPageObj_GetBounds and FPDFText_GetCharBox live),
 * routing exclusively through src/coords/index.ts.
 */
function displayRectToUnrotatedPdfRect(
  displayRect: PdfRect,
  unrotatedWidthPt: number,
  unrotatedHeightPt: number,
  rotation: PageRotation
): PdfRect {
  if (rotation === 0) {
    return displayRect;
  }
  const displaySize = getDisplayPageSizePt({
    widthPt: unrotatedWidthPt,
    heightPt: unrotatedHeightPt,
    rotation,
  });
  // Treat the display-oriented page as rotation=0 to get CSS coords, then invert using actual rotation
  const cssRect = pdfRectToCanvasCss(displayRect, {
    zoom: 1,
    dpr: 1,
    pageWidthPt: displaySize.widthPt,
    pageHeightPt: displaySize.heightPt,
    rotation: 0,
  });
  return canvasCssToPdfRect(cssRect, {
    zoom: 1,
    dpr: 1,
    pageWidthPt: unrotatedWidthPt,
    pageHeightPt: unrotatedHeightPt,
    rotation,
  });
}

function readObjectBounds(
  mod: WrappedPdfiumModule,
  objHandle: number,
  floatPtr: number
): PdfRect | null {
  const ok = mod.FPDFPageObj_GetBounds(
    objHandle,
    floatPtr,
    floatPtr + 4,
    floatPtr + 8,
    floatPtr + 12
  );
  if (!ok) return null;
  const f32 = runtimeOf(mod).HEAPF32;
  const base = floatPtr >> 2;
  const left = f32[base];
  const bottom = f32[base + 1];
  const right = f32[base + 2];
  const top = f32[base + 3];
  if (![left, bottom, right, top].every(Number.isFinite)) return null;
  return {
    x: Math.min(left, right),
    y: Math.min(bottom, top),
    width: Math.abs(right - left),
    height: Math.abs(top - bottom),
  };
}

function readCharBox(
  mod: WrappedPdfiumModule,
  textPage: number,
  charIndex: number,
  doublePtr: number
): PdfRect | null {
  // FPDFText_GetCharBox parameter order is: left, right, bottom, top (double*)
  const ok = mod.FPDFText_GetCharBox(
    textPage,
    charIndex,
    doublePtr,
    doublePtr + 8,
    doublePtr + 16,
    doublePtr + 24
  );
  if (!ok) return null;
  const f64 = runtimeOf(mod).HEAPF64;
  const base = doublePtr >> 3;
  const left = f64[base];
  const right = f64[base + 1];
  const bottom = f64[base + 2];
  const top = f64[base + 3];
  if (![left, right, bottom, top].every(Number.isFinite)) return null;
  return {
    x: Math.min(left, right),
    y: Math.min(bottom, top),
    width: Math.abs(right - left),
    height: Math.abs(top - bottom),
  };
}

function saveDocumentToBytes(mod: WrappedPdfiumModule, docHandle: number): Uint8Array {
  const writer = mod.PDFiumExt_OpenFileWriter();
  if (!writer) {
    throw new Error('Failed to open PDFium memory writer.');
  }
  try {
    const ok = mod.PDFiumExt_SaveAsCopy(docHandle, writer);
    if (!ok) {
      throw new Error('PDFium failed to serialize modified PDF.');
    }
    const size = mod.PDFiumExt_GetFileWriterSize(writer);
    if (size <= 0) {
      throw new Error('PDFium serialized an empty document.');
    }
    const rt = runtimeOf(mod);
    const outPtr = rt.wasmExports.malloc(size);
    if (!outPtr) {
      throw new Error('Out of WebAssembly memory while exporting PDF.');
    }
    try {
      mod.PDFiumExt_GetFileWriterData(writer, outPtr, size);
      return runtimeOf(mod).HEAPU8.slice(outPtr, outPtr + size);
    } finally {
      runtimeOf(mod).wasmExports.free(outPtr);
    }
  } finally {
    mod.PDFiumExt_CloseFileWriter(writer);
  }
}

/**
 * Strips ALL document metadata AND garbage-collects unreferenced orphaned objects
 * (old Info dictionaries, XMP Metadata streams, and superseded content streams)
 * by copying only the active page tree into a fresh PDFDocument via pdf-lib.
 */
export async function stripAllPdfMetadata(inputBytes: Uint8Array): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(inputBytes, { updateMetadata: false });
  const cleanDoc = await PDFDocument.create({ updateMetadata: false });

  const indices = srcDoc.getPageIndices();
  const copiedPages = await cleanDoc.copyPages(srcDoc, indices);
  for (const page of copiedPages) {
    page.node.delete(PDFName.of('Metadata'));
    page.node.delete(PDFName.of('PieceInfo'));
    cleanDoc.addPage(page);
  }

  cleanDoc.catalog.delete(PDFName.of('Metadata'));
  cleanDoc.catalog.delete(PDFName.of('PieceInfo'));
  cleanDoc.catalog.delete(PDFName.of('StructTreeRoot'));

  // Remove Info dictionary reference so Title/Author/Subject/Producer are completely absent
  const trailerInfo = cleanDoc.context.trailerInfo as { Info?: unknown };
  if (trailerInfo.Info) {
    delete trailerInfo.Info;
  }

  return await cleanDoc.save({ useObjectStreams: false });
}

/**
 * Extracts all visible Unicode text from a PDF page via PDFium (equivalent to pdftotext).
 */
export function extractPageTextWithPdfium(
  mod: WrappedPdfiumModule,
  bytes: Uint8Array,
  pageIndex: number
): string {
  const rt = runtimeOf(mod);
  const dataPtr = rt.wasmExports.malloc(bytes.byteLength);
  if (!dataPtr) throw new Error('Out of WASM memory during text extraction.');
  runtimeOf(mod).HEAPU8.set(bytes, dataPtr);
  const doc = mod.FPDF_LoadMemDocument(dataPtr, bytes.byteLength, '');
  if (!doc) {
    runtimeOf(mod).wasmExports.free(dataPtr);
    throw new Error('Failed to load PDF for text extraction.');
  }
  try {
    const page = mod.FPDF_LoadPage(doc, pageIndex);
    if (!page) return '';
    const textPage = mod.FPDFText_LoadPage(page);
    try {
      if (!textPage) return '';
      const count = mod.FPDFText_CountChars(textPage);
      let out = '';
      for (let i = 0; i < count; i++) {
        const code = mod.FPDFText_GetUnicode(textPage, i);
        if (code > 0) out += String.fromCodePoint(code);
      }
      return out;
    } finally {
      if (textPage) mod.FPDFText_ClosePage(textPage);
      mod.FPDF_ClosePage(page);
    }
  } finally {
    mod.FPDF_CloseDocument(doc);
    runtimeOf(mod).wasmExports.free(dataPtr);
  }
}

export interface PageObjectAudit {
  objectCount: number;
  intersectingTypes: number[];
  intersectingTextChars: number;
}

/**
 * Audits a PDF page region via PDFium object enumeration & text char boxes.
 */
export function auditRegionWithPdfium(
  mod: WrappedPdfiumModule,
  bytes: Uint8Array,
  pageIndex: number,
  targetUnrotatedRect: PdfRect
): PageObjectAudit {
  const rt = runtimeOf(mod);
  const dataPtr = rt.wasmExports.malloc(bytes.byteLength);
  const floatPtr = rt.wasmExports.malloc(16);
  const doublePtr = rt.wasmExports.malloc(32);
  if (!dataPtr || !floatPtr || !doublePtr) {
    if (dataPtr) rt.wasmExports.free(dataPtr);
    if (floatPtr) rt.wasmExports.free(floatPtr);
    if (doublePtr) rt.wasmExports.free(doublePtr);
    throw new Error('Out of WASM memory during object audit.');
  }

  runtimeOf(mod).HEAPU8.set(bytes, dataPtr);
  const doc = mod.FPDF_LoadMemDocument(dataPtr, bytes.byteLength, '');
  if (!doc) {
    runtimeOf(mod).wasmExports.free(dataPtr);
    runtimeOf(mod).wasmExports.free(floatPtr);
    runtimeOf(mod).wasmExports.free(doublePtr);
    throw new Error('Failed to load PDF for region audit.');
  }

  try {
    const page = mod.FPDF_LoadPage(doc, pageIndex);
    if (!page) return { objectCount: 0, intersectingTypes: [], intersectingTextChars: 0 };
    const textPage = mod.FPDFText_LoadPage(page);
    try {
      const objectCount = mod.FPDFPage_CountObjects(page);
      const intersectingTypes: number[] = [];
      for (let i = 0; i < objectCount; i++) {
        const obj = mod.FPDFPage_GetObject(page, i);
        if (!obj) continue;
        const bounds = readObjectBounds(mod, obj, floatPtr);
        if (bounds && rectsIntersect(bounds, targetUnrotatedRect, 0)) {
          intersectingTypes.push(mod.FPDFPageObj_GetType(obj));
        }
      }

      let intersectingTextChars = 0;
      if (textPage) {
        const charCount = mod.FPDFText_CountChars(textPage);
        for (let i = 0; i < charCount; i++) {
          const code = mod.FPDFText_GetUnicode(textPage, i);
          if (code === 0 || code === 10 || code === 13 || code === 32) continue;
          const box = readCharBox(mod, textPage, i, doublePtr);
          if (box && rectsIntersect(box, targetUnrotatedRect, 0)) {
            intersectingTextChars += 1;
          }
        }
      }

      return { objectCount, intersectingTypes, intersectingTextChars };
    } finally {
      if (textPage) mod.FPDFText_ClosePage(textPage);
      mod.FPDF_ClosePage(page);
    }
  } finally {
    mod.FPDF_CloseDocument(doc);
    runtimeOf(mod).wasmExports.free(dataPtr);
    runtimeOf(mod).wasmExports.free(floatPtr);
    runtimeOf(mod).wasmExports.free(doublePtr);
  }
}

/**
 * Performs TRUE DESTRUCTIVE REDACTION on PDF bytes using PDFium WebAssembly
 * plus complete metadata stripping via pdf-lib and a mandatory post-save
 * verification audit.
 */
export async function applyDestructiveRedactions(
  mod: WrappedPdfiumModule,
  inputBytes: Uint8Array,
  targets: readonly RedactionTarget[]
): Promise<RedactionReport> {
  if (targets.length === 0) {
    return {
      bytes: inputBytes,
      redactionCount: 0,
      removedObjectCount: 0,
      removedTextCharCount: 0,
      metadataStripped: false,
      verified: true,
    };
  }

  // Read unrotated MediaBox + Rotation per page from pdf-lib
  const metaDoc = await PDFDocument.load(inputBytes, { updateMetadata: false });
  const pageInfos = metaDoc.getPages().map((p) => {
    const mediaBox = p.getMediaBox();
    return {
      widthPt: mediaBox.width,
      heightPt: mediaBox.height,
      rotation: normalizeRotation(p.getRotation().angle),
    };
  });

  // Group redactions by page and transform into unrotated PDF user space
  const byPage = new Map<number, PdfRect[]>();
  for (const target of targets) {
    const info = pageInfos[target.pageIndex];
    if (!info) continue;
    const unrotatedRect = displayRectToUnrotatedPdfRect(
      target.rect,
      info.widthPt,
      info.heightPt,
      info.rotation
    );
    const list = byPage.get(target.pageIndex) ?? [];
    list.push(unrotatedRect);
    byPage.set(target.pageIndex, list);
  }

  const rt = runtimeOf(mod);
  const dataPtr = rt.wasmExports.malloc(inputBytes.byteLength);
  const floatPtr = rt.wasmExports.malloc(16);
  const doublePtr = rt.wasmExports.malloc(32);

  if (!dataPtr || !floatPtr || !doublePtr) {
    if (dataPtr) rt.wasmExports.free(dataPtr);
    if (floatPtr) rt.wasmExports.free(floatPtr);
    if (doublePtr) rt.wasmExports.free(doublePtr);
    throw new Error('Out of WebAssembly memory while preparing destructive redaction.');
  }

  runtimeOf(mod).HEAPU8.set(inputBytes, dataPtr);
  const docHandle = mod.FPDF_LoadMemDocument(dataPtr, inputBytes.byteLength, '');
  if (!docHandle) {
    runtimeOf(mod).wasmExports.free(dataPtr);
    runtimeOf(mod).wasmExports.free(floatPtr);
    runtimeOf(mod).wasmExports.free(doublePtr);
    throw new Error('PDFium could not load document for redaction.');
  }

  let removedObjectCount = 0;
  let removedTextCharCount = 0;
  let redactedBytes: Uint8Array;

  try {
    // Pass 1: Strict pre-flight safety scan — FAIL LOUDLY on Form XObjects or Image XObjects
    // Store stable object INDICES (never raw pointers across FPDF_ClosePage / FPDF_LoadPage!)
    const removalPlan = new Map<number, Set<number>>();
    for (const [pageIndex, rects] of byPage.entries()) {
      const page = mod.FPDF_LoadPage(docHandle, pageIndex);
      if (!page) {
        throw new Error(`Could not load page ${pageIndex + 1} for redaction inspection.`);
      }
      const textPage = mod.FPDFText_LoadPage(page);
      try {
        const objCount = mod.FPDFPage_CountObjects(page);
        let formCount = 0;
        let imageCount = 0;
        const removeIndices = new Set<number>();
        const handleToIndex = new Map<number, number>();

        for (let i = 0; i < objCount; i++) {
          const obj = mod.FPDFPage_GetObject(page, i);
          if (!obj) continue;
          handleToIndex.set(obj, i);
          const bounds = readObjectBounds(mod, obj, floatPtr);
          if (!bounds) continue;
          if (!rects.some((r) => rectsIntersect(bounds, r))) continue;

          const type = mod.FPDFPageObj_GetType(obj);
          if (type === FPDF_PAGEOBJ_FORM) {
            formCount += 1;
          } else if (type === FPDF_PAGEOBJ_IMAGE) {
            imageCount += 1;
          } else if (
            type === FPDF_PAGEOBJ_TEXT ||
            type === FPDF_PAGEOBJ_PATH ||
            type === FPDF_PAGEOBJ_SHADING
          ) {
            removeIndices.add(i);
          }
        }

        if (formCount > 0) {
          throw new RedactionUnsupportedError(pageIndex, 'Form XObject', formCount);
        }
        if (imageCount > 0) {
          throw new RedactionUnsupportedError(pageIndex, 'Image XObject', imageCount);
        }

        // Cross-check every text glyph box to catch any text object whose loose bounds missed
        if (textPage) {
          const charCount = mod.FPDFText_CountChars(textPage);
          for (let ci = 0; ci < charCount; ci++) {
            const box = readCharBox(mod, textPage, ci, doublePtr);
            if (!box || !rects.some((r) => rectsIntersect(box, r))) continue;
            removedTextCharCount += 1;
            const ownerObj = mod.FPDFText_GetTextObject(textPage, ci);
            const ownerIdx = ownerObj ? handleToIndex.get(ownerObj) : undefined;
            if (ownerIdx !== undefined) {
              removeIndices.add(ownerIdx);
            }
          }
        }

        removalPlan.set(pageIndex, removeIndices);
      } finally {
        if (textPage) mod.FPDFText_ClosePage(textPage);
        mod.FPDF_ClosePage(page);
      }
    }

    // Pass 2: Destructively delete objects from content streams & insert solid opaque redaction rects
    for (const [pageIndex, rects] of byPage.entries()) {
      const page = mod.FPDF_LoadPage(docHandle, pageIndex);
      if (!page) continue;
      try {
        const toRemoveIndices = removalPlan.get(pageIndex) ?? new Set<number>();
        const objCount = mod.FPDFPage_CountObjects(page);

        // Remove in reverse index order so lower object indices never shift
        for (let i = objCount - 1; i >= 0; i--) {
          if (!toRemoveIndices.has(i)) continue;
          const obj = mod.FPDFPage_GetObject(page, i);
          if (obj && mod.FPDFPage_RemoveObject(page, obj)) {
            mod.FPDFPageObj_Destroy(obj);
            removedObjectCount += 1;
          }
        }

        // Commit removals to the page content stream first
        if (!mod.FPDFPage_GenerateContent(page)) {
          throw new Error(`PDFium failed to rewrite content stream on page ${pageIndex + 1}.`);
        }

        // Insert opaque black redaction cover rectangle strictly AFTER content removal
        for (const rect of rects) {
          const coverObj = mod.FPDFPageObj_CreateNewRect(rect.x, rect.y, rect.width, rect.height);
          if (!coverObj) {
            throw new Error(`Failed to create redaction rectangle on page ${pageIndex + 1}.`);
          }
          mod.FPDFPageObj_SetFillColor(coverObj, 0, 0, 0, 255);
          mod.FPDFPath_SetDrawMode(coverObj, FPDF_FILLMODE_WINDING, false);
          mod.FPDFPage_InsertObject(page, coverObj);
        }

        if (!mod.FPDFPage_GenerateContent(page)) {
          throw new Error(`PDFium failed to finalize redaction appearance on page ${pageIndex + 1}.`);
        }
      } finally {
        mod.FPDF_ClosePage(page);
      }
    }

    redactedBytes = saveDocumentToBytes(mod, docHandle);
  } finally {
    mod.FPDF_CloseDocument(docHandle);
    runtimeOf(mod).wasmExports.free(dataPtr);
    runtimeOf(mod).wasmExports.free(floatPtr);
    runtimeOf(mod).wasmExports.free(doublePtr);
  }

  // Pass 3: Strip ALL metadata (Info dict + XMP + PieceInfo + StructTreeRoot) via pdf-lib
  const strippedBytes = await stripAllPdfMetadata(redactedBytes);

  // Pass 4: Mandatory self-verification reload — never ship a silent leak!
  const verifyRt = runtimeOf(mod);
  const vDataPtr = verifyRt.wasmExports.malloc(strippedBytes.byteLength);
  const vFloatPtr = verifyRt.wasmExports.malloc(16);
  const vDoublePtr = verifyRt.wasmExports.malloc(32);
  if (!vDataPtr || !vFloatPtr || !vDoublePtr) {
    if (vDataPtr) verifyRt.wasmExports.free(vDataPtr);
    if (vFloatPtr) verifyRt.wasmExports.free(vFloatPtr);
    if (vDoublePtr) verifyRt.wasmExports.free(vDoublePtr);
    throw new RedactionVerificationError('Out of WebAssembly memory during post-redaction audit.');
  }

  runtimeOf(mod).HEAPU8.set(strippedBytes, vDataPtr);
  const vDoc = mod.FPDF_LoadMemDocument(vDataPtr, strippedBytes.byteLength, '');
  if (!vDoc) {
    runtimeOf(mod).wasmExports.free(vDataPtr);
    runtimeOf(mod).wasmExports.free(vFloatPtr);
    runtimeOf(mod).wasmExports.free(vDoublePtr);
    throw new RedactionVerificationError('Could not reload redacted PDF for leak verification.');
  }

  try {
    for (const [pageIndex, rects] of byPage.entries()) {
      const page = mod.FPDF_LoadPage(vDoc, pageIndex);
      if (!page) continue;
      const textPage = mod.FPDFText_LoadPage(page);
      try {
        if (textPage) {
          const charCount = mod.FPDFText_CountChars(textPage);
          for (let ci = 0; ci < charCount; ci++) {
            const code = mod.FPDFText_GetUnicode(textPage, ci);
            if (code === 0 || code === 10 || code === 13 || code === 32) continue;
            const box = readCharBox(mod, textPage, ci, vDoublePtr);
            if (box && rects.some((r) => rectsIntersect(box, r, 0))) {
              throw new RedactionVerificationError(
                `Post-redaction audit FAILED on page ${pageIndex + 1}: residual text glyphs remained inside a redaction region. Export aborted.`
              );
            }
          }
        }

        const objCount = mod.FPDFPage_CountObjects(page);
        for (let i = 0; i < objCount; i++) {
          const obj = mod.FPDFPage_GetObject(page, i);
          if (!obj) continue;
          const bounds = readObjectBounds(mod, obj, vFloatPtr);
          if (!bounds) continue;
          const type = mod.FPDFPageObj_GetType(obj);
          const intersectsAny = rects.some((r) => rectsIntersect(bounds, r, 0));
          if (!intersectsAny) continue;

          // Only the opaque black cover rectangle we inserted is allowed inside the redaction region
          const isInsertedCover =
            type === FPDF_PAGEOBJ_PATH && rects.some((r) => isRectNearlyEqual(bounds, r, 1.5));
          if (!isInsertedCover) {
            throw new RedactionVerificationError(
              `Post-redaction audit FAILED on page ${pageIndex + 1}: residual PDF object (type ${type}) remained inside a redaction region. Export aborted.`
            );
          }
        }
      } finally {
        if (textPage) mod.FPDFText_ClosePage(textPage);
        mod.FPDF_ClosePage(page);
      }
    }
  } finally {
    mod.FPDF_CloseDocument(vDoc);
    runtimeOf(mod).wasmExports.free(vDataPtr);
    runtimeOf(mod).wasmExports.free(vFloatPtr);
    runtimeOf(mod).wasmExports.free(vDoublePtr);
  }

  return {
    bytes: strippedBytes,
    redactionCount: targets.length,
    removedObjectCount,
    removedTextCharCount,
    metadataStripped: true,
    verified: true,
  };
}
