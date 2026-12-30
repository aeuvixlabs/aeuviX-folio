import { describe, expect, it } from 'vitest';
import {
  canvasCssToPdfPoint,
  canvasCssToPdfRect,
  pdfPointToCanvasCss,
  pdfRectToCanvasCss,
} from '@/src/coords';
import {
  computeDocumentKey,
  getAnnotationStorageKey,
  loadAnnotations,
  saveAnnotations,
} from './storage';
import type { Annotation } from './types';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe('Annotation localStorage persistence', () => {
  it('saves, reloads, and clears PDF-point annotations cleanly', () => {
    const storage = createMemoryStorage();
    const docKey = 'sha256-testdoc001';
    const sample: Annotation[] = [
      {
        id: 'h-1',
        kind: 'highlight',
        pageIndex: 0,
        color: 'amber',
        rect: { x: 72, y: 640, width: 220, height: 28 },
        note: 'Key clause',
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'n-1',
        kind: 'note',
        pageIndex: 2,
        color: 'sky',
        point: { x: 144.5, y: 500.25 },
        text: 'Verify figure against appendix',
        createdAt: 1001,
        updatedAt: 1002,
      },
    ];

    expect(saveAnnotations(docKey, sample, storage)).toBe(true);
    expect(loadAnnotations(docKey, storage)).toEqual(sample);

    // Clearing removes the key rather than leaving empty JSON clutter
    expect(saveAnnotations(docKey, [], storage)).toBe(true);
    expect(storage.getItem(getAnnotationStorageKey(docKey))).toBeNull();
    expect(loadAnnotations(docKey, storage)).toEqual([]);
  });

  it('ignores corrupted or invalid entries without throwing', () => {
    const storage = createMemoryStorage();
    const docKey = 'corrupt-doc';
    storage.setItem(getAnnotationStorageKey(docKey), '{not valid json');
    expect(loadAnnotations(docKey, storage)).toEqual([]);

    storage.setItem(
      getAnnotationStorageKey(docKey),
      JSON.stringify([
        { id: 'bad', kind: 'highlight', pageIndex: -1, color: 'amber' },
        {
          id: 'good',
          kind: 'note',
          pageIndex: 1,
          color: 'emerald',
          point: { x: 10, y: 20 },
          text: 'Valid',
          createdAt: 1,
          updatedAt: 1,
        },
      ])
    );
    const loaded = loadAnnotations(docKey, storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('good');
  });

  it('isolates document keys by content hash and page count', async () => {
    const a = new TextEncoder().encode('%PDF-1.4 document A').buffer;
    const b = new TextEncoder().encode('%PDF-1.4 document B').buffer;
    const keyA = await computeDocumentKey('same-name.pdf', a, 10);
    const keyB = await computeDocumentKey('same-name.pdf', b, 10);
    const keyA2 = await computeDocumentKey('same-name.pdf', a, 10);
    expect(keyA).toBe(keyA2);
    expect(keyA).not.toBe(keyB);
  });
});

describe('Annotation coordinate-contract invariance across zoom levels', () => {
  const basePage = { pageWidthPt: 612, pageHeightPt: 792, rotation: 0 as const };

  it('keeps highlight boxes anchored to identical PDF points when zooming 1.0 → 1.5 → 2.0', () => {
    const drawnAtZoom1 = { x: 96, y: 144, width: 320, height: 48 };
    const storedPdfRect = canvasCssToPdfRect(drawnAtZoom1, { ...basePage, zoom: 1.0 });

    for (const zoom of [1.0, 1.5, 2.0]) {
      const renderedCss = pdfRectToCanvasCss(storedPdfRect, { ...basePage, zoom });
      const recovered = canvasCssToPdfRect(renderedCss, { ...basePage, zoom });
      expect(recovered.x).toBeCloseTo(storedPdfRect.x, 8);
      expect(recovered.y).toBeCloseTo(storedPdfRect.y, 8);
      expect(recovered.width).toBeCloseTo(storedPdfRect.width, 8);
      expect(recovered.height).toBeCloseTo(storedPdfRect.height, 8);
    }
  });

  it('keeps text note pins anchored to identical PDF points across zoom levels', () => {
    const clickedAtZoom15 = { x: 300, y: 420 };
    const storedPoint = canvasCssToPdfPoint(clickedAtZoom15, { ...basePage, zoom: 1.5 });

    for (const zoom of [1.0, 1.5, 2.0]) {
      const cssPos = pdfPointToCanvasCss(storedPoint, { ...basePage, zoom });
      const roundTrip = canvasCssToPdfPoint(cssPos, { ...basePage, zoom });
      expect(roundTrip.x).toBeCloseTo(storedPoint.x, 8);
      expect(roundTrip.y).toBeCloseTo(storedPoint.y, 8);
    }
  });
});
