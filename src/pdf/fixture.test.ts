import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeDocumentLayout, computeVisibleRange } from '@/src/canvas/virtualizer';
import type { PdfPageMeta } from './types';

const TEN_MB = 10 * 1024 * 1024;
const FIXTURES_DIR = path.resolve(process.cwd(), 'public/fixtures');

function readPdfPageCount(filePath: string): number {
  const content = fs.readFileSync(filePath, 'latin1');
  expect(content.startsWith('%PDF-')).toBe(true);
  expect(content.includes('%%EOF')).toBe(true);
  const match = content.match(/\/Type\s*\/Pages\s*\/Count\s+(\d+)/);
  if (!match) {
    throw new Error(`Could not find /Pages /Count in ${filePath}`);
  }
  return Number.parseInt(match[1], 10);
}

function makeMockPages(count: number): PdfPageMeta[] {
  return Array.from({ length: count }, (_, index) => ({
    index,
    widthPt: 612,
    heightPt: 792,
    rotation: 0,
  }));
}

describe('Bundled PDF fixtures (< 10 MB constraint)', () => {
  it('includes a valid 100-page PDF fixture under 10 MB', () => {
    const filePath = path.join(FIXTURES_DIR, 'fixture-100p.pdf');
    expect(fs.existsSync(filePath)).toBe(true);
    const stat = fs.statSync(filePath);
    expect(stat.size).toBeGreaterThan(1024);
    expect(stat.size).toBeLessThan(TEN_MB);
    expect(readPdfPageCount(filePath)).toBe(100);
  });

  it('includes a valid 200-page PDF fixture under 10 MB', () => {
    const filePath = path.join(FIXTURES_DIR, 'fixture-200p.pdf');
    expect(fs.existsSync(filePath)).toBe(true);
    const stat = fs.statSync(filePath);
    expect(stat.size).toBeGreaterThan(1024);
    expect(stat.size).toBeLessThan(TEN_MB);
    expect(readPdfPageCount(filePath)).toBe(200);
  });
});

describe('200-page viewport virtualization (visible + 1 buffer above/below)', () => {
  const pages200 = makeMockPages(200);

  it('renders only visible pages + 1 buffer page above and below at top, middle, and bottom', () => {
    const layout = computeDocumentLayout(pages200, 1.0);
    expect(layout.slots).toHaveLength(200);

    // At top: viewport shows page 0 (height 1056px inside 900px viewport)
    const atTop = computeVisibleRange(layout, 0, 900, 1);
    expect(atTop.firstVisible).toBe(0);
    expect(atTop.lastVisible).toBe(0);
    expect(atTop.renderStart).toBe(0);
    expect(atTop.renderEnd).toBe(1);

    // In middle (page 100)
    const midSlot = layout.slots[100];
    const atMid = computeVisibleRange(layout, midSlot.top, 900, 1);
    expect(atMid.firstVisible).toBe(100);
    expect(atMid.renderStart).toBe(99);
    expect(atMid.renderEnd).toBe(atMid.lastVisible + 1);
    expect(atMid.renderEnd - atMid.renderStart + 1).toBeLessThanOrEqual(4);

    // At bottom (page 199)
    const bottomScroll = layout.totalHeight - 900;
    const atBottom = computeVisibleRange(layout, bottomScroll, 900, 1);
    expect(atBottom.lastVisible).toBe(199);
    expect(atBottom.renderEnd).toBe(199);
    expect(atBottom.renderStart).toBe(atBottom.firstVisible - 1);
  });

  it('computes 200-page visible range quickly enough for 60fps scrolling (< 1 ms per frame)', () => {
    const layout = computeDocumentLayout(pages200, 1.5);
    const start = performance.now();
    const steps = 1000;
    for (let i = 0; i < steps; i++) {
      const scrollTop = (i / steps) * (layout.totalHeight - 900);
      computeVisibleRange(layout, scrollTop, 900, 1);
    }
    const avgMs = (performance.now() - start) / steps;
    expect(avgMs).toBeLessThan(0.5);
  });
});
