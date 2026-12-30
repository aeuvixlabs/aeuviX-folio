import type { Annotation, AnnotationColor } from './types';

const STORAGE_PREFIX = 'folio-annotations:v2:';
const LEGACY_PREFIX = 'folio-annotations:v1:';
const VALID_COLORS = new Set<AnnotationColor>(['amber', 'sky', 'emerald', 'rose']);

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getAnnotationStorageKey(docKey: string): string {
  return `${STORAGE_PREFIX}${docKey}`;
}

export async function computeDocumentKey(
  fileName: string,
  buffer: ArrayBuffer,
  pageCount: number
): Promise<string> {
  const fallback = `${fileName}:${buffer.byteLength}:${pageCount}`;
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      return fallback;
    }
    const sampleSize = Math.min(buffer.byteLength, 64 * 1024);
    const sample = new Uint8Array(buffer, 0, sampleSize);
    const metaBytes = new TextEncoder().encode(`|${buffer.byteLength}|${pageCount}`);
    const payload = new Uint8Array(sample.byteLength + metaBytes.byteLength);
    payload.set(sample, 0);
    payload.set(metaBytes, sample.byteLength);
    const digest = await crypto.subtle.digest('SHA-256', payload);
    const hex = Array.from(new Uint8Array(digest).slice(0, 12))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sha256-${hex}`;
  } catch {
    return fallback;
  }
}

function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRect(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return isNum(r.x) && isNum(r.y) && isNum(r.width) && isNum(r.height) && r.width >= 0 && r.height >= 0;
}

function isPoint(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return isNum(p.x) && isNum(p.y);
}

function isValidAnnotation(raw: unknown): raw is Annotation {
  if (!raw || typeof raw !== 'object') return false;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || item.id.length === 0) return false;
  if (!Number.isInteger(item.pageIndex) || (item.pageIndex as number) < 0) return false;
  if (typeof item.color !== 'string' || !VALID_COLORS.has(item.color as AnnotationColor)) return false;
  if (!isNum(item.createdAt) || !isNum(item.updatedAt)) return false;

  switch (item.kind) {
    case 'highlight':
    case 'underline':
    case 'strikethrough':
      return isRect(item.rect) && typeof item.note === 'string';
    case 'redact':
      return isRect(item.rect) && typeof item.reason === 'string';
    case 'note':
      return isPoint(item.point) && typeof item.text === 'string';
    case 'callout':
      return isPoint(item.anchor) && isPoint(item.boxPoint) && typeof item.text === 'string';
    case 'ink':
      return (
        Array.isArray(item.points) &&
        item.points.length >= 2 &&
        item.points.every(isPoint) &&
        isNum(item.strokeWidthPt) &&
        typeof item.note === 'string'
      );
    default:
      return false;
  }
}

export function loadAnnotations(
  docKey: string,
  storage: StorageLike | null = getDefaultStorage()
): Annotation[] {
  if (!storage || !docKey) return [];
  try {
    const raw =
      storage.getItem(getAnnotationStorageKey(docKey)) ??
      storage.getItem(`${LEGACY_PREFIX}${docKey}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidAnnotation);
  } catch {
    return [];
  }
}

export function saveAnnotations(
  docKey: string,
  annotations: readonly Annotation[],
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage || !docKey) return false;
  try {
    const key = getAnnotationStorageKey(docKey);
    if (annotations.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, JSON.stringify(annotations));
    }
    return true;
  } catch {
    return false;
  }
}

export function createAnnotationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ann-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
