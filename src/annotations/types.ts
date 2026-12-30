import type { PdfPoint, PdfRect } from '@/src/coords';

export type AnnotationTool =
  | 'select'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'ink'
  | 'note'
  | 'callout'
  | 'redact';

export type AnnotationColor = 'amber' | 'sky' | 'emerald' | 'rose';

export interface BaseAnnotation {
  id: string;
  /** Zero-based page index within the active document session. */
  pageIndex: number;
  color: AnnotationColor;
  createdAt: number;
  updatedAt: number;
}

export interface HighlightAnnotation extends BaseAnnotation {
  kind: 'highlight';
  /** Rectangle stored strictly in PDF user-space points (72 DPI, bottom-left origin). */
  rect: PdfRect;
  note: string;
}

export interface UnderlineAnnotation extends BaseAnnotation {
  kind: 'underline';
  rect: PdfRect;
  note: string;
}

export interface StrikethroughAnnotation extends BaseAnnotation {
  kind: 'strikethrough';
  rect: PdfRect;
  note: string;
}

export interface InkAnnotation extends BaseAnnotation {
  kind: 'ink';
  /** Ordered polyline vertices in PDF user-space points (72 DPI, bottom-left origin). */
  points: PdfPoint[];
  strokeWidthPt: number;
  note: string;
}

export interface NoteAnnotation extends BaseAnnotation {
  kind: 'note';
  /** Anchor point stored strictly in PDF user-space points (72 DPI, bottom-left origin). */
  point: PdfPoint;
  text: string;
}

export interface CalloutAnnotation extends BaseAnnotation {
  kind: 'callout';
  /** Arrow tip point in PDF user-space points (72 DPI, bottom-left origin). */
  anchor: PdfPoint;
  /** Callout text box top-left anchor in PDF user-space points. */
  boxPoint: PdfPoint;
  text: string;
}

export interface RedactAnnotation extends BaseAnnotation {
  kind: 'redact';
  /** Target destructive redaction rectangle in PDF user-space points (72 DPI, bottom-left origin). */
  rect: PdfRect;
  reason: string;
}

export type Annotation =
  | HighlightAnnotation
  | UnderlineAnnotation
  | StrikethroughAnnotation
  | InkAnnotation
  | NoteAnnotation
  | CalloutAnnotation
  | RedactAnnotation;

export interface AnnotationPaletteEntry {
  label: string;
  fillHex: string;
  strokeHex: string;
  pinBg: string;
  pinRing: string;
  swatchClass: string;
}

export const ANNOTATION_PALETTE: Record<AnnotationColor, AnnotationPaletteEntry> = {
  amber: {
    label: 'Amber',
    fillHex: 'rgba(251, 191, 36, 0.34)',
    strokeHex: '#B45309',
    pinBg: '#D97706',
    pinRing: 'rgba(217, 119, 6, 0.36)',
    swatchClass: 'bg-amber-400',
  },
  sky: {
    label: 'Blue',
    fillHex: 'rgba(56, 189, 248, 0.32)',
    strokeHex: '#0369A1',
    pinBg: '#0284C7',
    pinRing: 'rgba(2, 132, 199, 0.36)',
    swatchClass: 'bg-sky-500',
  },
  emerald: {
    label: 'Green',
    fillHex: 'rgba(52, 211, 153, 0.32)',
    strokeHex: '#047857',
    pinBg: '#059669',
    pinRing: 'rgba(5, 150, 105, 0.36)',
    swatchClass: 'bg-emerald-500',
  },
  rose: {
    label: 'Rose',
    fillHex: 'rgba(251, 113, 133, 0.30)',
    strokeHex: '#BE123C',
    pinBg: '#E11D48',
    pinRing: 'rgba(225, 29, 72, 0.36)',
    swatchClass: 'bg-rose-500',
  },
};

export const ANNOTATION_COLORS: AnnotationColor[] = ['amber', 'sky', 'emerald', 'rose'];

export function getAnnotationText(item: Annotation): string {
  if (item.kind === 'note' || item.kind === 'callout') return item.text;
  if (item.kind === 'redact') return item.reason;
  return item.note;
}

export function getAnnotationLabel(kind: Annotation['kind']): string {
  switch (kind) {
    case 'highlight':
      return 'Highlight';
    case 'underline':
      return 'Underline';
    case 'strikethrough':
      return 'Strikethrough';
    case 'ink':
      return 'Ink';
    case 'note':
      return 'Note';
    case 'callout':
      return 'Callout';
    case 'redact':
      return 'Redaction';
  }
}
