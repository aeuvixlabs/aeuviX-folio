import type { PageRotation } from '@/src/coords';

export interface PdfPageMeta {
  /** Zero-based display page index inside the active session. */
  index: number;
  /** Zero-based source page index inside the underlying PDFium document handle. */
  sourceIndex?: number;
  /** Unrotated width in PDF points (72 DPI) before applying user rotationDelta. */
  widthPt: number;
  /** Unrotated height in PDF points (72 DPI) before applying user rotationDelta. */
  heightPt: number;
  /** Active clockwise rotation delta (0, 90, 180, 270). */
  rotation: PageRotation;
}

export interface PdfDocumentMeta {
  /** Display filename. */
  fileName: string;
  /** Total document size in bytes. */
  byteLength: number;
  /** Total page count. */
  pageCount: number;
  /** Per-page point dimensions and active rotation. */
  pages: PdfPageMeta[];
  /** Optional PDF Info title metadata. */
  title?: string;
}

export type FitMode = 'custom' | 'fit-width' | 'fit-page';

export type RenderPriority = 'visible' | 'buffer' | 'thumbnail';
