export interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: OcrBbox;
  /** Optional baseline Y coordinate in bitmap pixels (top-left origin). */
  baselineY?: number;
  /** Line index within the page so copy-paste preserves reading order & line breaks. */
  lineIndex: number;
}

export interface OcrPageResult {
  pageIndex: number;
  language: string;
  imageWidth: number;
  imageHeight: number;
  words: OcrWord[];
  fullText: string;
  confidence: number;
}

export interface OcrProgressEvent {
  status: 'loading' | 'initializing' | 'recognizing' | 'injecting' | 'done' | 'cancelled';
  /** Normalized progress in range [0, 1]. */
  progress: number;
  pageIndex?: number;
  pageCount?: number;
  message: string;
}

export interface OcrLanguageOption {
  code: string;
  label: string;
  bundled: boolean;
  hint: string;
}

export const DEFAULT_LANG_BASE_URL = '/tessdata';

export const OCR_LANGUAGES: OcrLanguageOption[] = [
  { code: 'eng', label: 'English (eng)', bundled: true, hint: 'Bundled offline' },
  { code: 'spa', label: 'Spanish (spa)', bundled: false, hint: 'Self-host /tessdata/spa.traineddata.gz' },
  { code: 'fra', label: 'French (fra)', bundled: false, hint: 'Self-host /tessdata/fra.traineddata.gz' },
  { code: 'deu', label: 'German (deu)', bundled: false, hint: 'Self-host /tessdata/deu.traineddata.gz' },
  { code: 'ita', label: 'Italian (ita)', bundled: false, hint: 'Self-host /tessdata/ita.traineddata.gz' },
  { code: 'por', label: 'Portuguese (por)', bundled: false, hint: 'Self-host /tessdata/por.traineddata.gz' },
];

export class OcrCancelledError extends Error {
  constructor() {
    super('OCR cancelled.');
    this.name = 'OcrCancelledError';
  }
}

export class OcrLanguageMissingError extends Error {
  readonly language: string;
  readonly langBaseUrl: string;

  constructor(language: string, langBaseUrl: string) {
    super(
      `Language pack "${language}.traineddata.gz" was not found at ${langBaseUrl}/${language}.traineddata.gz. Folio never downloads models from third-party CDNs — copy the traineddata.gz file into public/tessdata/ or configure a self-hosted language pack URL.`
    );
    this.name = 'OcrLanguageMissingError';
    this.language = language;
    this.langBaseUrl = langBaseUrl;
  }
}
