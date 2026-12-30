import React, { useEffect, useMemo, useRef, useState } from 'react';
import Konva from 'konva';
import { Trash2, X } from 'lucide-react';
import {
  ANNOTATION_COLORS,
  ANNOTATION_PALETTE,
  getAnnotationLabel,
  getAnnotationText,
  type Annotation,
  type AnnotationColor,
  type CalloutAnnotation,
  type HighlightAnnotation,
  type InkAnnotation,
  type NoteAnnotation,
  type RedactAnnotation,
  type StrikethroughAnnotation,
  type UnderlineAnnotation,
} from '@/src/annotations/types';
import { createAnnotationId } from '@/src/annotations/storage';
import {
  canvasCssToPdfPoint,
  canvasCssToPdfRect,
  pdfPointToCanvasCss,
  pdfRectToCanvasCss,
  type CanvasRect,
  type PdfPoint,
  type PdfRect,
} from '@/src/coords';
import type { PdfPageMeta } from '@/src/pdf/types';
import { useViewer } from '@/src/state/viewerStore';

interface AnnotationLayerProps {
  page: PdfPageMeta;
  cssWidth: number;
  cssHeight: number;
  zoom: number;
}

const MIN_RECT_PT = 4;
const POPOVER_WIDTH_PX = 252;
const POPOVER_HEIGHT_EST_PX = 188;

function clampPopover(
  anchorX: number,
  anchorY: number,
  anchorHeight: number,
  containerWidth: number,
  containerHeight: number
): { left: number; top: number } {
  const margin = 8;
  const maxLeft = Math.max(margin, containerWidth - POPOVER_WIDTH_PX - margin);
  const left = Math.min(maxLeft, Math.max(margin, anchorX));
  let top = anchorY + anchorHeight + 8;
  if (top + POPOVER_HEIGHT_EST_PX > containerHeight - margin) {
    top = Math.max(margin, anchorY - POPOVER_HEIGHT_EST_PX - 8);
  }
  return { left, top };
}

function makeDiagonalHatchPattern(strokeColor: string): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = 10;
  tile.height = 10;
  const ctx = tile.getContext('2d');
  if (ctx) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.lineTo(10, 0);
    ctx.stroke();
  }
  return tile;
}

export function AnnotationLayer({ page, cssWidth, cssHeight, zoom }: AnnotationLayerProps) {
  const {
    toolMode,
    activeColor,
    annotations,
    selectedAnnotationId,
    selectAnnotation,
    addAnnotation,
    updateAnnotation,
    deleteAnnotation,
    setCursorCoords,
    searchMatches,
    activeMatchIndex,
  } = useViewer();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const layerRef = useRef<Konva.Layer | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hatchRef = useRef<HTMLCanvasElement | null>(null);

  const [draftRectPt, setDraftRectPt] = useState<PdfRect | null>(null);
  const [draftInkPt, setDraftInkPt] = useState<PdfPoint[] | null>(null);
  const drawStartCssRef = useRef<{ x: number; y: number } | null>(null);
  const inkPointsRef = useRef<PdfPoint[]>([]);
  const draggingItemRef = useRef<{ id: string; moved: boolean } | null>(null);

  const transform = useMemo(
    () => ({
      zoom,
      dpr: 1,
      pageWidthPt: page.widthPt,
      pageHeightPt: page.heightPt,
      rotation: page.rotation,
    }),
    [page.heightPt, page.rotation, page.widthPt, zoom]
  );

  const pageAnnotations = useMemo(
    () => annotations.filter((item) => item.pageIndex === page.index),
    [annotations, page.index]
  );

  const selectedAnnotation = useMemo<Annotation | null>(
    () => pageAnnotations.find((item) => item.id === selectedAnnotationId) ?? null,
    [pageAnnotations, selectedAnnotationId]
  );

  const selectedText = selectedAnnotation ? getAnnotationText(selectedAnnotation) : null;

  useEffect(() => {
    if (
      selectedAnnotation &&
      (selectedAnnotation.kind === 'note' || selectedAnnotation.kind === 'callout') &&
      selectedText === ''
    ) {
      textareaRef.current?.focus();
    }
  }, [selectedAnnotation?.id, selectedAnnotation?.kind, selectedText]);

  // Initialize Konva Stage + Layer once per mounted page
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const stage = new Konva.Stage({
      container: el,
      width: cssWidth,
      height: cssHeight,
    });
    const layer = new Konva.Layer();
    stage.add(layer);
    stageRef.current = stage;
    layerRef.current = layer;
    hatchRef.current = makeDiagonalHatchPattern('rgba(190, 18, 60, 0.28)');

    return () => {
      stage.destroy();
      stageRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // Keep Konva stage dimensions synced with CSS page size on zoom/rotate
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.width(cssWidth);
    stage.height(cssHeight);
    stage.batchDraw();
  }, [cssWidth, cssHeight]);

  // Draw EVERY annotation & draft preview directly onto Konva <canvas> (never DOM)
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    layer.destroyChildren();

    const activePalette = ANNOTATION_PALETTE[activeColor];
    const isInteractiveSelect = toolMode === 'select';

    // Draw Ctrl+F PDFium text search matches strictly on Konva <canvas> (never DOM)
    for (let mi = 0; mi < searchMatches.length; mi++) {
      const match = searchMatches[mi];
      if (match.pageIndex !== page.index) continue;
      const isCurrent = mi === activeMatchIndex;
      for (const pdfRect of match.rects) {
        const box = pdfRectToCanvasCss(pdfRect, transform);
        layer.add(
          new Konva.Rect({
            x: box.x - 1,
            y: box.y - 1,
            width: Math.max(4, box.width + 2),
            height: Math.max(4, box.height + 2),
            fill: isCurrent ? 'rgba(249, 115, 22, 0.36)' : 'rgba(250, 204, 21, 0.30)',
            stroke: isCurrent ? '#EA580C' : '#CA8A04',
            strokeWidth: isCurrent ? 1.5 : 0.75,
            cornerRadius: 2,
            listening: false,
            globalCompositeOperation: 'multiply',
          })
        );
      }
    }

    for (const item of pageAnnotations) {
      const palette = ANNOTATION_PALETTE[item.color];
      const isSelected = item.id === selectedAnnotationId;

      if (item.kind === 'highlight') {
        const box = pdfRectToCanvasCss((item as HighlightAnnotation).rect, transform);
        const rect = new Konva.Rect({
          x: box.x,
          y: box.y,
          width: Math.max(4, box.width),
          height: Math.max(4, box.height),
          fill: palette.fillHex,
          cornerRadius: 2,
          stroke: isSelected ? palette.strokeHex : undefined,
          strokeWidth: isSelected ? 1.75 : 0,
          globalCompositeOperation: 'multiply',
        });
        rect.on('click tap', (e) => {
          e.cancelBubble = true;
          selectAnnotation(item.id);
        });
        layer.add(rect);
      } else if (item.kind === 'underline') {
        const box = pdfRectToCanvasCss((item as UnderlineAnnotation).rect, transform);
        const y = box.y + box.height;
        const group = new Konva.Group();
        group.add(
          new Konva.Rect({
            x: box.x,
            y: Math.min(box.y, y - 6),
            width: Math.max(4, box.width),
            height: Math.max(10, box.height),
            fill: 'rgba(0,0,0,0.001)',
            stroke: isSelected ? palette.strokeHex : undefined,
            dash: isSelected ? [4, 3] : undefined,
            strokeWidth: isSelected ? 1 : 0,
          })
        );
        group.add(
          new Konva.Line({
            points: [box.x, y, box.x + Math.max(4, box.width), y],
            stroke: palette.strokeHex,
            strokeWidth: Math.max(1.75, 1.5 * zoom),
            lineCap: 'round',
          })
        );
        group.on('click tap', (e) => {
          e.cancelBubble = true;
          selectAnnotation(item.id);
        });
        layer.add(group);
      } else if (item.kind === 'strikethrough') {
        const box = pdfRectToCanvasCss((item as StrikethroughAnnotation).rect, transform);
        const midY = box.y + box.height / 2;
        const group = new Konva.Group();
        group.add(
          new Konva.Rect({
            x: box.x,
            y: Math.min(box.y, midY - 6),
            width: Math.max(4, box.width),
            height: Math.max(12, box.height),
            fill: 'rgba(0,0,0,0.001)',
            stroke: isSelected ? palette.strokeHex : undefined,
            dash: isSelected ? [4, 3] : undefined,
            strokeWidth: isSelected ? 1 : 0,
          })
        );
        group.add(
          new Konva.Line({
            points: [box.x, midY, box.x + Math.max(4, box.width), midY],
            stroke: palette.strokeHex,
            strokeWidth: Math.max(1.75, 1.5 * zoom),
            lineCap: 'round',
          })
        );
        group.on('click tap', (e) => {
          e.cancelBubble = true;
          selectAnnotation(item.id);
        });
        layer.add(group);
      } else if (item.kind === 'ink') {
        const ink = item as InkAnnotation;
        const pts: number[] = [];
        for (const p of ink.points) {
          const c = pdfPointToCanvasCss(p, transform);
          pts.push(c.x, c.y);
        }
        if (pts.length >= 4) {
          const line = new Konva.Line({
            points: pts,
            stroke: palette.strokeHex,
            strokeWidth: Math.max(1.5, ink.strokeWidthPt * zoom),
            lineCap: 'round',
            lineJoin: 'round',
            tension: 0.35,
            hitStrokeWidth: 12,
            shadowColor: isSelected ? palette.pinBg : undefined,
            shadowBlur: isSelected ? 6 : 0,
          });
          line.on('click tap', (e) => {
            e.cancelBubble = true;
            selectAnnotation(item.id);
          });
          layer.add(line);
        }
      } else if (item.kind === 'note') {
        const note = item as NoteAnnotation;
        const pos = pdfPointToCanvasCss(note.point, transform);
        const group = new Konva.Group({
          x: pos.x,
          y: pos.y,
          draggable: isInteractiveSelect,
        });
        if (isSelected) {
          group.add(
            new Konva.Circle({
              radius: 17,
              fill: palette.pinRing,
            })
          );
        }
        group.add(
          new Konva.Circle({
            radius: 13,
            fill: palette.pinBg,
            stroke: '#FFFFFF',
            strokeWidth: 1.75,
            shadowColor: 'rgba(15,23,42,0.28)',
            shadowBlur: 5,
            shadowOffsetY: 2,
          })
        );
        // Simple crisp note lines icon drawn in canvas
        group.add(
          new Konva.Line({
            points: [-5, -3.5, 5, -3.5],
            stroke: '#FFFFFF',
            strokeWidth: 1.6,
            lineCap: 'round',
          })
        );
        group.add(
          new Konva.Line({
            points: [-5, 0.5, 5, 0.5],
            stroke: '#FFFFFF',
            strokeWidth: 1.6,
            lineCap: 'round',
          })
        );
        group.add(
          new Konva.Line({
            points: [-5, 4.5, 1.5, 4.5],
            stroke: '#FFFFFF',
            strokeWidth: 1.6,
            lineCap: 'round',
          })
        );
        group.on('dragstart', (e) => {
          e.cancelBubble = true;
          draggingItemRef.current = { id: item.id, moved: true };
        });
        group.on('dragend', (e) => {
          e.cancelBubble = true;
          const nextPt = canvasCssToPdfPoint({ x: group.x(), y: group.y() }, transform);
          updateAnnotation(item.id, { point: nextPt });
          draggingItemRef.current = null;
        });
        group.on('click tap', (e) => {
          e.cancelBubble = true;
          selectAnnotation(item.id);
        });
        layer.add(group);
      } else if (item.kind === 'callout') {
        const callout = item as CalloutAnnotation;
        const anchorCss = pdfPointToCanvasCss(callout.anchor, transform);
        const boxCss = pdfPointToCanvasCss(callout.boxPoint, transform);
        const boxW = Math.min(200, Math.max(110, 148 * Math.min(1.25, zoom)));
        const displayLabel = callout.text.trim() || 'Callout';
        const lineCount = Math.max(1, Math.min(4, Math.ceil(displayLabel.length / 22)));
        const boxH = 16 + lineCount * 15;

        const arrow = new Konva.Arrow({
          points: [boxCss.x, boxCss.y + boxH / 2, anchorCss.x, anchorCss.y],
          pointerLength: 8,
          pointerWidth: 7,
          fill: palette.strokeHex,
          stroke: palette.strokeHex,
          strokeWidth: 1.75,
        });
        layer.add(arrow);

        const group = new Konva.Group({
          x: boxCss.x,
          y: boxCss.y,
          draggable: isInteractiveSelect,
        });
        group.add(
          new Konva.Rect({
            width: boxW,
            height: boxH,
            fill: '#FFFFFF',
            stroke: isSelected ? '#1D4ED8' : palette.strokeHex,
            strokeWidth: isSelected ? 2 : 1.35,
            cornerRadius: 4,
            shadowColor: 'rgba(15,23,42,0.16)',
            shadowBlur: 6,
            shadowOffsetY: 2,
          })
        );
        group.add(
          new Konva.Text({
            x: 8,
            y: 7,
            width: boxW - 16,
            height: boxH - 12,
            text: displayLabel,
            fontSize: 11.5,
            fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
            fill: '#0F172A',
            lineHeight: 1.25,
            wrap: 'word',
            ellipsis: true,
          })
        );
        group.on('dragmove', () => {
          arrow.points([group.x(), group.y() + boxH / 2, anchorCss.x, anchorCss.y]);
        });
        group.on('dragend', (e) => {
          e.cancelBubble = true;
          const nextBoxPt = canvasCssToPdfPoint({ x: group.x(), y: group.y() }, transform);
          updateAnnotation(item.id, { boxPoint: nextBoxPt });
        });
        group.on('click tap', (e) => {
          e.cancelBubble = true;
          selectAnnotation(item.id);
        });
        layer.add(group);
      } else if (item.kind === 'redact') {
        const box = pdfRectToCanvasCss((item as RedactAnnotation).rect, transform);
        const group = new Konva.Group();
        group.add(
          new Konva.Rect({
            x: box.x,
            y: box.y,
            width: Math.max(6, box.width),
            height: Math.max(6, box.height),
            fill: 'rgba(15, 23, 42, 0.14)',
            stroke: '#BE123C',
            strokeWidth: isSelected ? 2.25 : 1.5,
            dash: [5, 3],
            cornerRadius: 1,
          })
        );
        if (hatchRef.current) {
          group.add(
            new Konva.Rect({
              x: box.x,
              y: box.y,
              width: Math.max(6, box.width),
              height: Math.max(6, box.height),
              fillPatternImage: hatchRef.current as unknown as HTMLImageElement,
              listening: false,
            })
          );
        }
        if (box.width >= 58 && box.height >= 18) {
          group.add(
            new Konva.Text({
              x: box.x + 5,
              y: box.y + 4,
              text: 'REDACT',
              fontSize: 9.5,
              fontStyle: 'bold',
              fontFamily: 'IBM Plex Mono, monospace',
              fill: '#9F1239',
              listening: false,
            })
          );
        }
        group.on('click tap', (e) => {
          e.cancelBubble = true;
          selectAnnotation(item.id);
        });
        layer.add(group);
      }
    }

    // Live drag preview for highlight / underline / strikethrough / redact
    if (draftRectPt) {
      const box = pdfRectToCanvasCss(draftRectPt, transform);
      if (toolMode === 'redact') {
        layer.add(
          new Konva.Rect({
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            fill: 'rgba(190, 18, 60, 0.16)',
            stroke: '#BE123C',
            strokeWidth: 1.5,
            dash: [4, 3],
            listening: false,
          })
        );
      } else if (toolMode === 'underline') {
        layer.add(
          new Konva.Line({
            points: [box.x, box.y + box.height, box.x + box.width, box.y + box.height],
            stroke: activePalette.strokeHex,
            strokeWidth: Math.max(1.75, 1.5 * zoom),
            dash: [4, 2],
            listening: false,
          })
        );
      } else if (toolMode === 'strikethrough') {
        layer.add(
          new Konva.Line({
            points: [box.x, box.y + box.height / 2, box.x + box.width, box.y + box.height / 2],
            stroke: activePalette.strokeHex,
            strokeWidth: Math.max(1.75, 1.5 * zoom),
            dash: [4, 2],
            listening: false,
          })
        );
      } else {
        layer.add(
          new Konva.Rect({
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            fill: activePalette.fillHex,
            stroke: activePalette.strokeHex,
            strokeWidth: 1.25,
            dash: [4, 3],
            listening: false,
          })
        );
      }
    }

    // Live ink stroke preview
    if (draftInkPt && draftInkPt.length >= 2) {
      const pts: number[] = [];
      for (const p of draftInkPt) {
        const c = pdfPointToCanvasCss(p, transform);
        pts.push(c.x, c.y);
      }
      layer.add(
        new Konva.Line({
          points: pts,
          stroke: activePalette.strokeHex,
          strokeWidth: Math.max(1.75, 2 * zoom),
          lineCap: 'round',
          lineJoin: 'round',
          tension: 0.35,
          listening: false,
        })
      );
    }

    layer.batchDraw();
  }, [
    activeColor,
    activeMatchIndex,
    draftInkPt,
    draftRectPt,
    page.index,
    pageAnnotations,
    searchMatches,
    selectAnnotation,
    selectedAnnotationId,
    toolMode,
    transform,
    updateAnnotation,
    zoom,
  ]);

  const toLocalCss = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: Math.min(cssWidth, Math.max(0, clientX - rect.left)),
      y: Math.min(cssHeight, Math.max(0, clientY - rect.top)),
    };
  };

  const isDrawTool =
    toolMode === 'highlight' ||
    toolMode === 'underline' ||
    toolMode === 'strikethrough' ||
    toolMode === 'redact';

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || toolMode === 'select') return;
    if (!containerRef.current) return;

    const ptCss = toLocalCss(event.clientX, event.clientY);
    const pdfPt = canvasCssToPdfPoint(ptCss, transform);

    if (isDrawTool) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drawStartCssRef.current = ptCss;
      setDraftRectPt(canvasCssToPdfRect({ x: ptCss.x, y: ptCss.y, width: 0, height: 0 }, transform));
      selectAnnotation(null);
      return;
    }

    if (toolMode === 'ink') {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      inkPointsRef.current = [pdfPt];
      setDraftInkPt([pdfPt]);
      selectAnnotation(null);
      return;
    }

    if (toolMode === 'note') {
      event.preventDefault();
      const now = Date.now();
      addAnnotation({
        id: createAnnotationId(),
        kind: 'note',
        pageIndex: page.index,
        point: pdfPt,
        text: '',
        color: activeColor,
        createdAt: now,
        updatedAt: now,
      });
      return;
    }

    if (toolMode === 'callout') {
      event.preventDefault();
      const now = Date.now();
      const offsetCss = {
        x: Math.min(cssWidth - 160, Math.max(12, ptCss.x + 36)),
        y: Math.max(16, ptCss.y - 54),
      };
      const boxPoint = canvasCssToPdfPoint(offsetCss, transform);
      addAnnotation({
        id: createAnnotationId(),
        kind: 'callout',
        pageIndex: page.index,
        anchor: pdfPt,
        boxPoint,
        text: '',
        color: activeColor,
        createdAt: now,
        updatedAt: now,
      });
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const ptCss = toLocalCss(event.clientX, event.clientY);
    const pdfPt = canvasCssToPdfPoint(ptCss, transform);
    setCursorCoords({
      pageIndex: page.index,
      pdfX: pdfPt.x,
      pdfY: pdfPt.y,
      cssX: ptCss.x,
      cssY: ptCss.y,
    });

    if (drawStartCssRef.current) {
      const start = drawStartCssRef.current;
      const rectCss: CanvasRect = {
        x: Math.min(start.x, ptCss.x),
        y: Math.min(start.y, ptCss.y),
        width: Math.abs(ptCss.x - start.x),
        height: Math.abs(ptCss.y - start.y),
      };
      setDraftRectPt(canvasCssToPdfRect(rectCss, transform));
      return;
    }

    if (inkPointsRef.current.length > 0) {
      const prev = inkPointsRef.current[inkPointsRef.current.length - 1];
      const dist = Math.hypot(pdfPt.x - prev.x, pdfPt.y - prev.y);
      if (dist >= 1.5) {
        inkPointsRef.current.push(pdfPt);
        setDraftInkPt([...inkPointsRef.current]);
      }
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (drawStartCssRef.current) {
      const start = drawStartCssRef.current;
      drawStartCssRef.current = null;
      const end = toLocalCss(event.clientX, event.clientY);
      const rectCss: CanvasRect = {
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
      };
      const finalRect = canvasCssToPdfRect(rectCss, transform);
      setDraftRectPt(null);

      if (finalRect.width >= MIN_RECT_PT && finalRect.height >= MIN_RECT_PT) {
        const now = Date.now();
        if (toolMode === 'redact') {
          addAnnotation({
            id: createAnnotationId(),
            kind: 'redact',
            pageIndex: page.index,
            rect: finalRect,
            reason: '',
            color: 'rose',
            createdAt: now,
            updatedAt: now,
          });
        } else if (toolMode === 'highlight' || toolMode === 'underline' || toolMode === 'strikethrough') {
          addAnnotation({
            id: createAnnotationId(),
            kind: toolMode,
            pageIndex: page.index,
            rect: finalRect,
            note: '',
            color: activeColor,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      return;
    }

    if (inkPointsRef.current.length >= 2) {
      const points = inkPointsRef.current.slice();
      inkPointsRef.current = [];
      setDraftInkPt(null);
      const now = Date.now();
      addAnnotation({
        id: createAnnotationId(),
        kind: 'ink',
        pageIndex: page.index,
        points,
        strokeWidthPt: 2.0,
        note: '',
        color: activeColor,
        createdAt: now,
        updatedAt: now,
      });
    } else if (inkPointsRef.current.length > 0) {
      inkPointsRef.current = [];
      setDraftInkPt(null);
    }
  };

  const popoverCoords = useMemo(() => {
    if (!selectedAnnotation) return null;
    if (
      selectedAnnotation.kind === 'highlight' ||
      selectedAnnotation.kind === 'underline' ||
      selectedAnnotation.kind === 'strikethrough' ||
      selectedAnnotation.kind === 'redact'
    ) {
      const box = pdfRectToCanvasCss(selectedAnnotation.rect, transform);
      return clampPopover(box.x, box.y, box.height, cssWidth, cssHeight);
    }
    if (selectedAnnotation.kind === 'note') {
      const pin = pdfPointToCanvasCss(selectedAnnotation.point, transform);
      return clampPopover(pin.x - 14, pin.y - 14, 28, cssWidth, cssHeight);
    }
    if (selectedAnnotation.kind === 'callout') {
      const box = pdfPointToCanvasCss(selectedAnnotation.boxPoint, transform);
      return clampPopover(box.x, box.y, 44, cssWidth, cssHeight);
    }
    const first = pdfPointToCanvasCss(selectedAnnotation.points[0], transform);
    return clampPopover(first.x, first.y, 16, cssWidth, cssHeight);
  }, [cssHeight, cssWidth, selectedAnnotation, transform]);

  const cursorClass =
    toolMode === 'select'
      ? 'cursor-default'
      : toolMode === 'note' || toolMode === 'callout'
        ? 'cursor-cell'
        : 'cursor-crosshair';

  return (
    <div
      className="absolute inset-0 z-10 pointer-events-none"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Pure Konva <canvas> overlay — zero DOM nodes for annotations */}
      <div
        ref={containerRef}
        data-konva-layer={page.index}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (!drawStartCssRef.current && inkPointsRef.current.length === 0) {
            setCursorCoords(null);
          }
        }}
        className={`absolute inset-0 ${cursorClass} pointer-events-auto`}
      />

      {/* Ephemeral editor popover shown ONLY while actively editing the selected item */}
      {selectedAnnotation && popoverCoords && !draggingItemRef.current && (
        <div
          role="dialog"
          aria-label={`Edit ${getAnnotationLabel(selectedAnnotation.kind)}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            left: popoverCoords.left,
            top: popoverCoords.top,
            width: POPOVER_WIDTH_PX,
          }}
          className="pointer-events-auto absolute z-20 rounded-lg bg-white dark:bg-[#1B2029] border border-slate-200 dark:border-slate-700 shadow-xl p-3 text-left"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            {selectedAnnotation.kind === 'redact' ? (
              <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                Staged Redaction
              </span>
            ) : (
              <div className="flex items-center gap-1.5" role="group" aria-label="Annotation color">
                {ANNOTATION_COLORS.map((colorKey: AnnotationColor) => {
                  const entry = ANNOTATION_PALETTE[colorKey];
                  const active = selectedAnnotation.color === colorKey;
                  return (
                    <button
                      key={colorKey}
                      type="button"
                      aria-label={entry.label}
                      aria-pressed={active}
                      onClick={() => updateAnnotation(selectedAnnotation.id, { color: colorKey })}
                      className={`h-4 w-4 rounded-full transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        entry.swatchClass
                      } ${
                        active
                          ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-slate-100 dark:ring-offset-[#1B2029] scale-110'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label="Delete annotation"
                title="Delete (Backspace)"
                onClick={() => deleteAnnotation(selectedAnnotation.id)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Close editor"
                onClick={() => selectAnnotation(null)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            rows={2}
            placeholder={
              selectedAnnotation.kind === 'redact'
                ? 'Optional redaction reason…'
                : selectedAnnotation.kind === 'note' || selectedAnnotation.kind === 'callout'
                  ? 'Write text…'
                  : 'Optional comment…'
            }
            value={getAnnotationText(selectedAnnotation)}
            onChange={(e) => {
              const val = e.target.value;
              if (selectedAnnotation.kind === 'note' || selectedAnnotation.kind === 'callout') {
                updateAnnotation(selectedAnnotation.id, { text: val });
              } else if (selectedAnnotation.kind === 'redact') {
                updateAnnotation(selectedAnnotation.id, { reason: val });
              } else {
                updateAnnotation(selectedAnnotation.id, { note: val });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                selectAnnotation(null);
              }
            }}
            className="w-full resize-none rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 select-text"
          />

          <div className="mt-2 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>{getAnnotationLabel(selectedAnnotation.kind)}</span>
            <button
              type="button"
              onClick={() => selectAnnotation(null)}
              className="font-sans font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
