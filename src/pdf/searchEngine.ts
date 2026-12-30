import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { PdfRect } from '@/src/coords';

type RuntimeWithHeaps = WrappedPdfiumModule['pdfium'] & {
  HEAPU8: Uint8Array;
  HEAPF64: Float64Array;
};

export interface TextSearchMatch {
  pageIndex: number;
  charIndex: number;
  length: number;
  /** Snippet surrounding the matched text for quick navigation previews. */
  snippet: string;
  /** Bounding rects in unrotated 72 DPI PDF user space for highlighting on Konva canvas. */
  rects: PdfRect[];
}

function rt(mod: WrappedPdfiumModule): RuntimeWithHeaps {
  return mod.pdfium as RuntimeWithHeaps;
}

function readCharBox(
  mod: WrappedPdfiumModule,
  textPage: number,
  charIndex: number,
  doublePtr: number
): PdfRect | null {
  const ok = mod.FPDFText_GetCharBox(
    textPage,
    charIndex,
    doublePtr,
    doublePtr + 8,
    doublePtr + 16,
    doublePtr + 24
  );
  if (!ok) return null;
  const f64 = rt(mod).HEAPF64;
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

/** Merges contiguous per-glyph boxes on the same line into compact highlight rects. */
function mergeLineRects(glyphBoxes: PdfRect[]): PdfRect[] {
  if (glyphBoxes.length === 0) return [];
  const merged: PdfRect[] = [];
  for (const box of glyphBoxes) {
    if (box.width <= 0 && box.height <= 0) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - box.y) < Math.max(prev.height, box.height) * 0.6 &&
      box.x <= prev.x + prev.width + 6
    ) {
      const minX = Math.min(prev.x, box.x);
      const minY = Math.min(prev.y, box.y);
      const maxX = Math.max(prev.x + prev.width, box.x + box.width);
      const maxY = Math.max(prev.y + prev.height, box.y + box.height);
      prev.x = minX;
      prev.y = minY;
      prev.width = maxX - minX;
      prev.height = maxY - minY;
    } else {
      merged.push({ ...box });
    }
  }
  return merged;
}

/**
 * Extracts readable Unicode text from a loaded PDFium document page.
 */
export function extractPageUnicodeText(
  mod: WrappedPdfiumModule,
  docHandle: number,
  pageIndex: number
): string {
  const page = mod.FPDF_LoadPage(docHandle, pageIndex);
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
}

/**
 * Runs case-insensitive Ctrl+F text search across an open PDFium document handle,
 * returning PDF-point bounding rectangles for every match (rendered on Konva canvas).
 */
export function searchDocumentText(
  mod: WrappedPdfiumModule,
  docHandle: number,
  query: string,
  maxMatches = 250
): TextSearchMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const lowerQuery = trimmed.toLowerCase();
  const pageCount = mod.FPDF_GetPageCount(docHandle);
  const matches: TextSearchMatch[] = [];

  const doublePtr = rt(mod).wasmExports.malloc(32);
  if (!doublePtr) return [];

  try {
    for (let p = 0; p < pageCount && matches.length < maxMatches; p++) {
      const page = mod.FPDF_LoadPage(docHandle, p);
      if (!page) continue;
      const textPage = mod.FPDFText_LoadPage(page);
      try {
        if (!textPage) continue;
        const count = mod.FPDFText_CountChars(textPage);
        if (count <= 0) continue;

        const chars: string[] = new Array(count);
        for (let i = 0; i < count; i++) {
          const code = mod.FPDFText_GetUnicode(textPage, i);
          chars[i] = code > 0 ? String.fromCodePoint(code) : '';
        }
        const pageText = chars.join('');
        const lowerText = pageText.toLowerCase();

        // Build map from UTF-16 string offset back to PDFium charIndex
        const offsetToChar: number[] = [];
        for (let i = 0; i < count; i++) {
          const len = chars[i].length;
          for (let k = 0; k < len; k++) {
            offsetToChar.push(i);
          }
        }

        let searchFrom = 0;
        while (searchFrom <= lowerText.length - lowerQuery.length && matches.length < maxMatches) {
          const foundAt = lowerText.indexOf(lowerQuery, searchFrom);
          if (foundAt === -1) break;

          const endOffset = foundAt + lowerQuery.length - 1;
          const startChar = offsetToChar[foundAt] ?? 0;
          const endChar = offsetToChar[endOffset] ?? startChar;

          const boxes: PdfRect[] = [];
          for (let ci = startChar; ci <= endChar; ci++) {
            const box = readCharBox(mod, textPage, ci, doublePtr);
            if (box) boxes.push(box);
          }

          const snippetStart = Math.max(0, foundAt - 20);
          const snippetEnd = Math.min(pageText.length, foundAt + lowerQuery.length + 20);
          const snippet = pageText
            .slice(snippetStart, snippetEnd)
            .replace(/\s+/g, ' ')
            .trim();

          matches.push({
            pageIndex: p,
            charIndex: startChar,
            length: endChar - startChar + 1,
            snippet,
            rects: mergeLineRects(boxes),
          });

          searchFrom = foundAt + Math.max(1, lowerQuery.length);
        }
      } finally {
        if (textPage) mod.FPDFText_ClosePage(textPage);
        mod.FPDF_ClosePage(page);
      }
    }
  } finally {
    rt(mod).wasmExports.free(doublePtr);
  }

  return matches;
}
