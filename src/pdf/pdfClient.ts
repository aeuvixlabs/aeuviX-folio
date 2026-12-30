import type { PageRotation } from '@/src/coords';
import type { RedactionReport, RedactionTarget } from '@/src/pdf/redactionEngine';
import type { WorkerRequest, WorkerResponse } from '@/src/workers/protocol';
import type { PdfDocumentMeta, RenderPriority } from './types';

export interface RenderRequestOptions {
  pageIndex: number;
  width: number;
  height: number;
  rotation?: PageRotation;
  priority: RenderPriority;
  cacheKey: string;
}

export interface RenderedPageResult {
  pageIndex: number;
  width: number;
  height: number;
  cacheKey: string;
  bitmap: ImageBitmap;
}

export class RenderCancelledError extends Error {
  constructor() {
    super('Render cancelled');
    this.name = 'RenderCancelledError';
  }
}

interface PendingEntry {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Main-thread client managing a single dedicated PDFium Web Worker.
 * Guarantees zero backend calls and clean cancellation when scrolling fast.
 */
export class PdfWorkerClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingEntry>();
  private disposed = false;

  constructor() {
    this.worker = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      this.handleMessage(event.data);
    };
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'PDF worker crashed unexpectedly.');
      for (const entry of this.pending.values()) {
        entry.reject(error);
      }
      this.pending.clear();
    };
  }

  private handleMessage(msg: WorkerResponse): void {
    if (msg.type === 'cancelled') {
      const entry = this.pending.get(msg.targetId);
      if (entry) {
        this.pending.delete(msg.targetId);
        entry.reject(new RenderCancelledError());
      }
      return;
    }

    const entry = this.pending.get(msg.id);
    if (!entry) {
      if (msg.type === 'rendered' || msg.type === 'snapshot') {
        msg.bitmap.close();
      }
      return;
    }

    this.pending.delete(msg.id);
    if (msg.type === 'error') {
      const err = new Error(msg.message);
      if (msg.errorName) err.name = msg.errorName;
      entry.reject(err);
      return;
    }
    entry.resolve(msg);
  }

  private send<T extends WorkerResponse>(request: WorkerRequest, transfer: Transferable[] = []): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error('PDF worker client has been disposed.'));
    }
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request.id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.worker.postMessage(request, transfer);
    });
  }

  async loadDocument(fileName: string, buffer: ArrayBuffer): Promise<PdfDocumentMeta> {
    const id = this.nextId++;
    const response = await this.send<Extract<WorkerResponse, { type: 'loaded' }>>(
      { id, type: 'load', fileName, buffer },
      [buffer]
    );
    return response.meta;
  }

  async applyRedactions(buffer: ArrayBuffer, targets: RedactionTarget[]): Promise<RedactionReport> {
    const id = this.nextId++;
    const response = await this.send<Extract<WorkerResponse, { type: 'redacted' }>>(
      { id, type: 'redact', buffer, targets },
      [buffer]
    );
    return {
      bytes: new Uint8Array(response.buffer),
      redactionCount: response.redactionCount,
      removedObjectCount: response.removedObjectCount,
      removedTextCharCount: response.removedTextCharCount,
      metadataStripped: response.metadataStripped,
      verified: response.verified,
    };
  }

  async searchText(query: string): Promise<import('@/src/pdf/searchEngine').TextSearchMatch[]> {
    const id = this.nextId++;
    const response = await this.send<Extract<WorkerResponse, { type: 'searchResults' }>>({
      id,
      type: 'search',
      query,
    });
    return response.matches;
  }

  async extractPageText(pageIndex: number): Promise<string> {
    const id = this.nextId++;
    const response = await this.send<Extract<WorkerResponse, { type: 'extractedText' }>>({
      id,
      type: 'extractText',
      pageIndex,
    });
    return response.text;
  }

  async renderPageSnapshot(
    pageIndex: number,
    width: number,
    height: number,
    rotation: PageRotation = 0
  ): Promise<ImageBitmap> {
    const id = this.nextId++;
    const response = await this.send<Extract<WorkerResponse, { type: 'snapshot' }>>({
      id,
      type: 'renderSnapshot',
      pageIndex,
      width,
      height,
      rotation,
    });
    return response.bitmap;
  }

  renderPage(options: RenderRequestOptions): {
    promise: Promise<RenderedPageResult>;
    cancel: () => void;
  } {
    const id = this.nextId++;
    const promise = this.send<Extract<WorkerResponse, { type: 'rendered' }>>({
      id,
      type: 'render',
      pageIndex: options.pageIndex,
      width: options.width,
      height: options.height,
      rotation: options.rotation ?? 0,
      priority: options.priority,
      cacheKey: options.cacheKey,
    }).then((res) => ({
      pageIndex: res.pageIndex,
      width: res.width,
      height: res.height,
      cacheKey: res.cacheKey,
      bitmap: res.bitmap,
    }));

    const cancel = () => {
      if (this.disposed || !this.pending.has(id)) return;
      const cancelId = this.nextId++;
      this.worker.postMessage({ id: cancelId, type: 'cancel', targetId: id } satisfies WorkerRequest);
    };

    return { promise, cancel };
  }

  async closeDocument(): Promise<void> {
    if (this.disposed) return;
    const id = this.nextId++;
    await this.send<Extract<WorkerResponse, { type: 'closed' }>>({ id, type: 'close' });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.pending.values()) {
      entry.reject(new RenderCancelledError());
    }
    this.pending.clear();
    this.worker.terminate();
  }
}
