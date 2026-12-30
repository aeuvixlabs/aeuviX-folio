import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  computeDocumentKey,
  loadAnnotations,
  saveAnnotations,
} from '@/src/annotations/storage';
import type {
  Annotation,
  AnnotationColor,
  AnnotationTool,
  RedactAnnotation,
} from '@/src/annotations/types';
import {
  clampZoom,
  computePageDimensions,
  getDisplayPageSizePt,
  type PdfPoint,
  type PdfRect,
} from '@/src/coords';
import { OfflineOcrClient } from '@/src/ocr/ocrClient';
import { injectOcrTextLayers } from '@/src/ocr/textLayerInjector';
import {
  DEFAULT_LANG_BASE_URL,
  OcrCancelledError,
  type OcrPageResult,
  type OcrProgressEvent,
} from '@/src/ocr/types';
import { materializeSessionPdf, saveExportedPdf } from '@/src/pdf/documentExporter';
import { PdfWorkerClient } from '@/src/pdf/pdfClient';
import {
  compressPdf,
  mergePdfDocuments,
  parsePageRanges,
  saveExportedBlob,
  splitPdfByIndices,
  type CompressOptions,
} from '@/src/pdf/pdfTools';
import { BitmapLruCache } from '@/src/pdf/renderScheduler';
import type { TextSearchMatch } from '@/src/pdf/searchEngine';
import type { FitMode, PdfDocumentMeta, PdfPageMeta } from '@/src/pdf/types';
import {
  createAddAnnotationCommand,
  createClearPageAnnotationsCommand,
  createDeleteAnnotationCommand,
  createDeletePageCommand,
  createReorderPageCommand,
  createRotatePageCommand,
  EMPTY_HISTORY,
  executeCommand,
  redoCommand,
  undoCommand,
  type CommandHistoryState,
  type DocumentSessionSnapshot,
  type SessionPageEntry,
} from './commandStack';
import { opfsSession } from './opfsSession';

export interface CursorCoordReadout {
  pageIndex: number;
  pdfX: number;
  pdfY: number;
  cssX: number;
  cssY: number;
}

export interface JumpRequest {
  pageIndex: number;
  nonce: number;
}

export type SidebarTab = 'pages' | 'annotations';

export interface RedactionFailure {
  title: string;
  message: string;
}

interface ViewerContextValue {
  client: PdfWorkerClient;
  pageCache: BitmapLruCache;
  thumbCache: BitmapLruCache;
  docId: number;
  docKey: string | null;
  document: PdfDocumentMeta | null;
  isLoading: boolean;
  loadingLabel: string;
  isExporting: boolean;
  error: string | null;
  redactionFailure: RedactionFailure | null;
  notice: string | null;
  storageBackend: 'opfs' | 'memory';
  zoom: number;
  fitMode: FitMode;
  activePageIndex: number;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  darkMode: boolean;
  cursorCoords: CursorCoordReadout | null;
  jumpRequest: JumpRequest | null;
  toolMode: AnnotationTool;
  activeColor: AnnotationColor;
  annotations: Annotation[];
  selectedAnnotationId: string | null;
  storageWarning: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  stagedRedactionCount: number;
  openFile: (file: File) => Promise<void>;
  openFixture: (url: string, fileName: string) => Promise<void>;
  closeDocument: () => Promise<void>;
  clearError: () => void;
  clearRedactionFailure: () => void;
  clearNotice: () => void;
  setZoom: (nextZoom: number, mode?: FitMode) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setFitMode: (mode: FitMode) => void;
  setActivePageIndex: (pageIndex: number) => void;
  jumpToPage: (pageIndex: number) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  toggleDarkMode: () => void;
  setCursorCoords: (coords: CursorCoordReadout | null) => void;
  setToolMode: (tool: AnnotationTool) => void;
  setActiveColor: (color: AnnotationColor) => void;
  selectAnnotation: (id: string | null) => void;
  addAnnotation: (annotation: Annotation) => void;
  updateAnnotation: (
    id: string,
    patch: {
      color?: AnnotationColor;
      text?: string;
      note?: string;
      reason?: string;
      point?: PdfPoint;
      boxPoint?: PdfPoint;
      rect?: PdfRect;
    }
  ) => void;
  deleteAnnotation: (id: string) => void;
  clearPageAnnotations: (pageIndex: number) => void;
  rotatePage: (pageIndex: number, delta?: 90 | -90) => void;
  deletePage: (pageIndex: number) => void;
  reorderPage: (fromIndex: number, toIndex: number) => void;
  undo: () => void;
  redo: () => void;
  exportDocument: () => Promise<void>;
  applyRedactionsAndReload: () => Promise<void>;
  // OCR
  isOcrRunning: boolean;
  ocrProgress: OcrProgressEvent | null;
  canUndoOcr: boolean;
  runOcr: (options: {
    scope: 'current' | 'all';
    language: string;
    langBaseUrl?: string;
  }) => Promise<void>;
  cancelOcr: () => void;
  undoLastOcr: () => Promise<void>;
  // Search (Ctrl+F)
  searchOpen: boolean;
  searchQuery: string;
  searchMatches: TextSearchMatch[];
  activeMatchIndex: number;
  setSearchOpen: (open: boolean) => void;
  runSearch: (query: string) => Promise<void>;
  stepSearchMatch: (delta: 1 | -1) => void;
  clearSearch: () => void;
  // Tools
  toolsOpen: boolean;
  setToolsOpen: (open: boolean) => void;
  mergeWithFiles: (files: File[]) => Promise<void>;
  splitDocumentByRange: (rangeSpec: string) => Promise<void>;
  compressDocument: (options?: CompressOptions) => Promise<void>;
  exportPageAsImage: (
    pageIndex: number,
    format: 'png' | 'jpeg',
    scale?: 1 | 2 | 3
  ) => Promise<void>;
  copyPageText: (pageIndex: number) => Promise<void>;
}

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0];
const PAGE_CACHE_MAX_BYTES = 128 * 1024 * 1024;
const THUMB_CACHE_MAX_BYTES = 32 * 1024 * 1024;

const ViewerContext = createContext<ViewerContextValue | null>(null);

function getInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('folio-theme') === 'dark';
  } catch {
    return false;
  }
}

function buildInitialSessionPages(pages: PdfPageMeta[]): SessionPageEntry[] {
  return pages.map((page, i) => ({
    uid: `p-${i}-${page.widthPt}x${page.heightPt}`,
    sourceIndex: i,
    baseWidthPt: page.widthPt,
    baseHeightPt: page.heightPt,
    rotationDelta: 0,
  }));
}

export function ViewerProvider({ children }: { children: ReactNode }) {
  const clientRef = useRef<PdfWorkerClient | null>(null);
  if (!clientRef.current) clientRef.current = new PdfWorkerClient();

  const pageCacheRef = useRef<BitmapLruCache | null>(null);
  if (!pageCacheRef.current) pageCacheRef.current = new BitmapLruCache(PAGE_CACHE_MAX_BYTES);

  const thumbCacheRef = useRef<BitmapLruCache | null>(null);
  if (!thumbCacheRef.current) thumbCacheRef.current = new BitmapLruCache(THUMB_CACHE_MAX_BYTES);

  const [docId, setDocId] = useState(0);
  const [docKey, setDocKey] = useState<string | null>(null);
  const [baseMeta, setBaseMeta] = useState<PdfDocumentMeta | null>(null);
  const [session, setSession] = useState<DocumentSessionSnapshot>({ pages: [], annotations: [] });
  const [history, setHistory] = useState<CommandHistoryState>(EMPTY_HISTORY);
  const [storageBackend, setStorageBackend] = useState<'opfs' | 'memory'>('memory');

  const [isLoading, setIsLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redactionFailure, setRedactionFailure] = useState<RedactionFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const [zoom, setZoomState] = useState(1.0);
  const [fitMode, setFitModeState] = useState<FitMode>('fit-width');
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('pages');
  const [darkMode, setDarkMode] = useState(getInitialDarkMode);
  const [cursorCoords, setCursorCoords] = useState<CursorCoordReadout | null>(null);
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);
  const [toolMode, setToolModeState] = useState<AnnotationTool>('select');
  const [activeColor, setActiveColor] = useState<AnnotationColor>('amber');
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgressEvent | null>(null);
  const [canUndoOcr, setCanUndoOcr] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<TextSearchMatch[]>([]);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [toolsOpen, setToolsOpen] = useState(false);

  const ocrClientRef = useRef<OfflineOcrClient | null>(null);
  if (!ocrClientRef.current) ocrClientRef.current = new OfflineOcrClient();
  const ocrUndoBytesRef = useRef<Uint8Array | null>(null);
  const ocrUndoNameRef = useRef<string | null>(null);

  const jumpNonceRef = useRef(0);
  const docKeyRef = useRef<string | null>(null);
  docKeyRef.current = docKey;
  const sessionRef = useRef<DocumentSessionSnapshot>(session);
  sessionRef.current = session;
  const historyRef = useRef<CommandHistoryState>(history);
  historyRef.current = history;

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('folio-theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors in private browsing
    }
  }, [darkMode]);

  useEffect(() => {
    const client = clientRef.current;
    const ocrClient = ocrClientRef.current;
    const pageCache = pageCacheRef.current;
    const thumbCache = thumbCacheRef.current;
    return () => {
      pageCache?.clear();
      thumbCache?.clear();
      client?.dispose();
      void ocrClient?.dispose();
    };
  }, []);

  // Derive active displayed document metadata from session page order + rotation deltas
  const derivedDocument = useMemo<PdfDocumentMeta | null>(() => {
    if (!baseMeta) return null;
    const pages: PdfPageMeta[] = session.pages.map((entry, idx) => ({
      index: idx,
      sourceIndex: entry.sourceIndex,
      widthPt: entry.baseWidthPt,
      heightPt: entry.baseHeightPt,
      rotation: entry.rotationDelta,
    }));
    return {
      ...baseMeta,
      pageCount: pages.length,
      pages,
    };
  }, [baseMeta, session.pages]);

  const persistAnnotations = useCallback((nextAnnotations: Annotation[]) => {
    const activeKey = docKeyRef.current;
    if (!activeKey) return;
    const ok = saveAnnotations(activeKey, nextAnnotations);
    setStorageWarning(
      ok ? null : 'Browser storage is full or unavailable — annotations kept for this session only.'
    );
  }, []);

  const commitSessionChange = useCallback(
    (nextSnapshot: DocumentSessionSnapshot, nextHistory: CommandHistoryState) => {
      setSession(nextSnapshot);
      setHistory(nextHistory);
      persistAnnotations(nextSnapshot.annotations);
      setActivePageIndex((prev) =>
        nextSnapshot.pages.length === 0 ? 0 : Math.min(prev, nextSnapshot.pages.length - 1)
      );
    },
    [persistAnnotations]
  );

  const loadBuffer = useCallback(async (fileName: string, buffer: ArrayBuffer) => {
    setError(null);
    setRedactionFailure(null);
    setNotice(null);
    setStorageWarning(null);
    setIsLoading(true);
    setLoadingLabel(`Opening ${fileName}…`);
    setCursorCoords(null);
    setSelectedAnnotationId(null);

    try {
      const fullCopy = new Uint8Array(buffer.byteLength);
      fullCopy.set(new Uint8Array(buffer));
      const writeResult = await opfsSession.writeWorkingCopy(fullCopy);
      setStorageBackend(writeResult.backend);

      const headerSample = fullCopy.slice(0, Math.min(fullCopy.byteLength, 64 * 1024)).buffer;
      const meta = await clientRef.current!.loadDocument(fileName, buffer);
      const hashKey = await computeDocumentKey(fileName, headerSample, meta.pageCount);
      const fullKey = `${hashKey}-${fullCopy.byteLength}`;
      const saved = loadAnnotations(fullKey);

      pageCacheRef.current!.clear();
      thumbCacheRef.current!.clear();
      setDocId((prev) => prev + 1);
      setDocKey(fullKey);
      setBaseMeta(meta);
      setSession({
        pages: buildInitialSessionPages(meta.pages),
        annotations: saved,
      });
      setHistory(EMPTY_HISTORY);
      setActivePageIndex(0);
      setFitModeState('fit-width');
      setToolModeState('select');
      setSidebarTab('pages');
      jumpNonceRef.current += 1;
      setJumpRequest({ pageIndex: 0, nonce: jumpNonceRef.current });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open PDF document.');
    } finally {
      setIsLoading(false);
      setLoadingLabel('');
    }
  }, []);

  const openFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        setError('Please select a valid PDF file (.pdf).');
        return;
      }
      const buffer = await file.arrayBuffer();
      await loadBuffer(file.name, buffer);
    },
    [loadBuffer]
  );

  const openFixture = useCallback(
    async (url: string, fileName: string) => {
      setError(null);
      setRedactionFailure(null);
      setNotice(null);
      setIsLoading(true);
      setLoadingLabel(`Loading ${fileName}…`);
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Could not load bundled fixture (${res.status}).`);
        const buffer = await res.arrayBuffer();
        await loadBuffer(fileName, buffer);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load fixture PDF.');
        setIsLoading(false);
        setLoadingLabel('');
      }
    },
    [loadBuffer]
  );

  const closeDocument = useCallback(async () => {
    setError(null);
    setRedactionFailure(null);
    setNotice(null);
    setStorageWarning(null);
    setCursorCoords(null);
    setSelectedAnnotationId(null);
    setDocKey(null);
    setBaseMeta(null);
    setSession({ pages: [], annotations: [] });
    setHistory(EMPTY_HISTORY);
    setToolModeState('select');
    setSearchOpen(false);
    setSearchQuery('');
    setSearchMatches([]);
    setActiveMatchIndex(0);
    setToolsOpen(false);
    ocrClientRef.current?.cancel();
    setIsOcrRunning(false);
    setOcrProgress(null);
    ocrUndoBytesRef.current = null;
    ocrUndoNameRef.current = null;
    setCanUndoOcr(false);
    pageCacheRef.current!.clear();
    thumbCacheRef.current!.clear();
    await opfsSession.clearWorkingCopy();
    setDocId((prev) => prev + 1);
    try {
      await clientRef.current!.closeDocument();
    } catch {
      // Ignore if already idle
    }
  }, []);

  const setZoom = useCallback((nextZoom: number, mode: FitMode = 'custom') => {
    setZoomState(clampZoom(Math.round(nextZoom * 1000) / 1000));
    setFitModeState(mode);
  }, []);

  const zoomIn = useCallback(() => {
    setFitModeState('custom');
    setZoomState((prev) => ZOOM_STEPS.find((s) => s > prev + 0.01) ?? clampZoom(prev + 0.25));
  }, []);

  const zoomOut = useCallback(() => {
    setFitModeState('custom');
    setZoomState((prev) => {
      for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
        if (ZOOM_STEPS[i] < prev - 0.01) return ZOOM_STEPS[i];
      }
      return clampZoom(prev - 0.25);
    });
  }, []);

  const jumpToPage = useCallback(
    (pageIndex: number) => {
      const count = sessionRef.current.pages.length;
      if (count === 0) return;
      const clamped = Math.max(0, Math.min(count - 1, pageIndex));
      setActivePageIndex(clamped);
      jumpNonceRef.current += 1;
      setJumpRequest({ pageIndex: clamped, nonce: jumpNonceRef.current });
    },
    []
  );

  const setToolMode = useCallback((tool: AnnotationTool) => {
    setToolModeState(tool);
    if (tool !== 'select') setSelectedAnnotationId(null);
  }, []);

  const addAnnotation = useCallback(
    (annotation: Annotation) => {
      const { snapshot, history: nextHistory } = executeCommand(
        sessionRef.current,
        historyRef.current,
        createAddAnnotationCommand(annotation)
      );
      commitSessionChange(snapshot, nextHistory);
      setSelectedAnnotationId(annotation.id);
    },
    [commitSessionChange]
  );

  const updateAnnotation = useCallback(
    (
      id: string,
      patch: {
        color?: AnnotationColor;
        text?: string;
        note?: string;
        reason?: string;
        point?: PdfPoint;
        boxPoint?: PdfPoint;
        rect?: PdfRect;
      }
    ) => {
      setSession((prev) => {
        const idx = prev.annotations.findIndex((a) => a.id === id);
        if (idx === -1) return prev;
        const curr = prev.annotations[idx];
        const updatedAt = Date.now();
        let updated: Annotation;
        if (curr.kind === 'note') {
          updated = {
            ...curr,
            color: patch.color ?? curr.color,
            text: patch.text !== undefined ? patch.text : curr.text,
            point: patch.point ?? curr.point,
            updatedAt,
          };
        } else if (curr.kind === 'callout') {
          updated = {
            ...curr,
            color: patch.color ?? curr.color,
            text: patch.text !== undefined ? patch.text : curr.text,
            boxPoint: patch.boxPoint ?? curr.boxPoint,
            updatedAt,
          };
        } else if (curr.kind === 'redact') {
          updated = {
            ...curr,
            reason: patch.reason !== undefined ? patch.reason : curr.reason,
            rect: patch.rect ?? curr.rect,
            updatedAt,
          };
        } else if (curr.kind === 'ink') {
          updated = {
            ...curr,
            color: patch.color ?? curr.color,
            note: patch.note !== undefined ? patch.note : curr.note,
            updatedAt,
          };
        } else {
          updated = {
            ...curr,
            color: patch.color ?? curr.color,
            note: patch.note !== undefined ? patch.note : curr.note,
            rect: patch.rect ?? curr.rect,
            updatedAt,
          };
        }
        const nextAnns = prev.annotations.slice();
        nextAnns[idx] = updated;
        persistAnnotations(nextAnns);
        return { ...prev, annotations: nextAnns };
      });
    },
    [persistAnnotations]
  );

  const deleteAnnotation = useCallback(
    (id: string) => {
      const target = sessionRef.current.annotations.find((a) => a.id === id);
      if (!target) return;
      const { snapshot, history: nextHistory } = executeCommand(
        sessionRef.current,
        historyRef.current,
        createDeleteAnnotationCommand(target)
      );
      commitSessionChange(snapshot, nextHistory);
      setSelectedAnnotationId((curr) => (curr === id ? null : curr));
    },
    [commitSessionChange]
  );

  const clearPageAnnotations = useCallback(
    (pageIndex: number) => {
      const removed = sessionRef.current.annotations.filter((a) => a.pageIndex === pageIndex);
      if (removed.length === 0) return;
      const { snapshot, history: nextHistory } = executeCommand(
        sessionRef.current,
        historyRef.current,
        createClearPageAnnotationsCommand(pageIndex, removed)
      );
      commitSessionChange(snapshot, nextHistory);
      setSelectedAnnotationId(null);
    },
    [commitSessionChange]
  );

  const rotatePage = useCallback(
    (pageIndex: number, delta: 90 | -90 = 90) => {
      const { snapshot, history: nextHistory } = executeCommand(
        sessionRef.current,
        historyRef.current,
        createRotatePageCommand(pageIndex, delta)
      );
      commitSessionChange(snapshot, nextHistory);
    },
    [commitSessionChange]
  );

  const deletePage = useCallback(
    (pageIndex: number) => {
      if (sessionRef.current.pages.length <= 1) {
        setError('A PDF must contain at least one page.');
        return;
      }
      const { snapshot, history: nextHistory } = executeCommand(
        sessionRef.current,
        historyRef.current,
        createDeletePageCommand(pageIndex)
      );
      commitSessionChange(snapshot, nextHistory);
      setSelectedAnnotationId(null);
    },
    [commitSessionChange]
  );

  const reorderPage = useCallback(
    (fromIndex: number, toIndex: number) => {
      const { snapshot, history: nextHistory } = executeCommand(
        sessionRef.current,
        historyRef.current,
        createReorderPageCommand(fromIndex, toIndex)
      );
      commitSessionChange(snapshot, nextHistory);
      setActivePageIndex(toIndex);
    },
    [commitSessionChange]
  );

  const undo = useCallback(() => {
    const { snapshot, history: nextHistory } = undoCommand(sessionRef.current, historyRef.current);
    if (nextHistory === historyRef.current) return;
    commitSessionChange(snapshot, nextHistory);
    setSelectedAnnotationId(null);
  }, [commitSessionChange]);

  const redo = useCallback(() => {
    const { snapshot, history: nextHistory } = redoCommand(sessionRef.current, historyRef.current);
    if (nextHistory === historyRef.current) return;
    commitSessionChange(snapshot, nextHistory);
    setSelectedAnnotationId(null);
  }, [commitSessionChange]);

  const buildOutputBytes = useCallback(async () => {
    const workingBytes = await opfsSession.readWorkingCopy();
    if (!workingBytes) {
      throw new Error('Working copy is missing from session storage. Please reopen the PDF.');
    }

    const materialized = await materializeSessionPdf(workingBytes, sessionRef.current.pages);
    const stagedRedactions = sessionRef.current.annotations.filter(
      (a): a is RedactAnnotation => a.kind === 'redact'
    );

    if (stagedRedactions.length === 0) {
      return { bytes: materialized, report: null };
    }

    const transferCopy = new Uint8Array(materialized.byteLength);
    transferCopy.set(materialized);
    const report = await clientRef.current!.applyRedactions(
      transferCopy.buffer,
      stagedRedactions.map((r) => ({ pageIndex: r.pageIndex, rect: r.rect }))
    );
    return { bytes: report.bytes, report };
  }, []);

  const applyRedactionsAndReload = useCallback(async () => {
    if (!baseMeta) return;
    const count = sessionRef.current.annotations.filter((a) => a.kind === 'redact').length;
    if (count === 0) return;

    setError(null);
    setRedactionFailure(null);
    setNotice(null);
    setIsExporting(true);
    try {
      const { bytes, report } = await buildOutputBytes();
      const nonRedact = sessionRef.current.annotations.filter((a) => a.kind !== 'redact');
      const reloadBuf = new Uint8Array(bytes.byteLength);
      reloadBuf.set(bytes);

      const newBaseName = baseMeta.fileName.replace(/\.pdf$/i, '') + '-redacted.pdf';
      await loadBuffer(newBaseName, reloadBuf.buffer);
      // Carry forward non-redaction annotations to the newly redacted working copy
      if (nonRedact.length > 0) {
        setSession((prev) => ({ ...prev, annotations: nonRedact }));
        persistAnnotations(nonRedact);
      }
      setNotice(
        `Applied ${report?.redactionCount ?? count} destructive redaction${
          count === 1 ? '' : 's'
        }: removed ${report?.removedObjectCount ?? 0} PDF objects, stripped metadata, and verified zero residual text.`
      );
    } catch (err) {
      const e = err instanceof Error ? err : new Error('Destructive redaction failed.');
      setRedactionFailure({
        title:
          e.name === 'RedactionUnsupportedError'
            ? 'Redaction Aborted — Unsupported PDF Object'
            : e.name === 'RedactionVerificationError'
              ? 'Redaction Aborted — Verification Leak Detected'
              : 'Redaction Failed',
        message: e.message,
      });
    } finally {
      setIsExporting(false);
    }
  }, [baseMeta, buildOutputBytes, loadBuffer, persistAnnotations]);

  const exportDocument = useCallback(async () => {
    if (!baseMeta) return;
    setError(null);
    setRedactionFailure(null);
    setNotice(null);
    setIsExporting(true);

    try {
      const { bytes, report } = await buildOutputBytes();
      const suffix = report ? '-redacted.pdf' : '-edited.pdf';
      const suggested = baseMeta.fileName.replace(/\.pdf$/i, '') + suffix;
      const result = await saveExportedPdf(bytes, suggested);
      if (result === 'cancelled') {
        return;
      }

      // Clear OPFS working copy after successful export (Deliverable 4)
      await opfsSession.clearWorkingCopy();

      if (report) {
        const remainingAnns = sessionRef.current.annotations.filter((a) => a.kind !== 'redact');
        setSession((prev) => ({ ...prev, annotations: remainingAnns }));
        persistAnnotations(remainingAnns);
        setNotice(
          `Exported redacted PDF (${report.removedObjectCount} objects destroyed, metadata stripped, leak audit passed). Working copy cleared.`
        );
      } else {
        setNotice(
          `Exported PDF (${sessionRef.current.pages.length} pages) via ${
            result === 'fsa' ? 'File System Access' : 'browser download'
          }. Working copy cleared.`
        );
      }
    } catch (err) {
      const e = err instanceof Error ? err : new Error('Failed to export PDF.');
      if (e.name === 'RedactionUnsupportedError' || e.name === 'RedactionVerificationError') {
        setRedactionFailure({
          title:
            e.name === 'RedactionUnsupportedError'
              ? 'Export Aborted — Unsafe Redaction Target'
              : 'Export Aborted — Verification Leak Detected',
          message: e.message,
        });
      } else {
        setError(e.message);
      }
    } finally {
      setIsExporting(false);
    }
  }, [baseMeta, buildOutputBytes, persistAnnotations]);

  const runSearch = useCallback(
    async (query: string) => {
      setSearchQuery(query);
      const trimmed = query.trim();
      if (!trimmed || !baseMeta) {
        setSearchMatches([]);
        setActiveMatchIndex(0);
        return;
      }
      try {
        const rawMatches = await clientRef.current!.searchText(trimmed);
        // Map PDF sourceIndex back to displayed session pageIndex (respects reorder/delete)
        const sourceToDisplay = new Map<number, number[]>();
        sessionRef.current.pages.forEach((p, displayIdx) => {
          const list = sourceToDisplay.get(p.sourceIndex) ?? [];
          list.push(displayIdx);
          sourceToDisplay.set(p.sourceIndex, list);
        });
        const mapped: TextSearchMatch[] = [];
        for (const m of rawMatches) {
          const targets = sourceToDisplay.get(m.pageIndex);
          if (!targets) continue;
          for (const displayIdx of targets) {
            mapped.push({ ...m, pageIndex: displayIdx });
          }
        }
        mapped.sort((a, b) => a.pageIndex - b.pageIndex || a.charIndex - b.charIndex);
        setSearchMatches(mapped);
        setActiveMatchIndex(0);
        if (mapped.length > 0) {
          jumpToPage(mapped[0].pageIndex);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed.');
      }
    },
    [baseMeta, jumpToPage]
  );

  const stepSearchMatch = useCallback(
    (delta: 1 | -1) => {
      setSearchMatches((matches) => {
        if (matches.length === 0) return matches;
        setActiveMatchIndex((prev) => {
          const next = (prev + delta + matches.length) % matches.length;
          jumpToPage(matches[next].pageIndex);
          return next;
        });
        return matches;
      });
    },
    [jumpToPage]
  );

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    setSearchMatches([]);
    setActiveMatchIndex(0);
  }, []);

  const cancelOcr = useCallback(() => {
    ocrClientRef.current?.cancel();
    setIsOcrRunning(false);
  }, []);

  const runOcr = useCallback(
    async (options: { scope: 'current' | 'all'; language: string; langBaseUrl?: string }) => {
      if (!baseMeta || isOcrRunning) return;
      const pageCount = sessionRef.current.pages.length;
      if (pageCount === 0) return;

      const targetIndices =
        options.scope === 'all'
          ? Array.from({ length: pageCount }, (_, i) => i)
          : [activePageIndex];

      setError(null);
      setNotice(null);
      setIsOcrRunning(true);
      setOcrProgress({
        status: 'loading',
        progress: 0.02,
        pageIndex: targetIndices[0],
        pageCount: targetIndices.length,
        message: `Preparing offline OCR (${options.language})…`,
      });

      try {
        const workingBytes = await opfsSession.readWorkingCopy();
        if (!workingBytes) {
          throw new Error('Working copy missing from session storage. Please reopen the PDF.');
        }

        // Materialize current page order/rotations so OCR coordinates match active pages
        const previousSnapshot = new Uint8Array(workingBytes.byteLength);
        previousSnapshot.set(workingBytes);
        const materialized = await materializeSessionPdf(workingBytes, sessionRef.current.pages);
        const existingAnnotations = sessionRef.current.annotations;

        const results: OcrPageResult[] = [];
        for (let idx = 0; idx < targetIndices.length; idx++) {
          const pageIdx = targetIndices[idx];
          const entry = sessionRef.current.pages[pageIdx];
          if (!entry) continue;

          const display = getDisplayPageSizePt({
            widthPt: entry.baseWidthPt,
            heightPt: entry.baseHeightPt,
            rotation: entry.rotationDelta,
          });
          // Target ~200 DPI raster resolution capped cleanly for fast browser OCR
          const scale = Math.min(2.6, 1800 / Math.max(display.widthPt, display.heightPt));
          const bmpW = Math.max(200, Math.round(display.widthPt * scale));
          const bmpH = Math.max(200, Math.round(display.heightPt * scale));

          const bitmap = await clientRef.current!.renderPageSnapshot(
            entry.sourceIndex,
            bmpW,
            bmpH,
            entry.rotationDelta
          );

          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            bitmap.close();
            throw new Error('Failed to create OCR raster canvas.');
          }
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();

          const pageResult = await ocrClientRef.current!.recognizePage(
            canvas,
            {
              pageIndex: pageIdx,
              pageCount: targetIndices.length,
              width: canvas.width,
              height: canvas.height,
            },
            {
              language: options.language,
              langBaseUrl: options.langBaseUrl ?? DEFAULT_LANG_BASE_URL,
              onProgress: (ev) => {
                const overall = (idx + ev.progress) / targetIndices.length;
                setOcrProgress({
                  ...ev,
                  progress: overall,
                  pageIndex: pageIdx,
                  pageCount: targetIndices.length,
                });
              },
            }
          );
          results.push(pageResult);
        }

        setOcrProgress({
          status: 'injecting',
          progress: 0.96,
          message: 'Injecting invisible searchable text layer (Tr 3)…',
        });

        const injected = await injectOcrTextLayers(materialized, results);
        if (injected.injectedWordCount === 0) {
          setNotice('OCR finished, but no readable text was detected on the selected page(s).');
          return;
        }

        // Preserve reversible-until-export undo snapshot before replacing working copy
        ocrUndoBytesRef.current = previousSnapshot;
        ocrUndoNameRef.current = baseMeta.fileName;
        setCanUndoOcr(true);

        const reloadBuf = new Uint8Array(injected.bytes.byteLength);
        reloadBuf.set(injected.bytes);
        const ocrName = baseMeta.fileName.replace(/\.pdf$/i, '') + '-ocr.pdf';
        await loadBuffer(ocrName, reloadBuf.buffer);
        if (existingAnnotations.length > 0) {
          setSession((prev) => ({ ...prev, annotations: existingAnnotations }));
          persistAnnotations(existingAnnotations);
        }
        jumpToPage(targetIndices[0]);
        setNotice(
          `OCR complete: injected ${injected.injectedWordCount} invisible searchable word${
            injected.injectedWordCount === 1 ? '' : 's'
          } across ${injected.injectedPageCount} page${
            injected.injectedPageCount === 1 ? '' : 's'
          } (Tr 3, visually unchanged). Press Ctrl+F to search or Undo OCR before export.`
        );
      } catch (err) {
        if (err instanceof OcrCancelledError) {
          setNotice('OCR cancelled — document unchanged.');
        } else {
          setError(err instanceof Error ? err.message : 'Offline OCR failed.');
        }
      } finally {
        setIsOcrRunning(false);
        setOcrProgress(null);
      }
    },
    [activePageIndex, baseMeta, isOcrRunning, jumpToPage, loadBuffer, persistAnnotations]
  );

  const undoLastOcr = useCallback(async () => {
    const prevBytes = ocrUndoBytesRef.current;
    const prevName = ocrUndoNameRef.current;
    if (!prevBytes || !prevName) return;
    const copy = new Uint8Array(prevBytes.byteLength);
    copy.set(prevBytes);
    ocrUndoBytesRef.current = null;
    ocrUndoNameRef.current = null;
    setCanUndoOcr(false);
    await loadBuffer(prevName, copy.buffer);
    setNotice('Reverted OCR text layer — restored original working copy.');
  }, [loadBuffer]);

  const mergeWithFiles = useCallback(
    async (files: File[]) => {
      if (!baseMeta || files.length === 0) return;
      setError(null);
      setNotice(null);
      setIsExporting(true);
      try {
        const workingBytes = await opfsSession.readWorkingCopy();
        if (!workingBytes) throw new Error('Working copy missing. Reopen the PDF first.');
        const currentMat = await materializeSessionPdf(workingBytes, sessionRef.current.pages);
        const inputs = [{ name: baseMeta.fileName, bytes: currentMat }];
        for (const f of files) {
          inputs.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
        }
        const merged = await mergePdfDocuments(inputs);
        const buf = new Uint8Array(merged.bytes.byteLength);
        buf.set(merged.bytes);
        const mergedName = baseMeta.fileName.replace(/\.pdf$/i, '') + '-merged.pdf';
        await loadBuffer(mergedName, buf.buffer);
        setToolsOpen(false);
        setNotice(`Merged ${files.length} PDF${files.length === 1 ? '' : 's'} (${merged.pageCount} total pages).`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to merge PDFs.');
      } finally {
        setIsExporting(false);
      }
    },
    [baseMeta, loadBuffer]
  );

  const splitDocumentByRange = useCallback(
    async (rangeSpec: string) => {
      if (!baseMeta) return;
      setError(null);
      setNotice(null);
      setIsExporting(true);
      try {
        const indices = parsePageRanges(rangeSpec, sessionRef.current.pages.length);
        const workingBytes = await opfsSession.readWorkingCopy();
        if (!workingBytes) throw new Error('Working copy missing. Reopen the PDF first.');
        const currentMat = await materializeSessionPdf(workingBytes, sessionRef.current.pages);
        const splitBytes = await splitPdfByIndices(currentMat, indices);
        const suggested = baseMeta.fileName.replace(/\.pdf$/i, '') + `-pages-${indices.length}.pdf`;
        const res = await saveExportedPdf(splitBytes, suggested);
        if (res !== 'cancelled') {
          setNotice(`Exported split PDF with ${indices.length} page${indices.length === 1 ? '' : 's'}.`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to split PDF.');
      } finally {
        setIsExporting(false);
      }
    },
    [baseMeta]
  );

  const compressDocument = useCallback(
    async (options?: CompressOptions) => {
      if (!baseMeta) return;
      setError(null);
      setNotice(null);
      setIsExporting(true);
      try {
        const workingBytes = await opfsSession.readWorkingCopy();
        if (!workingBytes) throw new Error('Working copy missing. Reopen the PDF first.');
        const currentMat = await materializeSessionPdf(workingBytes, sessionRef.current.pages);
        const report = await compressPdf(currentMat, options);
        const copy = new Uint8Array(report.bytes.byteLength);
        copy.set(report.bytes);
        await loadBuffer(baseMeta.fileName.replace(/\.pdf$/i, '') + '-compressed.pdf', copy.buffer);
        setNotice(report.note);
        setToolsOpen(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to compress PDF.');
      } finally {
        setIsExporting(false);
      }
    },
    [baseMeta, loadBuffer]
  );

  const exportPageAsImage = useCallback(
    async (pageIndex: number, format: 'png' | 'jpeg', scale: 1 | 2 | 3 = 2) => {
      const entry = sessionRef.current.pages[pageIndex];
      if (!baseMeta || !entry) return;
      setError(null);
      setNotice(null);
      setIsExporting(true);
      try {
        const display = getDisplayPageSizePt({
          widthPt: entry.baseWidthPt,
          heightPt: entry.baseHeightPt,
          rotation: entry.rotationDelta,
        });
        const targetW = Math.min(4096, Math.max(100, Math.round(computePageDimensions({
          zoom: scale,
          dpr: 1,
          pageWidthPt: entry.baseWidthPt,
          pageHeightPt: entry.baseHeightPt,
          rotation: entry.rotationDelta,
        }).pixelWidth)));
        const targetH = Math.min(4096, Math.max(100, Math.round(computePageDimensions({
          zoom: scale,
          dpr: 1,
          pageWidthPt: entry.baseWidthPt,
          pageHeightPt: entry.baseHeightPt,
          rotation: entry.rotationDelta,
        }).pixelHeight)));
        void display;
        const bitmap = await clientRef.current!.renderPageSnapshot(
          entry.sourceIndex,
          targetW,
          targetH,
          entry.rotationDelta
        );
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          bitmap.close();
          throw new Error('Could not initialize image export canvas.');
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();

        const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
        const ext = format === 'png' ? '.png' : '.jpg';
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Image encoding failed.'))),
            mimeType,
            format === 'jpeg' ? 0.9 : undefined
          );
        });
        const base = baseMeta.fileName.replace(/\.pdf$/i, '');
        const res = await saveExportedBlob(
          blob,
          `${base}-p${pageIndex + 1}${ext}`,
          format === 'png' ? 'PNG Image' : 'JPEG Image',
          mimeType,
          ext
        );
        if (res !== 'cancelled') {
          setNotice(`Exported page ${pageIndex + 1} as ${format.toUpperCase()} (${canvas.width}×${canvas.height} px).`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to export page image.');
      } finally {
        setIsExporting(false);
      }
    },
    [baseMeta]
  );

  const copyPageText = useCallback(async (pageIndex: number) => {
    const entry = sessionRef.current.pages[pageIndex];
    if (!entry) return;
    try {
      const text = await clientRef.current!.extractPageText(entry.sourceIndex);
      if (!text.trim()) {
        setNotice(`Page ${pageIndex + 1} contains no extractable text. Run offline OCR first.`);
        return;
      }
      await navigator.clipboard.writeText(text);
      setNotice(`Copied text from page ${pageIndex + 1} (${text.length} chars) to clipboard.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy page text.');
    }
  }, []);

  const stagedRedactionCount = useMemo(
    () => session.annotations.filter((a) => a.kind === 'redact').length,
    [session.annotations]
  );

  const value = useMemo<ViewerContextValue>(
    () => ({
      client: clientRef.current!,
      pageCache: pageCacheRef.current!,
      thumbCache: thumbCacheRef.current!,
      docId,
      docKey,
      document: derivedDocument,
      isLoading,
      loadingLabel,
      isExporting,
      error,
      redactionFailure,
      notice,
      storageBackend,
      zoom,
      fitMode,
      activePageIndex,
      sidebarOpen,
      sidebarTab,
      darkMode,
      cursorCoords,
      jumpRequest,
      toolMode,
      activeColor,
      annotations: session.annotations,
      selectedAnnotationId,
      storageWarning,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      undoLabel: history.past.length > 0 ? history.past[history.past.length - 1].label : null,
      redoLabel: history.future.length > 0 ? history.future[0].label : null,
      stagedRedactionCount,
      openFile,
      openFixture,
      closeDocument,
      clearError: () => setError(null),
      clearRedactionFailure: () => setRedactionFailure(null),
      clearNotice: () => setNotice(null),
      setZoom,
      zoomIn,
      zoomOut,
      setFitMode: (mode: FitMode) => setFitModeState(mode),
      setActivePageIndex,
      jumpToPage,
      toggleSidebar: () => setSidebarOpen((p) => !p),
      setSidebarOpen,
      setSidebarTab,
      toggleDarkMode: () => setDarkMode((p) => !p),
      setCursorCoords,
      setToolMode,
      setActiveColor,
      selectAnnotation: setSelectedAnnotationId,
      addAnnotation,
      updateAnnotation,
      deleteAnnotation,
      clearPageAnnotations,
      rotatePage,
      deletePage,
      reorderPage,
      undo,
      redo,
      exportDocument,
      applyRedactionsAndReload,
      isOcrRunning,
      ocrProgress,
      canUndoOcr,
      runOcr,
      cancelOcr,
      undoLastOcr,
      searchOpen,
      searchQuery,
      searchMatches,
      activeMatchIndex,
      setSearchOpen,
      runSearch,
      stepSearchMatch,
      clearSearch,
      toolsOpen,
      setToolsOpen,
      mergeWithFiles,
      splitDocumentByRange,
      compressDocument,
      exportPageAsImage,
      copyPageText,
    }),
    [
      activeColor,
      activeMatchIndex,
      activePageIndex,
      addAnnotation,
      applyRedactionsAndReload,
      canUndoOcr,
      cancelOcr,
      clearPageAnnotations,
      clearSearch,
      closeDocument,
      compressDocument,
      copyPageText,
      cursorCoords,
      darkMode,
      deleteAnnotation,
      deletePage,
      derivedDocument,
      docId,
      docKey,
      error,
      exportDocument,
      exportPageAsImage,
      fitMode,
      history.future,
      history.past,
      isExporting,
      isLoading,
      isOcrRunning,
      jumpRequest,
      jumpToPage,
      loadingLabel,
      mergeWithFiles,
      notice,
      ocrProgress,
      openFile,
      openFixture,
      redactionFailure,
      redo,
      reorderPage,
      rotatePage,
      runOcr,
      runSearch,
      searchMatches,
      searchOpen,
      searchQuery,
      selectedAnnotationId,
      session.annotations,
      setToolMode,
      setZoom,
      sidebarOpen,
      sidebarTab,
      splitDocumentByRange,
      stagedRedactionCount,
      stepSearchMatch,
      storageBackend,
      storageWarning,
      toolMode,
      toolsOpen,
      undo,
      undoLastOcr,
      updateAnnotation,
      zoom,
      zoomIn,
      zoomOut,
    ]
  );

  return <ViewerContext.Provider value={value}>{children}</ViewerContext.Provider>;
}

export function useViewer(): ViewerContextValue {
  const ctx = useContext(ViewerContext);
  if (!ctx) throw new Error('useViewer must be used within a ViewerProvider');
  return ctx;
}
