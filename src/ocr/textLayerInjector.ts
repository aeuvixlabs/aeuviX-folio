import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import {
  canvasPixelToPdfPoint,
  canvasPixelToPdfRect,
  createBitmapViewportTransform,
  type PageRotation,
} from '@/src/coords';
import type { OcrPageResult, OcrWord } from './types';

export interface TextLayerInjectionReport {
  bytes: Uint8Array;
  injectedPageCount: number;
  injectedWordCount: number;
  textPreview: string;
}

function normalizeRotation(deg: number): PageRotation {
  const m = ((deg % 360) + 360) % 360;
  if (m === 90 || m === 180 || m === 270) return m;
  return 0;
}

/**
 * Sanitizes text to WinAnsi-encodable bytes (StandardFonts.Helvetica) so pdf-lib
 * width measurement and PDF literal string serialization never throw on curly quotes,
 * em-dashes, or ligatures produced by OCR.
 */
function sanitizeForWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '')
    .trim();
}

function escapePdfLiteralString(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Number(value.toFixed(3)).toString();
}

/**
 * Appends an invisible text content stream (`3 Tr`) to a PDF page without disturbing
 * existing operators or wrapping/mutating original graphics state.
 */
function appendRawContentStream(doc: PDFDocument, page: PDFPage, operators: string): void {
  const encoded = new TextEncoder().encode(operators);
  const newStream = doc.context.flateStream(encoded);
  const newStreamRef = doc.context.register(newStream);

  const existingContents = page.node.get(PDFName.of('Contents'));
  if (!existingContents) {
    page.node.set(PDFName.of('Contents'), newStreamRef);
    return;
  }

  const resolved = doc.context.lookup(existingContents);
  if (resolved instanceof PDFArray) {
    resolved.push(newStreamRef);
    return;
  }

  if (resolved instanceof PDFStream || resolved instanceof PDFRawStream) {
    const arr = doc.context.obj([existingContents, newStreamRef]);
    page.node.set(PDFName.of('Contents'), arr);
    return;
  }

  page.node.set(PDFName.of('Contents'), newStreamRef);
}

/**
 * Ensures the page Resources/Font dictionary contains a unique alias pointing to
 * our embedded Helvetica font so injected `Tf` operators always resolve cleanly.
 */
function registerFontAlias(doc: PDFDocument, page: PDFPage, font: PDFFont): string {
  const resources = page.node.normalizedEntries().Resources;
  let fontDict = page.node.normalizedEntries().Font;
  if (!fontDict) {
    fontDict = doc.context.obj({});
    resources.set(PDFName.of('Font'), fontDict);
  }
  const alias = 'FolioOcrHelvetica';
  fontDict.set(PDFName.of(alias), font.ref);
  return alias;
}

/**
 * Converts a single OCR word into PDF invisible-text operators (`3 Tr`) positioned
 * via `/src/coords` (`canvasPixelToPdfRect` + `canvasPixelToPdfPoint`).
 *
 * Text rendering mode 3 (`3 Tr`) guarantees ZERO painted pixels — neither fill nor
 * stroke — so PDFium re-renders are pixel-identical to the original scanned page
 * while native Ctrl+F search and copy-paste work identically to born-digital PDFs.
 */
function buildWordOperators(
  word: OcrWord,
  font: PDFFont,
  fontAlias: string,
  pageWidthPt: number,
  pageHeightPt: number,
  rotation: PageRotation,
  imageWidth: number,
  imageHeight: number,
  appendTrailingSpace: boolean
): { ops: string; sanitizedText: string } | null {
  const cleanText = sanitizeForWinAnsi(word.text);
  if (!cleanText) return null;

  const transform = createBitmapViewportTransform(
    { widthPt: pageWidthPt, heightPt: pageHeightPt, rotation },
    imageWidth,
    imageHeight
  );

  const bboxWidthPx = Math.max(1, word.bbox.x1 - word.bbox.x0);
  const bboxHeightPx = Math.max(1, word.bbox.y1 - word.bbox.y0);

  // Map top-left OCR bitmap bbox into unrotated 72 DPI bottom-left PDF user space
  const pdfRect = canvasPixelToPdfRect(
    {
      x: word.bbox.x0,
      y: word.bbox.y0,
      width: bboxWidthPx,
      height: bboxHeightPx,
    },
    transform
  );

  // Map the exact baseline anchor point when available so glyphs align cleanly
  const baselinePxY =
    word.baselineY !== undefined &&
    word.baselineY >= word.bbox.y0 &&
    word.baselineY <= word.bbox.y1 + bboxHeightPx * 0.25
      ? word.baselineY
      : word.bbox.y1 - bboxHeightPx * 0.12;

  const baselineStartPt = canvasPixelToPdfPoint(
    { x: word.bbox.x0, y: baselinePxY },
    transform
  );
  const baselineEndPt = canvasPixelToPdfPoint(
    { x: word.bbox.x1, y: baselinePxY },
    transform
  );

  // Compute reading-direction unit vector and span directly from mapped PDF points
  const dx = baselineEndPt.x - baselineStartPt.x;
  const dy = baselineEndPt.y - baselineStartPt.y;
  const targetWidthPt = Math.max(0.5, Math.hypot(dx, dy));

  const cos = dx / Math.max(1e-6, Math.hypot(dx, dy));
  const sin = dy / Math.max(1e-6, Math.hypot(dx, dy));

  // Derive font height perpendicular to baseline
  const rawHeightPt =
    rotation === 90 || rotation === 270 ? pdfRect.width : pdfRect.height;
  const fontSizePt = Math.max(2, Math.min(200, rawHeightPt * 0.92));

  // Scale horizontally (`Tz`) so Helvetica advance width fills the exact scanned word box
  const measuredAtSize = Math.max(0.1, font.widthOfTextAtSize(cleanText, fontSizePt));
  const horizontalScalePct = Math.max(20, Math.min(400, (targetWidthPt / measuredAtSize) * 100));

  const emittedText = appendTrailingSpace ? `${cleanText} ` : cleanText;
  const escaped = escapePdfLiteralString(emittedText);

  const ops = [
    `/${fontAlias} ${formatNum(fontSizePt)} Tf`,
    `3 Tr`,
    `${formatNum(horizontalScalePct)} Tz`,
    `${formatNum(cos)} ${formatNum(sin)} ${formatNum(-sin)} ${formatNum(cos)} ${formatNum(
      baselineStartPt.x
    )} ${formatNum(baselineStartPt.y)} Tm`,
    `(${escaped}) Tj`,
  ].join('\n');

  return { ops, sanitizedText: cleanText };
}

/**
 * Injects invisible searchable text layers (`3 Tr`) from one or more OCR page results
 * into PDF bytes via `pdf-lib`.
 *
 * All coordinate transforms route exclusively through `/src/coords`.
 * Original page content streams and embedded raster images are untouched.
 */
export async function injectOcrTextLayers(
  inputBytes: Uint8Array,
  ocrResults: OcrPageResult[]
): Promise<TextLayerInjectionReport> {
  if (ocrResults.length === 0) {
    return {
      bytes: inputBytes,
      injectedPageCount: 0,
      injectedWordCount: 0,
      textPreview: '',
    };
  }

  const pdfDoc = await PDFDocument.load(inputBytes, { updateMetadata: false });
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let injectedPageCount = 0;
  let injectedWordCount = 0;
  const previewWords: string[] = [];

  for (const pageResult of ocrResults) {
    if (pageResult.pageIndex < 0 || pageResult.pageIndex >= pdfDoc.getPageCount()) {
      continue;
    }
    if (pageResult.words.length === 0) {
      continue;
    }

    const page = pdfDoc.getPage(pageResult.pageIndex);
    const { width: pageWidthPt, height: pageHeightPt } = page.getSize();
    const rotation = normalizeRotation(page.getRotation().angle);
    const fontAlias = registerFontAlias(pdfDoc, page, helvetica);

    // Sort words into deterministic reading order (lineIndex asc, x0 asc)
    const sorted = pageResult.words.slice().sort((a, b) => {
      if (a.lineIndex !== b.lineIndex) return a.lineIndex - b.lineIndex;
      return a.bbox.x0 - b.bbox.x0;
    });

    const lines: string[] = ['q', 'BT'];
    let pageWordsInjected = 0;

    for (let i = 0; i < sorted.length; i++) {
      const word = sorted[i];
      const nextWord = sorted[i + 1];
      const appendSpace = Boolean(nextWord && nextWord.lineIndex === word.lineIndex);

      const built = buildWordOperators(
        word,
        helvetica,
        fontAlias,
        pageWidthPt,
        pageHeightPt,
        rotation,
        pageResult.imageWidth,
        pageResult.imageHeight,
        appendSpace
      );
      if (!built) continue;

      lines.push(built.ops);
      pageWordsInjected += 1;
      if (previewWords.length < 40) {
        previewWords.push(built.sanitizedText);
      }
    }

    lines.push('ET', 'Q');

    if (pageWordsInjected > 0) {
      appendRawContentStream(pdfDoc, page, `\n${lines.join('\n')}\n`);
      injectedPageCount += 1;
      injectedWordCount += pageWordsInjected;
    }
  }

  const outBytes = await pdfDoc.save({ useObjectStreams: false });
  return {
    bytes: outBytes,
    injectedPageCount,
    injectedWordCount,
    textPreview: previewWords.join(' '),
  };
}
