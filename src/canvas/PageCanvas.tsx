import { memo, useEffect, useRef, useState } from 'react';
import { canvasCssToPdfPoint, computeSafeRenderSize } from '@/src/coords';
import { RenderCancelledError } from '@/src/pdf/pdfClient';
import { makePageCacheKey } from '@/src/pdf/renderScheduler';
import type { PdfPageMeta, RenderPriority } from '@/src/pdf/types';
import { useViewer } from '@/src/state/viewerStore';

import { AnnotationLayer } from './AnnotationLayer';

interface PageCanvasProps {
  page: PdfPageMeta;
  top: number;
  cssWidth: number;
  cssHeight: number;
  zoom: number;
  priority: RenderPriority;
}

export const PageCanvas = memo(function PageCanvas({
  page,
  top,
  cssWidth,
  cssHeight,
  zoom,
  priority,
}: PageCanvasProps) {
  const { client, pageCache, docId, setCursorCoords } = useViewer();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);

  const sourcePageIndex = page.sourceIndex ?? page.index;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const renderSize = computeSafeRenderSize(page, zoom, dpr);
  const cacheKey = makePageCacheKey(
    docId,
    sourcePageIndex,
    renderSize.width,
    renderSize.height,
    'page',
    page.rotation
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const paintBitmap = (bitmap: ImageBitmap) => {
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
      setRendered(true);
    };

    const cached = pageCache.get(cacheKey);
    if (cached) {
      paintBitmap(cached);
      return;
    }

    setRendered(false);
    const { promise, cancel } = client.renderPage({
      pageIndex: sourcePageIndex,
      width: renderSize.width,
      height: renderSize.height,
      rotation: page.rotation,
      priority,
      cacheKey,
    });

    let active = true;
    promise
      .then((result) => {
        pageCache.set(result.cacheKey, result.bitmap);
        if (active) {
          paintBitmap(result.bitmap);
        }
      })
      .catch((err) => {
        if (err instanceof RenderCancelledError) return;
        if (active) {
          setRendered(false);
        }
      });

    return () => {
      active = false;
      cancel();
    };
  }, [cacheKey, client, page.rotation, pageCache, priority, renderSize.height, renderSize.width, sourcePageIndex]);

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const cssX = event.clientX - rect.left;
    const cssY = event.clientY - rect.top;
    const pdfPt = canvasCssToPdfPoint(
      { x: cssX, y: cssY },
      {
        zoom,
        dpr: 1,
        pageWidthPt: page.widthPt,
        pageHeightPt: page.heightPt,
        rotation: page.rotation,
      }
    );
    setCursorCoords({
      pageIndex: page.index,
      pdfX: pdfPt.x,
      pdfY: pdfPt.y,
      cssX,
      cssY,
    });
  };

  const handlePointerLeave = () => {
    setCursorCoords(null);
  };

  return (
    <div
      data-page-index={page.index}
      className="absolute left-1/2 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.09),0_10px_28px_-12px_rgba(15,23,42,0.16)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),0_14px_32px_-12px_rgba(0,0,0,0.65)] ring-1 ring-slate-900/5 dark:ring-white/10"
      style={{
        top,
        width: cssWidth,
        height: cssHeight,
        transform: 'translateX(-50%)',
      }}
    >
      {!rendered && (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex flex-col justify-between p-8 bg-white"
        >
          <div className="space-y-3 animate-pulse">
            <div className="h-3 w-1/3 rounded bg-slate-200/80" />
            <div className="h-6 w-2/5 rounded bg-slate-200/65" />
            <div className="h-2.5 w-full rounded bg-slate-100" />
            <div className="h-2.5 w-11/12 rounded bg-slate-100" />
          </div>
          <div className="flex items-center justify-end font-mono tabular-nums text-[11px] text-slate-400">
            Page {page.index + 1}
          </div>
        </div>
      )}
      <canvas
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={`block w-full h-full cursor-crosshair transition-opacity duration-150 ${
          rendered ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <AnnotationLayer page={page} cssWidth={cssWidth} cssHeight={cssHeight} zoom={zoom} />
    </div>
  );
});
