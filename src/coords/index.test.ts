import { describe, expect, it } from 'vitest';
import {
  CSS_DPI,
  PDF_DPI,
  PT_TO_CSS_PX_BASE,
  canvasCssToPdfPoint,
  canvasCssToPdfRect,
  canvasPixelToPdfPoint,
  canvasPixelToPdfRect,
  computeFitPageZoom,
  computeFitWidthZoom,
  computePageDimensions,
  computeSafeRenderSize,
  pdfPointToCanvasCss,
  pdfPointToCanvasPixel,
  pdfRectToCanvasCss,
  pdfRectToCanvasPixel,
  type PageRotation,
  type ViewportTransform,
} from './index';

const US_LETTER = { pageWidthPt: 612, pageHeightPt: 792 };
const REQUIRED_ZOOMS = [1.0, 1.5, 2.0];
const SAMPLE_POINTS = [
  { x: 0, y: 0 },
  { x: 612, y: 792 },
  { x: 0, y: 792 },
  { x: 612, y: 0 },
  { x: 72, y: 720 },
  { x: 306, y: 396 },
  { x: 142.375, y: 618.625 },
];

describe('Coord contract constants', () => {
  it('defines exact 72 DPI PDF / 96 DPI CSS ratio', () => {
    expect(PDF_DPI).toBe(72);
    expect(CSS_DPI).toBe(96);
    expect(PT_TO_CSS_PX_BASE).toBeCloseTo(4 / 3, 12);
  });
});

describe('Round-trip transforms at required zoom levels (1.0, 1.5, 2.0)', () => {
  for (const zoom of REQUIRED_ZOOMS) {
    it(`round-trips PDF point ↔ canvas CSS pixels at zoom ${zoom}`, () => {
      const transform: ViewportTransform = { ...US_LETTER, zoom, dpr: 1 };
      for (const pt of SAMPLE_POINTS) {
        const css = pdfPointToCanvasCss(pt, transform);
        const recovered = canvasCssToPdfPoint(css, transform);
        expect(recovered.x).toBeCloseTo(pt.x, 9);
        expect(recovered.y).toBeCloseTo(pt.y, 9);
      }
    });

    it(`round-trips PDF point ↔ backing-store pixels at zoom ${zoom} (DPR 1 and 2)`, () => {
      for (const dpr of [1, 2]) {
        const transform: ViewportTransform = { ...US_LETTER, zoom, dpr };
        for (const pt of SAMPLE_POINTS) {
          const px = pdfPointToCanvasPixel(pt, transform);
          const recovered = canvasPixelToPdfPoint(px, transform);
          expect(recovered.x).toBeCloseTo(pt.x, 9);
          expect(recovered.y).toBeCloseTo(pt.y, 9);
        }
      }
    });

    it(`round-trips PDF rect ↔ canvas CSS & pixel rects at zoom ${zoom}`, () => {
      const transform: ViewportTransform = { ...US_LETTER, zoom, dpr: 2 };
      const rect = { x: 48, y: 380, width: 516, height: 224 };

      const cssRect = pdfRectToCanvasCss(rect, transform);
      const backFromCss = canvasCssToPdfRect(cssRect, transform);
      expect(backFromCss.x).toBeCloseTo(rect.x, 9);
      expect(backFromCss.y).toBeCloseTo(rect.y, 9);
      expect(backFromCss.width).toBeCloseTo(rect.width, 9);
      expect(backFromCss.height).toBeCloseTo(rect.height, 9);

      const pxRect = pdfRectToCanvasPixel(rect, transform);
      const backFromPx = canvasPixelToPdfRect(pxRect, transform);
      expect(backFromPx.x).toBeCloseTo(rect.x, 9);
      expect(backFromPx.y).toBeCloseTo(rect.y, 9);
      expect(backFromPx.width).toBeCloseTo(rect.width, 9);
      expect(backFromPx.height).toBeCloseTo(rect.height, 9);
    });
  }
});

describe('Origin & orientation invariants', () => {
  it('maps bottom-left PDF origin (0, 0) to bottom-left canvas pixel at rotation 0', () => {
    const transform: ViewportTransform = { ...US_LETTER, zoom: 1.0, dpr: 1 };
    const dims = computePageDimensions(transform);
    const bl = pdfPointToCanvasCss({ x: 0, y: 0 }, transform);
    expect(bl.x).toBeCloseTo(0, 9);
    expect(bl.y).toBeCloseTo(dims.cssHeight, 9);

    const tl = pdfPointToCanvasCss({ x: 0, y: US_LETTER.pageHeightPt }, transform);
    expect(tl.x).toBeCloseTo(0, 9);
    expect(tl.y).toBeCloseTo(0, 9);
  });

  it('round-trips points and rects across all rotations (0, 90, 180, 270)', () => {
    const rotations: PageRotation[] = [0, 90, 180, 270];
    for (const rotation of rotations) {
      for (const zoom of REQUIRED_ZOOMS) {
        const transform: ViewportTransform = { ...US_LETTER, zoom, dpr: 1.5, rotation };
        for (const pt of SAMPLE_POINTS) {
          const px = pdfPointToCanvasPixel(pt, transform);
          const back = canvasPixelToPdfPoint(px, transform);
          expect(back.x).toBeCloseTo(pt.x, 8);
          expect(back.y).toBeCloseTo(pt.y, 8);
        }
        const rect = { x: 72, y: 120, width: 200, height: 150 };
        const pxRect = pdfRectToCanvasPixel(rect, transform);
        expect(pxRect.width).toBeGreaterThan(0);
        expect(pxRect.height).toBeGreaterThan(0);
        const backRect = canvasPixelToPdfRect(pxRect, transform);
        expect(backRect.x).toBeCloseTo(rect.x, 8);
        expect(backRect.y).toBeCloseTo(rect.y, 8);
        expect(backRect.width).toBeCloseTo(rect.width, 8);
        expect(backRect.height).toBeCloseTo(rect.height, 8);
      }
    }
  });
});

describe('Dimension helpers', () => {
  it('computes exact US Letter size at 100%, 150%, and 200%', () => {
    expect(computePageDimensions({ ...US_LETTER, zoom: 1.0, dpr: 1 })).toMatchObject({
      cssWidth: 816,
      cssHeight: 1056,
      pixelWidth: 816,
      pixelHeight: 1056,
    });
    expect(computePageDimensions({ ...US_LETTER, zoom: 1.5, dpr: 1 })).toMatchObject({
      cssWidth: 1224,
      cssHeight: 1584,
      pixelWidth: 1224,
      pixelHeight: 1584,
    });
    expect(computePageDimensions({ ...US_LETTER, zoom: 2.0, dpr: 2 })).toMatchObject({
      cssWidth: 1632,
      cssHeight: 2112,
      pixelWidth: 3264,
      pixelHeight: 4224,
    });
  });

  it('caps oversized backing stores while preserving CSS dimensions', () => {
    const safe = computeSafeRenderSize({ widthPt: 612, heightPt: 792 }, 4.0, 2, 4096);
    expect(Math.max(safe.width, safe.height)).toBeLessThanOrEqual(4096);
    expect(safe.cssWidth).toBeCloseTo(612 * 4 * PT_TO_CSS_PX_BASE, 6);
  });

  it('computes fit-width and fit-page zoom multipliers', () => {
    const fitW = computeFitWidthZoom({ widthPt: 612, heightPt: 792 }, 864, 48);
    expect(fitW).toBeCloseTo(1.0, 6);

    const fitP = computeFitPageZoom({ widthPt: 612, heightPt: 792 }, 1200, 1104, 48);
    expect(fitP).toBeCloseTo(1.0, 6);
  });
});
