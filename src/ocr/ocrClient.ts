import { createWorker, OEM, type LoggerMessage, type Worker as TesseractWorker } from 'tesseract.js';
import {
  DEFAULT_LANG_BASE_URL,
  OcrCancelledError,
  OcrLanguageMissingError,
  type OcrPageResult,
  type OcrProgressEvent,
  type OcrWord,
} from './types';

export interface OcrRunOptions {
  language?: string;
  /** Base URL serving `<lang>.traineddata.gz` files (defaults to self-hosted `/tessdata`). */
  langBaseUrl?: string;
  onProgress?: (event: OcrProgressEvent) => void;
}

/**
 * Checks whether a self-hosted language pack exists before launching Tesseract
 * so missing packs fail loudly with clear offline setup instructions instead of
 * hanging inside the worker.
 */
async function assertSelfHostedLanguageAvailable(lang: string, langBaseUrl: string): Promise<void> {
  const normalizedBase = langBaseUrl.replace(/\/$/, '');
  const codes = lang
    .split('+')
    .map((c) => c.trim())
    .filter(Boolean);

  for (const code of codes) {
    const url = `${normalizedBase}/${code}.traineddata.gz`;
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) {
        throw new OcrLanguageMissingError(code, normalizedBase);
      }
    } catch (err) {
      if (err instanceof OcrLanguageMissingError) throw err;
      throw new OcrLanguageMissingError(code, normalizedBase);
    }
  }
}

/**
 * Manages a dedicated offline Tesseract.js Web Worker.
 * All worker code, WASM core, and language packs are loaded strictly from same-origin
 * paths (`/tesseract/*` and `/tessdata/*`) — zero external CDN requests.
 */
export class OfflineOcrClient {
  private worker: TesseractWorker | null = null;
  private activeLanguage: string | null = null;
  private activeLangBaseUrl: string | null = null;
  private cancelled = false;
  private progressHandler: ((event: OcrProgressEvent) => void) | null = null;
  private currentPageIndex = 0;
  private currentPageCount = 1;

  private mapLoggerStatus(msg: LoggerMessage): void {
    if (!this.progressHandler || this.cancelled) return;
    const raw = msg.status ?? '';
    let status: OcrProgressEvent['status'] = 'initializing';
    if (raw.includes('loading tesseract') || raw.includes('loading language')) {
      status = 'loading';
    } else if (raw.includes('recognizing')) {
      status = 'recognizing';
    }
    this.progressHandler({
      status,
      progress: Math.max(0, Math.min(1, msg.progress ?? 0)),
      pageIndex: this.currentPageIndex,
      pageCount: this.currentPageCount,
      message: raw
        ? `${raw.charAt(0).toUpperCase()}${raw.slice(1)}`
        : 'Processing page…',
    });
  }

  private async ensureWorker(language: string, langBaseUrl: string): Promise<TesseractWorker> {
    const normalizedBase = langBaseUrl.replace(/\/$/, '');
    if (
      this.worker &&
      this.activeLanguage === language &&
      this.activeLangBaseUrl === normalizedBase
    ) {
      return this.worker;
    }

    await this.dispose();
    await assertSelfHostedLanguageAvailable(language, normalizedBase);
    if (this.cancelled) {
      throw new OcrCancelledError();
    }

    const worker = await createWorker(language, OEM.LSTM_ONLY, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract/tesseract-core-lstm.wasm.js',
      langPath: normalizedBase,
      gzip: true,
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: (msg) => this.mapLoggerStatus(msg),
    });

    if (this.cancelled) {
      await worker.terminate();
      throw new OcrCancelledError();
    }

    this.worker = worker;
    this.activeLanguage = language;
    this.activeLangBaseUrl = normalizedBase;
    return worker;
  }

  /**
   * Recognizes text and per-word bounding boxes on a rasterized page image.
   * Supports immediate cancellation via `cancel()`.
   */
  async recognizePage(
    image: Blob | HTMLCanvasElement | OffscreenCanvas,
    meta: { pageIndex: number; pageCount: number; width: number; height: number },
    options: OcrRunOptions = {}
  ): Promise<OcrPageResult> {
    const language = options.language ?? 'eng';
    const langBaseUrl = options.langBaseUrl ?? DEFAULT_LANG_BASE_URL;
    this.cancelled = false;
    this.progressHandler = options.onProgress ?? null;
    this.currentPageIndex = meta.pageIndex;
    this.currentPageCount = meta.pageCount;

    this.progressHandler?.({
      status: 'loading',
      progress: 0.05,
      pageIndex: meta.pageIndex,
      pageCount: meta.pageCount,
      message: `Loading offline OCR engine (${language})…`,
    });

    const worker = await this.ensureWorker(language, langBaseUrl);
    if (this.cancelled) {
      throw new OcrCancelledError();
    }

    this.progressHandler?.({
      status: 'recognizing',
      progress: 0.1,
      pageIndex: meta.pageIndex,
      pageCount: meta.pageCount,
      message: `Recognizing page ${meta.pageIndex + 1} of ${meta.pageCount}…`,
    });

    let result;
    try {
      result = await worker.recognize(
        image,
        {},
        { text: true, blocks: true }
      );
    } catch (err) {
      if (this.cancelled) {
        throw new OcrCancelledError();
      }
      throw err;
    }

    if (this.cancelled) {
      throw new OcrCancelledError();
    }

    const words: OcrWord[] = [];
    let lineIndex = 0;

    for (const block of result.data.blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          let emittedInLine = false;
          for (const word of line.words ?? []) {
            const trimmed = word.text.trim();
            if (!trimmed) continue;
            if (word.bbox.x1 <= word.bbox.x0 || word.bbox.y1 <= word.bbox.y0) continue;
            const baselineY =
              line.baseline && Number.isFinite(line.baseline.y0) && Number.isFinite(line.baseline.y1)
                ? (line.baseline.y0 + line.baseline.y1) / 2
                : undefined;
            words.push({
              text: trimmed,
              confidence: word.confidence,
              bbox: {
                x0: word.bbox.x0,
                y0: word.bbox.y0,
                x1: word.bbox.x1,
                y1: word.bbox.y1,
              },
              baselineY,
              lineIndex,
            });
            emittedInLine = true;
          }
          if (emittedInLine) {
            lineIndex += 1;
          }
        }
      }
    }

    return {
      pageIndex: meta.pageIndex,
      language,
      imageWidth: meta.width,
      imageHeight: meta.height,
      words,
      fullText: result.data.text ?? '',
      confidence: result.data.confidence ?? 0,
    };
  }

  /**
   * Cancels the active OCR job immediately by terminating the underlying Web Worker.
   */
  cancel(): void {
    this.cancelled = true;
    const handler = this.progressHandler;
    this.progressHandler = null;
    if (this.worker) {
      const target = this.worker;
      this.worker = null;
      this.activeLanguage = null;
      this.activeLangBaseUrl = null;
      void target.terminate().catch(() => {
        // Worker already terminated
      });
    }
    handler?.({
      status: 'cancelled',
      progress: 0,
      message: 'OCR cancelled.',
    });
  }

  async dispose(): Promise<void> {
    if (this.worker) {
      const target = this.worker;
      this.worker = null;
      this.activeLanguage = null;
      this.activeLangBaseUrl = null;
      await target.terminate().catch(() => {
        // Ignore teardown errors
      });
    }
  }
}
