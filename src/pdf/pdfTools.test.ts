import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { mergePdfDocuments, parsePageRanges, splitPdfByIndices } from './pdfTools';

describe('PDF merge and split utilities (pdf-lib)', () => {
  it('parses valid 1-based page ranges cleanly and rejects out-of-bounds specs', () => {
    expect(parsePageRanges('1-3, 5', 10)).toEqual([0, 1, 2, 4]);
    expect(parsePageRanges('4-2, 2', 5)).toEqual([1, 2, 3]);
    expect(() => parsePageRanges('', 5)).toThrow();
    expect(() => parsePageRanges('0', 5)).toThrow();
    expect(() => parsePageRanges('6', 5)).toThrow();
    expect(() => parsePageRanges('abc', 5)).toThrow();
  });

  it('merges two fixtures and splits back an exact subset of pages', async () => {
    const f1 = new Uint8Array(
      fs.readFileSync(path.resolve(process.cwd(), 'public/fixtures/fixture-redact.pdf'))
    );
    const f2 = new Uint8Array(
      fs.readFileSync(path.resolve(process.cwd(), 'public/fixtures/fixture-scanned.pdf'))
    );

    const merged = await mergePdfDocuments([
      { name: 'a.pdf', bytes: f1 },
      { name: 'b.pdf', bytes: f2 },
    ]);
    expect(merged.pageCount).toBe(3);

    const reloadedMerged = await PDFDocument.load(merged.bytes, { updateMetadata: false });
    expect(reloadedMerged.getPageCount()).toBe(3);

    const splitBytes = await splitPdfByIndices(merged.bytes, [0, 2]);
    const reloadedSplit = await PDFDocument.load(splitBytes, { updateMetadata: false });
    expect(reloadedSplit.getPageCount()).toBe(2);
  });
});
