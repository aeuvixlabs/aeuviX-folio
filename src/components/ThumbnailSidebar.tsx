import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Highlighter,
  MessageSquare,
  MessageSquareQuote,
  PenTool,
  RotateCw,
  ShieldAlert,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react';
import {
  ANNOTATION_PALETTE,
  getAnnotationLabel,
  getAnnotationText,
  type Annotation,
} from '@/src/annotations/types';
import { computePageDimensions, computeThumbnailZoom, clampRenderDpr } from '@/src/coords';
import { RenderCancelledError } from '@/src/pdf/pdfClient';
import { makePageCacheKey } from '@/src/pdf/renderScheduler';
import type { PdfPageMeta } from '@/src/pdf/types';
import { useViewer } from '@/src/state/viewerStore';

const THUMB_WIDTH_PX = 148;
const THUMB_LABEL_HEIGHT_PX = 36;
const THUMB_ITEM_GAP_PX = 14;
const SIDEBAR_PADDING_Y_PX = 14;

interface ThumbSlot {
  index: number;
  sourceIndex: number;
  rotation: PdfPageMeta['rotation'];
  top: number;
  bottom: number;
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
}

function AnnotationTypeIcon({ kind }: { kind: Annotation['kind'] }) {
  switch (kind) {
    case 'highlight':
      return <Highlighter className="w-3 h-3 shrink-0" />;
    case 'underline':
      return <Underline className="w-3 h-3 shrink-0" />;
    case 'strikethrough':
      return <Strikethrough className="w-3 h-3 shrink-0" />;
    case 'ink':
      return <PenTool className="w-3 h-3 shrink-0" />;
    case 'note':
      return <MessageSquare className="w-3 h-3 shrink-0" />;
    case 'callout':
      return <MessageSquareQuote className="w-3 h-3 shrink-0" />;
    case 'redact':
      return <ShieldAlert className="w-3 h-3 shrink-0 text-rose-600 dark:text-rose-400" />;
  }
}

const ThumbnailItem = memo(function ThumbnailItem({
  slot,
  active,
  totalPages,
  annotationCount,
  onSelect,
  onRotate,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  slot: ThumbSlot;
  active: boolean;
  totalPages: number;
  annotationCount: number;
  onSelect: (index: number) => void;
  onRotate: (index: number) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onDelete: (index: number) => void;
}) {
  const { client, thumbCache, docId } = useViewer();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);

  const cacheKey = makePageCacheKey(
    docId,
    slot.sourceIndex,
    slot.pixelWidth,
    slot.pixelHeight,
    'thumb',
    slot.rotation
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const paint = (bitmap: ImageBitmap) => {
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
      setRendered(true);
    };

    const cached = thumbCache.get(cacheKey);
    if (cached) {
      paint(cached);
      return;
    }

    setRendered(false);
    const { promise, cancel } = client.renderPage({
      pageIndex: slot.sourceIndex,
      width: slot.pixelWidth,
      height: slot.pixelHeight,
      rotation: slot.rotation,
      priority: 'thumbnail',
      cacheKey,
    });

    let mounted = true;
    promise
      .then((res) => {
        thumbCache.set(res.cacheKey, res.bitmap);
        if (mounted) paint(res.bitmap);
      })
      .catch((err) => {
        if (err instanceof RenderCancelledError) return;
        if (mounted) setRendered(false);
      });

    return () => {
      mounted = false;
      cancel();
    };
  }, [cacheKey, client, slot.pixelHeight, slot.pixelWidth, slot.rotation, slot.sourceIndex, thumbCache]);

  return (
    <div
      style={{ top: slot.top, width: slot.cssWidth + 16 }}
      className="group absolute left-1/2 -translate-x-1/2 flex flex-col items-center"
    >
      <button
        type="button"
        onClick={() => onSelect(slot.index)}
        aria-label={`Go to page ${slot.index + 1}`}
        aria-current={active ? 'page' : undefined}
        style={{ width: slot.cssWidth, height: slot.cssHeight }}
        className={`relative bg-white overflow-hidden transition-shadow duration-150 focus:outline-none ${
          active
            ? 'ring-2 ring-blue-600 shadow-md'
            : 'ring-1 ring-slate-200 dark:ring-slate-700 group-hover:ring-slate-400 dark:group-hover:ring-slate-500 shadow-sm'
        }`}
      >
        {!rendered && (
          <div aria-hidden="true" className="absolute inset-0 bg-slate-100 animate-pulse" />
        )}
        <canvas
          ref={canvasRef}
          className={`block w-full h-full transition-opacity duration-150 ${
            rendered ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </button>

      <div className="mt-1.5 w-full flex items-center justify-between gap-1 px-1">
        <span
          className={`text-[11px] font-mono tabular-nums leading-none ${
            active
              ? 'text-blue-700 dark:text-blue-400 font-medium'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {slot.index + 1}
          {slot.rotation !== 0 && ` · ${slot.rotation}°`}
          {annotationCount > 0 && ` · ${annotationCount}`}
        </span>

        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            title="Rotate 90° clockwise"
            aria-label={`Rotate page ${slot.index + 1}`}
            onClick={() => onRotate(slot.index)}
            className="p-0.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCw className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Move page up"
            aria-label={`Move page ${slot.index + 1} up`}
            disabled={slot.index === 0}
            onClick={() => onMoveUp(slot.index)}
            className="p-0.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/80 disabled:opacity-25 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Move page down"
            aria-label={`Move page ${slot.index + 1} down`}
            disabled={slot.index >= totalPages - 1}
            onClick={() => onMoveDown(slot.index)}
            className="p-0.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/80 disabled:opacity-25 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Delete page"
            aria-label={`Delete page ${slot.index + 1}`}
            disabled={totalPages <= 1}
            onClick={() => onDelete(slot.index)}
            className="p-0.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 disabled:opacity-25 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-red-950/40"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
});

export function ThumbnailSidebar() {
  const {
    document: doc,
    sidebarOpen,
    sidebarTab,
    setSidebarTab,
    activePageIndex,
    jumpToPage,
    rotatePage,
    reorderPage,
    deletePage,
    annotations,
    selectedAnnotationId,
    selectAnnotation,
    deleteAnnotation,
  } = useViewer();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(720);
  const rafRef = useRef<number | null>(null);

  const dpr = typeof window !== 'undefined' ? clampRenderDpr(window.devicePixelRatio || 1) : 1;

  const { slots, totalHeight } = useMemo<{ slots: ThumbSlot[]; totalHeight: number }>(() => {
    if (!doc) return { slots: [], totalHeight: 0 };
    const result: ThumbSlot[] = new Array(doc.pages.length);
    let y = SIDEBAR_PADDING_Y_PX;
    for (let i = 0; i < doc.pages.length; i++) {
      const page: PdfPageMeta = doc.pages[i];
      const thumbZoom = computeThumbnailZoom(page, THUMB_WIDTH_PX);
      const dims = computePageDimensions({
        zoom: thumbZoom,
        dpr,
        pageWidthPt: page.widthPt,
        pageHeightPt: page.heightPt,
        rotation: page.rotation,
      });
      const itemHeight = dims.cssHeight + THUMB_LABEL_HEIGHT_PX;
      result[i] = {
        index: i,
        sourceIndex: page.sourceIndex ?? i,
        rotation: page.rotation,
        top: y,
        bottom: y + itemHeight,
        cssWidth: dims.cssWidth,
        cssHeight: dims.cssHeight,
        pixelWidth: dims.pixelWidth,
        pixelHeight: dims.pixelHeight,
      };
      y += itemHeight + THUMB_ITEM_GAP_PX;
    }
    return {
      slots: result,
      totalHeight: doc.pages.length === 0 ? 0 : y - THUMB_ITEM_GAP_PX + SIDEBAR_PADDING_Y_PX,
    };
  }, [doc, dpr]);

  const countsByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of annotations) {
      map.set(item.pageIndex, (map.get(item.pageIndex) ?? 0) + 1);
    }
    return map;
  }, [annotations]);

  const sortedAnnotations = useMemo(() => {
    return [...annotations].sort((a, b) => a.pageIndex - b.pageIndex || a.createdAt - b.createdAt);
  }, [annotations]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || sidebarTab !== 'pages') return;
    const measure = () => setContainerHeight(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sidebarOpen, sidebarTab, doc]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !sidebarOpen || sidebarTab !== 'pages') return;
    const slot = slots[activePageIndex];
    if (!slot) return;
    if (slot.top < el.scrollTop + 8) {
      el.scrollTo({ top: Math.max(0, slot.top - 16), behavior: 'smooth' });
    } else if (slot.bottom > el.scrollTop + el.clientHeight - 8) {
      el.scrollTo({ top: slot.bottom - el.clientHeight + 16, behavior: 'smooth' });
    }
  }, [activePageIndex, sidebarOpen, sidebarTab, slots]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  if (!doc || !sidebarOpen) return null;

  const viewTop = Math.max(0, scrollTop);
  const viewBottom = viewTop + containerHeight;
  let first = 0;
  while (first < slots.length && slots[first].bottom < viewTop) first++;
  let last = first;
  while (last < slots.length && slots[last].top < viewBottom) last++;
  const start = Math.max(0, first - 2);
  const end = Math.min(slots.length - 1, last + 2);
  const visibleSlots = slots.slice(start, end + 1);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const next = event.currentTarget.scrollTop;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop(next);
    });
  };

  return (
    <aside
      aria-label="Pages and annotations"
      className="hidden sm:flex w-[236px] shrink-0 flex-col bg-[#F6F8FA] dark:bg-[#141820] border-r border-slate-200 dark:border-slate-800"
    >
      <div className="p-2 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800/90">
          <button
            type="button"
            onClick={() => setSidebarTab('pages')}
            className={`h-7 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap ${
              sidebarTab === 'pages'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1F2530] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Pages <span className="font-mono tabular-nums text-[10px] opacity-65">{doc.pageCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('annotations')}
            className={`h-7 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap ${
              sidebarTab === 'annotations'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1F2530] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Notes <span className="font-mono tabular-nums text-[10px] opacity-65">{annotations.length}</span>
          </button>
        </div>
      </div>

      {sidebarTab === 'pages' ? (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="relative flex-1 overflow-y-auto overflow-x-hidden"
        >
          <div className="relative w-full" style={{ height: totalHeight }}>
            {visibleSlots.map((slot) => (
              <ThumbnailItem
                key={`${doc.fileName}-thumb-${slot.sourceIndex}-${slot.index}`}
                slot={slot}
                active={slot.index === activePageIndex}
                totalPages={doc.pageCount}
                annotationCount={countsByPage.get(slot.index) ?? 0}
                onSelect={jumpToPage}
                onRotate={(idx) => rotatePage(idx, 90)}
                onMoveUp={(idx) => reorderPage(idx, idx - 1)}
                onMoveDown={(idx) => reorderPage(idx, idx + 1)}
                onDelete={(idx) => deletePage(idx)}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
          {sortedAnnotations.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                No annotations yet
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Choose a markup or redaction tool above. Everything stays local on your device.
              </p>
            </div>
          ) : (
            sortedAnnotations.map((item) => {
              const palette = ANNOTATION_PALETTE[item.color];
              const isSelected = item.id === selectedAnnotationId;
              const body = getAnnotationText(item).trim();
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    jumpToPage(item.pageIndex);
                    selectAnnotation(item.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      jumpToPage(item.pageIndex);
                      selectAnnotation(item.id);
                    }
                  }}
                  className={`group px-3.5 py-2.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/30'
                      : 'hover:bg-white dark:hover:bg-[#191E28]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                      {item.kind !== 'redact' && (
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full shrink-0 ${palette.swatchClass}`}
                        />
                      )}
                      <AnnotationTypeIcon kind={item.kind} />
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        p.{item.pageIndex + 1} · {getAnnotationLabel(item.kind)}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete annotation"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteAnnotation(item.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="mt-1 text-xs leading-snug text-slate-800 dark:text-slate-200 line-clamp-2">
                    {body ||
                      (item.kind === 'redact'
                        ? 'Staged destructive redaction'
                        : getAnnotationLabel(item.kind))}
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
}
