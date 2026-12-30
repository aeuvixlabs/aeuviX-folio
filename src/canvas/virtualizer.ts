import { computePageDimensions } from '@/src/coords';
import type { PdfPageMeta } from '@/src/pdf/types';

export interface PageLayoutSlot {
  index: number;
  /** Top offset from start of scroll content in CSS pixels. */
  top: number;
  /** Bottom offset from start of scroll content in CSS pixels. */
  bottom: number;
  /** Display width in CSS pixels. */
  cssWidth: number;
  /** Display height in CSS pixels. */
  cssHeight: number;
}

export interface DocumentLayout {
  slots: PageLayoutSlot[];
  totalHeight: number;
  maxWidth: number;
}

export interface VisibleRange {
  /** First page index strictly intersecting the viewport. */
  firstVisible: number;
  /** Last page index strictly intersecting the viewport. */
  lastVisible: number;
  /** First page index to render (firstVisible - buffer). */
  renderStart: number;
  /** Last page index to render (lastVisible + buffer). */
  renderEnd: number;
  /** Page index closest to the vertical center/top focus of the viewport. */
  activePageIndex: number;
}

export const PAGE_GAP_PX = 20;
export const VIEWPORT_PADDING_TOP_PX = 28;
export const VIEWPORT_PADDING_BOTTOM_PX = 40;

/**
 * Computes stacked vertical page layout positions in CSS pixels using the coord contract.
 */
export function computeDocumentLayout(
  pages: readonly PdfPageMeta[],
  zoom: number,
  gapPx = PAGE_GAP_PX,
  paddingTopPx = VIEWPORT_PADDING_TOP_PX,
  paddingBottomPx = VIEWPORT_PADDING_BOTTOM_PX
): DocumentLayout {
  const slots: PageLayoutSlot[] = new Array(pages.length);
  let y = paddingTopPx;
  let maxWidth = 0;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const dims = computePageDimensions({
      zoom,
      dpr: 1,
      pageWidthPt: page.widthPt,
      pageHeightPt: page.heightPt,
      rotation: page.rotation,
    });
    const top = y;
    const bottom = y + dims.cssHeight;
    slots[i] = {
      index: i,
      top,
      bottom,
      cssWidth: dims.cssWidth,
      cssHeight: dims.cssHeight,
    };
    if (dims.cssWidth > maxWidth) maxWidth = dims.cssWidth;
    y = bottom + gapPx;
  }

  const totalHeight = pages.length === 0 ? 0 : y - gapPx + paddingBottomPx;
  return { slots, totalHeight, maxWidth };
}

/**
 * Binary-searches the first slot whose bottom exceeds `targetY`.
 */
function findFirstSlotEndingAfter(slots: readonly PageLayoutSlot[], targetY: number): number {
  let lo = 0;
  let hi = slots.length - 1;
  let result = slots.length;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (slots[mid].bottom > targetY) {
      result = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return result;
}

/**
 * Computes visible pages plus exactly `bufferPages` (default: 1) above and below.
 * Complexity: O(log N + visibleCount), ideal for 60fps scrolling on 200+ page documents.
 */
export function computeVisibleRange(
  layout: DocumentLayout,
  scrollTop: number,
  viewportHeight: number,
  bufferPages = 1
): VisibleRange {
  const count = layout.slots.length;
  if (count === 0) {
    return {
      firstVisible: 0,
      lastVisible: 0,
      renderStart: 0,
      renderEnd: -1,
      activePageIndex: 0,
    };
  }

  const viewTop = Math.max(0, scrollTop);
  const viewBottom = viewTop + Math.max(1, viewportHeight);

  const firstCandidate = findFirstSlotEndingAfter(layout.slots, viewTop);
  const firstVisible = Math.min(count - 1, Math.max(0, firstCandidate));

  let lastVisible = firstVisible;
  for (let i = firstVisible; i < count; i++) {
    if (layout.slots[i].top < viewBottom) {
      lastVisible = i;
    } else {
      break;
    }
  }

  const renderStart = Math.max(0, firstVisible - bufferPages);
  const renderEnd = Math.min(count - 1, lastVisible + bufferPages);

  // Pick the page intersecting the upper-third focal line (feels natural when scrolling)
  const focalY = viewTop + Math.min(viewportHeight * 0.35, 280);
  let activePageIndex = firstVisible;
  let bestOverlap = -1;
  for (let i = firstVisible; i <= lastVisible; i++) {
    const slot = layout.slots[i];
    if (slot.top <= focalY && slot.bottom >= focalY) {
      activePageIndex = i;
      bestOverlap = Infinity;
      break;
    }
    const overlap = Math.min(slot.bottom, viewBottom) - Math.max(slot.top, viewTop);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      activePageIndex = i;
    }
  }

  return {
    firstVisible,
    lastVisible,
    renderStart,
    renderEnd,
    activePageIndex,
  };
}
