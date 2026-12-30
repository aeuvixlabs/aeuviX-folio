import { useEffect, useMemo, useRef, useState } from 'react';
import { computeFitPageZoom, computeFitWidthZoom } from '@/src/coords';
import { useViewer } from '@/src/state/viewerStore';
import { PageCanvas } from './PageCanvas';
import { computeDocumentLayout, computeVisibleRange } from './virtualizer';

export function PdfViewport() {
  const {
    document: doc,
    zoom,
    fitMode,
    setZoom,
    setActivePageIndex,
    jumpRequest,
    openFile,
    toolMode,
    selectAnnotation,
  } = useViewer();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 720 });
  const [scrollTop, setScrollTop] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const scrollRafRef = useRef<number | null>(null);
  const lastActiveRef = useRef(0);

  // Track container dimensions for fit modes and accurate windowing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      setViewportSize({
        width: el.clientWidth,
        height: el.clientHeight,
      });
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Recompute zoom automatically when fit-width or fit-page mode is active
  useEffect(() => {
    if (!doc || fitMode === 'custom') return;
    const firstPage = doc.pages[0];
    if (!firstPage) return;

    if (fitMode === 'fit-width') {
      const next = computeFitWidthZoom(firstPage, viewportSize.width, 64);
      if (Math.abs(next - zoom) > 0.005) {
        setZoom(next, 'fit-width');
      }
    } else if (fitMode === 'fit-page') {
      const next = computeFitPageZoom(firstPage, viewportSize.width, viewportSize.height, 64);
      if (Math.abs(next - zoom) > 0.005) {
        setZoom(next, 'fit-page');
      }
    }
  }, [doc, fitMode, setZoom, viewportSize.height, viewportSize.width, zoom]);

  const layout = useMemo(() => {
    if (!doc) return { slots: [], totalHeight: 0, maxWidth: 0 };
    return computeDocumentLayout(doc.pages, zoom);
  }, [doc, zoom]);

  // Visible pages + exactly 1 buffer page above and below
  const visibleRange = useMemo(
    () => computeVisibleRange(layout, scrollTop, viewportSize.height, 1),
    [layout, scrollTop, viewportSize.height]
  );

  // Keep viewer store's active page index synchronized without thrashing on sub-pixel scrolls
  useEffect(() => {
    if (visibleRange.activePageIndex !== lastActiveRef.current) {
      lastActiveRef.current = visibleRange.activePageIndex;
      setActivePageIndex(visibleRange.activePageIndex);
    }
  }, [setActivePageIndex, visibleRange.activePageIndex]);

  // Execute explicit jump-to-page requests from toolbar or thumbnail sidebar
  useEffect(() => {
    if (!jumpRequest || !containerRef.current || !doc) return;
    const slot = layout.slots[jumpRequest.pageIndex];
    if (!slot) return;
    const targetTop = Math.max(0, slot.top - 24);
    containerRef.current.scrollTo({ top: targetTop, behavior: 'auto' });
    setScrollTop(targetTop);
    lastActiveRef.current = jumpRequest.pageIndex;
  }, [doc, jumpRequest, layout.slots]);

  // Support Ctrl/Cmd + mouse wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      setZoom(zoom * factor, 'custom');
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [setZoom, zoom]);

  // Clean up any pending rAF on unmount
  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const nextTop = event.currentTarget.scrollTop;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(nextTop);
    });
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void openFile(file);
    }
  };

  if (!doc) return null;

  const renderedSlots =
    visibleRange.renderEnd >= visibleRange.renderStart
      ? layout.slots.slice(visibleRange.renderStart, visibleRange.renderEnd + 1)
      : [];

  const innerMinWidth = Math.max(viewportSize.width, layout.maxWidth + 48);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => {
        if (toolMode === 'select') selectAnnotation(null);
      }}
      role="document"
      aria-label={doc.fileName}
      className="relative flex-1 overflow-auto bg-[#E9EDF1] dark:bg-[#11151B] select-none focus:outline-none"
      style={{ willChange: 'scroll-position' }}
    >
      <div
        className="relative mx-auto"
        style={{
          height: layout.totalHeight,
          minWidth: innerMinWidth,
        }}
      >
        {renderedSlots.map((slot) => {
          const page = doc.pages[slot.index];
          const isVisible =
            slot.index >= visibleRange.firstVisible && slot.index <= visibleRange.lastVisible;
          return (
            <PageCanvas
              key={`${doc.fileName}-${slot.index}`}
              page={page}
              top={slot.top}
              cssWidth={slot.cssWidth}
              cssHeight={slot.cssHeight}
              zoom={zoom}
              priority={isVisible ? 'visible' : 'buffer'}
            />
          );
        })}
      </div>

      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-slate-900/25 dark:bg-black/45 backdrop-blur-[2px]">
          <div className="rounded-xl bg-white dark:bg-slate-900 px-8 py-6 shadow-xl ring-1 ring-blue-600/40 text-center">
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Drop PDF to replace current document
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Rendered locally with PDFium WebAssembly
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
