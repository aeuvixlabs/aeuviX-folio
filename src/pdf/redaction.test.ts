import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import { PDFDocument, PDFName } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyDestructiveRedactions,
  auditRegionWithPdfium,
  extractPageTextWithPdfium,
  FPDF_PAGEOBJ_PATH,
  RedactionUnsupportedError,
} from './redactionEngine';

function collectInflatedPdfStreams(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const latin1 = buf.toString('latin1');
  const pieces: string[] = [latin1];
  const streamRe = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(latin1)) !== null) {
    const start = match.index + match[0].length;
    const end = latin1.indexOf('endstream', start);
    if (end === -1) break;
    const rawSlice = buf.subarray(start, end);
    // Trim trailing newline before endstream
    const trimmed =
      rawSlice.length > 0 && rawSlice[rawSlice.length - 1] === 0x0a
        ? rawSlice.subarray(
            0,
            rawSlice.length > 1 && rawSlice[rawSlice.length - 2] === 0x0d
              ? rawSlice.length - 2
              : rawSlice.length - 1
          )
        : rawSlice;
    try {
      pieces.push(zlib.inflateSync(trimmed).toString('latin1'));
    } catch {
      // Uncompressed stream already included via latin1 dump
    }
  }
  return pieces.join('\n');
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

describe('True destructive redaction (real pdfium.wasm + pdf-lib)', () => {
  it('removes secret text, destroys vector paths inside region, strips all metadata, and keeps safe text', async () => {
    const fixturePath = path.resolve(process.cwd(), 'public/fixtures/fixture-redact.pdf');
    const inputBytes = new Uint8Array(fs.readFileSync(fixturePath));

    // Confirm fixture genuinely starts with secret strings + populated metadata
    const beforeText = extractPageTextWithPdfium(pdfium, inputBytes, 0);
    expect(beforeText).toContain('CONFIDENTIAL-SSN-999-88-7777');
    expect(beforeText).toContain('PROJECT-OMEGA-KEY');

    const beforeDoc = await PDFDocument.load(inputBytes, { updateMetadata: false });
    expect(beforeDoc.getTitle()).toBe('Confidential Audit Memo');
    expect(beforeDoc.getAuthor()).toBe('Jane Doe');
    expect(beforeDoc.catalog.get(PDFName.of('Metadata'))).toBeDefined();

    const targetRect = { x: 60, y: 490, width: 480, height: 120 };
    const report = await applyDestructiveRedactions(pdfium, inputBytes, [
      { pageIndex: 0, rect: targetRect },
    ]);

    expect(report.verified).toBe(true);
    expect(report.metadataStripped).toBe(true);
    expect(report.removedObjectCount).toBeGreaterThanOrEqual(4);
    expect(report.removedTextCharCount).toBeGreaterThan(20);

    // 1. Extracted text (PDFium equivalent of pdftotext) must NOT contain redacted strings
    const afterText = extractPageTextWithPdfium(pdfium, report.bytes, 0);
    expect(afterText).not.toContain('CONFIDENTIAL-SSN-999-88-7777');
    expect(afterText).not.toContain('999-88-7777');
    expect(afterText).not.toContain('PROJECT-OMEGA-KEY');
    expect(afterText).not.toContain('ALPHA-7429-DELTA');

    // Safe text outside the redaction box must survive intact
    expect(afterText).toContain('PUBLIC HEADER');
    expect(afterText).toContain('PUBLIC FOOTER');

    // 2. BOTH raw file bytes AND every inflated FlateDecode stream must contain ZERO secret/metadata bytes
    const fullDecompressed = collectInflatedPdfStreams(report.bytes);
    expect(fullDecompressed).not.toContain('CONFIDENTIAL-SSN-999-88-7777');
    expect(fullDecompressed).not.toContain('999-88-7777');
    expect(fullDecompressed).not.toContain('PROJECT-OMEGA-KEY');
    expect(fullDecompressed).not.toContain('ALPHA-7429-DELTA');
    expect(fullDecompressed).not.toContain('Confidential Audit Memo');
    expect(fullDecompressed).not.toContain('Jane Doe');
    expect(fullDecompressed).not.toContain('secret,ssn,omega');

    // 3. Object audit of redacted region must show ZERO text chars and ONLY our single black cover rect
    const audit = auditRegionWithPdfium(pdfium, report.bytes, 0, targetRect);
    expect(audit.intersectingTextChars).toBe(0);
    expect(audit.intersectingTypes).toEqual([FPDF_PAGEOBJ_PATH]);

    // 4. All metadata fields & XMP catalog stream must be empty/absent
    // Check trailerInfo.Info BEFORE calling getTitle()/etc., because pdf-lib's
    // getInfoDict() lazily registers an empty Info dict when queried.
    const afterDoc = await PDFDocument.load(report.bytes, { updateMetadata: false });
    expect(afterDoc.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
    expect((afterDoc.context.trailerInfo as { Info?: unknown }).Info).toBeUndefined();
    expect(afterDoc.getTitle()).toBeUndefined();
    expect(afterDoc.getAuthor()).toBeUndefined();
    expect(afterDoc.getSubject()).toBeUndefined();
    expect(afterDoc.getKeywords()).toBeUndefined();
    expect(afterDoc.getCreator()).toBeUndefined();
    expect(afterDoc.getProducer()).toBeUndefined();
    expect(afterDoc.getCreationDate()).toBeUndefined();
    expect(afterDoc.getModificationDate()).toBeUndefined();
  });

  it('FAILS LOUDLY with RedactionUnsupportedError on intersecting Form XObjects', async () => {
    const fixturePath = path.resolve(process.cwd(), 'public/fixtures/fixture-form-xobject.pdf');
    const inputBytes = new Uint8Array(fs.readFileSync(fixturePath));

    await expect(
      applyDestructiveRedactions(pdfium, inputBytes, [
        { pageIndex: 0, rect: { x: 60, y: 510, width: 360, height: 100 } },
      ])
    ).rejects.toBeInstanceOf(RedactionUnsupportedError);
  });
});
