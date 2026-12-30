/**
 * Byte-bounded LRU cache for rendered PDF ImageBitmaps.
 * Ensures large 200-page PDFs stay well inside browser GPU/RAM budgets
 * by calling bitmap.close() immediately on eviction.
 */
export class BitmapLruCache {
  private map = new Map<string, { bitmap: ImageBitmap; bytes: number }>();
  private totalBytes = 0;
  private maxBytes: number;

  constructor(maxBytes: number) {
    this.maxBytes = maxBytes;
  }

  get(key: string): ImageBitmap | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.bitmap;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  set(key: string, bitmap: ImageBitmap): void {
    const bytes = bitmap.width * bitmap.height * 4;
    if (this.map.has(key)) {
      const prev = this.map.get(key)!;
      this.totalBytes -= prev.bytes;
      if (prev.bitmap !== bitmap) {
        prev.bitmap.close();
      }
      this.map.delete(key);
    }

    this.map.set(key, { bitmap, bytes });
    this.totalBytes += bytes;
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    while (this.totalBytes > this.maxBytes && this.map.size > 1) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const entry = this.map.get(oldestKey);
      if (entry) {
        this.totalBytes -= entry.bytes;
        entry.bitmap.close();
      }
      this.map.delete(oldestKey);
    }
  }

  clear(): void {
    for (const entry of this.map.values()) {
      entry.bitmap.close();
    }
    this.map.clear();
    this.totalBytes = 0;
  }

  get size(): number {
    return this.map.size;
  }

  get byteUsage(): number {
    return this.totalBytes;
  }
}

export function makePageCacheKey(
  docId: number,
  pageIndex: number,
  width: number,
  height: number,
  kind: 'page' | 'thumb',
  rotation = 0
): string {
  return `${docId}:${kind}:${pageIndex}:${width}x${height}:r${rotation}`;
}
