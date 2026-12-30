import type { PageRotation } from '@/src/coords';
import type { RedactionTarget } from '@/src/pdf/redactionEngine';
import type { PdfDocumentMeta, RenderPriority } from '@/src/pdf/types';

export type WorkerRequest =
  | {
      id: number;
      type: 'load';
      fileName: string;
      buffer: ArrayBuffer;
    }
  | {
      id: number;
      type: 'render';
      pageIndex: number;
      width: number;
      height: number;
      rotation?: PageRotation;
      priority: RenderPriority;
      cacheKey: string;
    }
  | {
      id: number;
      type: 'renderSnapshot';
      pageIndex: number;
      width: number;
      height: number;
      rotation?: PageRotation;
    }
  | {
      id: number;
      type: 'search';
      query: string;
    }
  | {
      id: number;
      type: 'extractText';
      pageIndex: number;
    }
  | {
      id: number;
      type: 'redact';
      buffer: ArrayBuffer;
      targets: RedactionTarget[];
    }
  | {
      id: number;
      type: 'cancel';
      targetId: number;
    }
  | {
      id: number;
      type: 'close';
    };

export type WorkerResponse =
  | {
      id: number;
      type: 'loaded';
      meta: PdfDocumentMeta;
    }
  | {
      id: number;
      type: 'rendered';
      pageIndex: number;
      width: number;
      height: number;
      cacheKey: string;
      /** Transferred ImageBitmap for zero-copy main-thread canvas paint. */
      bitmap: ImageBitmap;
    }
  | {
      id: number;
      type: 'snapshot';
      pageIndex: number;
      width: number;
      height: number;
      bitmap: ImageBitmap;
    }
  | {
      id: number;
      type: 'searchResults';
      query: string;
      matches: import('@/src/pdf/searchEngine').TextSearchMatch[];
    }
  | {
      id: number;
      type: 'extractedText';
      pageIndex: number;
      text: string;
    }
  | {
      id: number;
      type: 'redacted';
      buffer: ArrayBuffer;
      redactionCount: number;
      removedObjectCount: number;
      removedTextCharCount: number;
      metadataStripped: boolean;
      verified: boolean;
    }
  | {
      id: number;
      type: 'cancelled';
      targetId: number;
    }
  | {
      id: number;
      type: 'closed';
    }
  | {
      id: number;
      type: 'error';
      errorName?: string;
      message: string;
    };
