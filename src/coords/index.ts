/**
 * Coordinate Contract — Single Source of Truth
 *
 * Every transform between:
 *   - PDF User Space: 72 DPI, origin at bottom-left, +X right, +Y up
 *   - Canvas CSS Space: 96 DPI base × zoom, origin at top-left, +X right, +Y down
 *   - Canvas Backing-Store Pixel Space: Canvas CSS Space × devicePixelRatio
 *
 * Do NOT write inline DPI/zoom/Y-flip math anywhere else in the application.
 * Always import helpers from `@/src/coords`.
 */

/** Standard PDF point density (points per inch). */
export const PDF_DPI = 72;

/** Standard CSS reference pixel density (pixels per inch). */
export const CSS_DPI = 96;

/** Scale factor mapping 1 PDF point to CSS pixels at zoom = 1.0 (96 / 72 = 1.3333...). */
export const PT_TO_CSS_PX_BASE = CSS_DPI / PDF_DPI;

export type PageRotation = 0 | 90 | 180 | 270;

export interface PdfPoint {
  x: number;
  y: number;
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageSizePt {
  /** Unrotated page width in PDF points (72 DPI). */
  widthPt: number;
  /** Unrotated page height in PDF points (72 DPI). */
  heightPt: number;
  /** Intrinsic page rotation in clockwise degrees (0, 90, 180, 270). */
  rotation?: PageRotation;
}

export interface ViewportTransform {
  /** Logical zoom multiplier (e.g., 1.0 = 100%, 1.5 = 150%, 2.0 = 200%). */
  zoom: number;
  /** Display device pixel ratio (1 for standard, 2 for Retina/HiDPI). Defaults to 1. */
  dpr?: number;
  /** Unrotated PDF page width in points (72 DPI). */
  pageWidthPt: number;
  /** Unrotated PDF page height in points (72 DPI). */
  pageHeightPt: number;
  /** Clockwise page rotation degrees. Defaults to 0. */
  rotation?: PageRotation;
}

export interface RenderedPageDimensions {
  /** CSS display width in logical pixels. */
  cssWidth: number;
  /** CSS display height in logical pixels. */
  cssHeight: number;
  /** Backing-store raster width in physical pixels (integer >= 1). */
  pixelWidth: number;
  /** Backing-store raster height in physical pixels (integer >= 1). */
  pixelHeight: number;
  /** Effective pixels per PDF point in CSS space (zoom × 96/72). */
  cssScale: number;
  /** Effective pixels per PDF point in backing-store pixel space (zoom × dpr × 96/72). */
  pixelScale: number;
  /** Active display rotation in clockwise degrees. */
  rotation: PageRotation;
}

function normalizeRotation(rotation?: number): PageRotation {
  const mod = ((rotation ?? 0) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

/**
 * Returns effective display page width & height in PDF points after applying rotation.
 */
export function getDisplayPageSizePt(size: PageSizePt): { widthPt: number; heightPt: number; rotation: PageRotation } {
  const rotation = normalizeRotation(size.rotation);
  if (rotation === 90 || rotation === 270) {
    return { widthPt: size.heightPt, heightPt: size.widthPt, rotation };
  }
  return { widthPt: size.widthPt, heightPt: size.heightPt, rotation };
}

/**
 * Computes CSS pixels per PDF point for a given zoom factor.
 */
export function getCssScale(zoom: number): number {
  return zoom * PT_TO_CSS_PX_BASE;
}

/**
 * Computes physical backing-store pixels per PDF point for a given zoom and DPR.
 */
export function getPixelScale(zoom: number, dpr = 1): number {
  return zoom * dpr * PT_TO_CSS_PX_BASE;
}

/**
 * Computes exact CSS and backing-store canvas dimensions for a PDF page.
 */
export function computePageDimensions(transform: ViewportTransform): RenderedPageDimensions {
  const dpr = transform.dpr ?? 1;
  const display = getDisplayPageSizePt({
    widthPt: transform.pageWidthPt,
    heightPt: transform.pageHeightPt,
    rotation: transform.rotation,
  });

  const cssScale = getCssScale(transform.zoom);
  const pixelScale = getPixelScale(transform.zoom, dpr);
  const cssWidth = display.widthPt * cssScale;
  const cssHeight = display.heightPt * cssScale;

  return {
    cssWidth,
    cssHeight,
    pixelWidth: Math.max(1, Math.round(display.widthPt * pixelScale)),
    pixelHeight: Math.max(1, Math.round(display.heightPt * pixelScale)),
    cssScale,
    pixelScale,
    rotation: display.rotation,
  };
}

/**
 * Transforms a point from unrotated PDF user space (72 DPI, bottom-left origin)
 * to canvas CSS pixel space (top-left origin).
 */
export function pdfPointToCanvasCss(pt: PdfPoint, transform: ViewportTransform): CanvasPoint {
  const cssScale = getCssScale(transform.zoom);
  const rotation = normalizeRotation(transform.rotation);
  const w = transform.pageWidthPt;
  const h = transform.pageHeightPt;

  let dx: number;
  let dy: number;

  switch (rotation) {
    case 90:
      dx = pt.y;
      dy = pt.x;
      break;
    case 180:
      dx = w - pt.x;
      dy = pt.y;
      break;
    case 270:
      dx = h - pt.y;
      dy = w - pt.x;
      break;
    case 0:
    default:
      dx = pt.x;
      dy = h - pt.y;
      break;
  }

  return {
    x: dx * cssScale,
    y: dy * cssScale,
  };
}

/**
 * Transforms a point from canvas CSS pixel space (top-left origin)
 * to unrotated PDF user space (72 DPI, bottom-left origin).
 */
export function canvasCssToPdfPoint(px: CanvasPoint, transform: ViewportTransform): PdfPoint {
  const cssScale = getCssScale(transform.zoom);
  const rotation = normalizeRotation(transform.rotation);
  const w = transform.pageWidthPt;
  const h = transform.pageHeightPt;

  const dx = px.x / cssScale;
  const dy = px.y / cssScale;

  switch (rotation) {
    case 90:
      return { x: dy, y: dx };
    case 180:
      return { x: w - dx, y: dy };
    case 270:
      return { x: w - dy, y: h - dx };
    case 0:
    default:
      return { x: dx, y: h - dy };
  }
}

/**
 * Transforms a point from unrotated PDF user space (72 DPI, bottom-left origin)
 * to backing-store canvas pixel space (top-left origin × DPR).
 */
export function pdfPointToCanvasPixel(pt: PdfPoint, transform: ViewportTransform): CanvasPoint {
  const dpr = transform.dpr ?? 1;
  const cssPt = pdfPointToCanvasCss(pt, transform);
  return {
    x: cssPt.x * dpr,
    y: cssPt.y * dpr,
  };
}

/**
 * Transforms a point from backing-store canvas pixel space (top-left origin × DPR)
 * to unrotated PDF user space (72 DPI, bottom-left origin).
 */
export function canvasPixelToPdfPoint(px: CanvasPoint, transform: ViewportTransform): PdfPoint {
  const dpr = transform.dpr ?? 1;
  return canvasCssToPdfPoint({ x: px.x / dpr, y: px.y / dpr }, transform);
}

/**
 * Transforms a rectangle from unrotated PDF user space (bottom-left x, y, positive width/height)
 * to canvas CSS pixel space (top-left x, y, positive width/height).
 */
export function pdfRectToCanvasCss(rect: PdfRect, transform: ViewportTransform): CanvasRect {
  const c1 = pdfPointToCanvasCss({ x: rect.x, y: rect.y }, transform);
  const c2 = pdfPointToCanvasCss({ x: rect.x + rect.width, y: rect.y + rect.height }, transform);

  const minX = Math.min(c1.x, c2.x);
  const maxX = Math.max(c1.x, c2.x);
  const minY = Math.min(c1.y, c2.y);
  const maxY = Math.max(c1.y, c2.y);

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Transforms a rectangle from canvas CSS pixel space (top-left x, y, positive width/height)
 * to unrotated PDF user space (bottom-left x, y, positive width/height).
 */
export function canvasCssToPdfRect(rect: CanvasRect, transform: ViewportTransform): PdfRect {
  const p1 = canvasCssToPdfPoint({ x: rect.x, y: rect.y }, transform);
  const p2 = canvasCssToPdfPoint({ x: rect.x + rect.width, y: rect.y + rect.height }, transform);

  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Transforms a rectangle from PDF user space to backing-store canvas pixels (× DPR).
 */
export function pdfRectToCanvasPixel(rect: PdfRect, transform: ViewportTransform): CanvasRect {
  const dpr = transform.dpr ?? 1;
  const css = pdfRectToCanvasCss(rect, transform);
  return {
    x: css.x * dpr,
    y: css.y * dpr,
    width: css.width * dpr,
    height: css.height * dpr,
  };
}

/**
 * Transforms a rectangle from backing-store canvas pixels (× DPR) to PDF user space.
 */
export function canvasPixelToPdfRect(rect: CanvasRect, transform: ViewportTransform): PdfRect {
  const dpr = transform.dpr ?? 1;
  return canvasCssToPdfRect(
    {
      x: rect.x / dpr,
      y: rect.y / dpr,
      width: rect.width / dpr,
      height: rect.height / dpr,
    },
    transform
  );
}

/**
 * Computes the zoom factor required to fit a page's width inside a container width (CSS px).
 */
export function computeFitWidthZoom(
  page: PageSizePt,
  containerWidthPx: number,
  horizontalPaddingPx = 48
): number {
  const display = getDisplayPageSizePt(page);
  const available = Math.max(120, containerWidthPx - horizontalPaddingPx);
  return clampZoom(available / (display.widthPt * PT_TO_CSS_PX_BASE));
}

/**
 * Computes the zoom factor required to fit an entire page inside a container (CSS px).
 */
export function computeFitPageZoom(
  page: PageSizePt,
  containerWidthPx: number,
  containerHeightPx: number,
  paddingPx = 48
): number {
  const display = getDisplayPageSizePt(page);
  const availW = Math.max(120, containerWidthPx - paddingPx);
  const availH = Math.max(120, containerHeightPx - paddingPx);
  const zW = availW / (display.widthPt * PT_TO_CSS_PX_BASE);
  const zH = availH / (display.heightPt * PT_TO_CSS_PX_BASE);
  return clampZoom(Math.min(zW, zH));
}

/**
 * Computes the zoom multiplier needed so a thumbnail fits within the target bounding width.
 */
export function computeThumbnailZoom(page: PageSizePt, targetCssWidth: number): number {
  const display = getDisplayPageSizePt(page);
  return targetCssWidth / (display.widthPt * PT_TO_CSS_PX_BASE);
}

/**
 * Clamps zoom to supported viewer range (25% .. 400%).
 */
export function clampZoom(zoom: number): number {
  return Math.min(4.0, Math.max(0.25, zoom));
}

/**
 * Returns the clamped canvas DPR so very large zooms stay safely within browser canvas limits.
 */
export function clampRenderDpr(dpr: number): number {
  return Math.min(2, Math.max(1, dpr));
}

/**
 * Computes safe bitmap dimensions capped to avoid exceeding browser canvas backing-store limits.
 */
export function computeSafeRenderSize(
  page: PageSizePt,
  zoom: number,
  dpr: number,
  maxCanvasSide = 4096
): { width: number; height: number; cssWidth: number; cssHeight: number; effectiveDpr: number } {
  const safeDpr = clampRenderDpr(dpr);
  const dims = computePageDimensions({
    zoom,
    dpr: safeDpr,
    pageWidthPt: page.widthPt,
    pageHeightPt: page.heightPt,
    rotation: page.rotation,
  });

  const largestSide = Math.max(dims.pixelWidth, dims.pixelHeight);
  if (largestSide <= maxCanvasSide) {
    return {
      width: dims.pixelWidth,
      height: dims.pixelHeight,
      cssWidth: dims.cssWidth,
      cssHeight: dims.cssHeight,
      effectiveDpr: safeDpr,
    };
  }

  const downscale = maxCanvasSide / largestSide;
  return {
    width: Math.max(1, Math.round(dims.pixelWidth * downscale)),
    height: Math.max(1, Math.round(dims.pixelHeight * downscale)),
    cssWidth: dims.cssWidth,
    cssHeight: dims.cssHeight,
    effectiveDpr: safeDpr * downscale,
  };
}

/**
 * Builds a ViewportTransform describing a raster bitmap (e.g., an OCR input image)
 * whose top-left pixel space spans [0..imageWidth] × [0..imageHeight] across the
 * displayed (rotated) PDF page. Use with `canvasPixelToPdfRect` / `canvasPixelToPdfPoint`
 * so OCR word bboxes map cleanly back into unrotated 72 DPI PDF user space.
 */
export function createBitmapViewportTransform(
  page: PageSizePt,
  imageWidth: number,
  imageHeight: number
): ViewportTransform {
  const display = getDisplayPageSizePt(page);
  const safeWidth = Math.max(1, imageWidth);
  const safeHeight = Math.max(1, imageHeight);
  // Fit zoom so horizontal pixel density matches bitmap width exactly
  const scaleX = safeWidth / Math.max(1e-6, display.widthPt);
  const scaleY = safeHeight / Math.max(1e-6, display.heightPt);
  const avgScale = (scaleX + scaleY) / 2;
  return {
    zoom: avgScale / PT_TO_CSS_PX_BASE,
    dpr: 1,
    pageWidthPt: page.widthPt,
    pageHeightPt: page.heightPt,
    rotation: display.rotation,
  };
}

