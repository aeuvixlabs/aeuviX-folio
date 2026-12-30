import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Loader2,
  Maximize2,
  Minus,
  Moon,
  MoveHorizontal,
  PanelLeft,
  Plus,
  Redo2,
  Search,
  Sun,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import { useViewer } from '@/src/state/viewerStore';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  onRequestOpenFile: () => void;
}

const ZOOM_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0];

export function TopBar({ onRequestOpenFile }: TopBarProps) {
  const {
    document: doc,
    zoom,
    fitMode,
    activePageIndex,
    sidebarOpen,
    darkMode,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    isExporting,
    setZoom,
    zoomIn,
    zoomOut,
    setFitMode,
    jumpToPage,
    toggleSidebar,
    toggleDarkMode,
    closeDocument,
    undo,
    redo,
    exportDocument,
    searchOpen,
    setSearchOpen,
    toolsOpen,
    setToolsOpen,
    isOcrRunning,
  } = useViewer();

  const [pageInput, setPageInput] = useState(String(activePageIndex + 1));

  useEffect(() => {
    setPageInput(String(activePageIndex + 1));
  }, [activePageIndex]);

  const commitPageInput = () => {
    if (!doc) return;
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isNaN(parsed)) {
      setPageInput(String(activePageIndex + 1));
      return;
    }
    const clamped = Math.max(1, Math.min(doc.pageCount, parsed));
    setPageInput(String(clamped));
    jumpToPage(clamped - 1);
  };

  const handlePageKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.currentTarget.blur();
      commitPageInput();
    } else if (event.key === 'Escape') {
      setPageInput(String(activePageIndex + 1));
      event.currentTarget.blur();
    }
  };

  const handleZoomSelect = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const val = event.target.value;
    if (val === 'fit-width') {
      setFitMode('fit-width');
    } else if (val === 'fit-page') {
      setFitMode('fit-page');
    } else {
      const numeric = Number.parseFloat(val);
      if (Number.isFinite(numeric)) {
        setZoom(numeric, 'custom');
      }
    }
  };

  const zoomPercent = Math.round(zoom * 100);

  return (
    <header className="h-14 shrink-0 flex items-center justify-between gap-3 px-4 bg-white dark:bg-[#171B22] border-b border-slate-200 dark:border-slate-800 z-30">
      {/* Left zone: wordmark + file breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        {doc && (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-pressed={sidebarOpen}
            className={`inline-flex items-center justify-center h-8 w-8 rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              sidebarOpen
                ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none">
            <rect width="24" height="24" rx="5" className="fill-slate-900 dark:fill-slate-100" />
            <path d="M7 5h6.5L17 8.5V19H7V5Z" className="fill-white dark:fill-slate-900" />
            <path d="M13.5 5v3.5H17" className="fill-slate-300 dark:fill-slate-600" />
            <rect x="8.5" y="10" width="5" height="1.5" rx="0.5" fill="#1D4ED8" />
            <rect x="8.5" y="13.2" width="6.5" height="1.1" rx="0.4" fill="#94A3B8" />
            <rect x="8.5" y="15.7" width="4.5" height="1.1" rx="0.4" fill="#94A3B8" />
          </svg>
          <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Folio
          </span>
        </div>

        {doc && (
          <div className="hidden xl:flex items-center gap-2 min-w-0 text-sm text-slate-500 dark:text-slate-400">
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">/</span>
            <span
              title={doc.title ? `${doc.title} (${doc.fileName})` : doc.fileName}
              className="truncate max-w-[180px] text-slate-700 dark:text-slate-200 font-medium"
            >
              {doc.fileName}
            </span>
            <button
              type="button"
              onClick={() => void closeDocument()}
              aria-label="Close document"
              title="Close document"
              className="inline-flex items-center justify-center h-6 w-6 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Center zone: undo/redo + pagination + zoom */}
      {doc && (
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Undo / Redo */}
          <div className="hidden sm:flex items-center gap-0.5">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              aria-label="Undo"
              title={undoLabel ? `Undo: ${undoLabel} (Ctrl/Cmd+Z)` : 'Undo (Ctrl/Cmd+Z)'}
              className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              aria-label="Redo"
              title={redoLabel ? `Redo: ${redoLabel} (Ctrl/Cmd+Shift+Z)` : 'Redo (Ctrl/Cmd+Shift+Z)'}
              className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <div aria-hidden="true" className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-800" />

          {/* Pagination */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => jumpToPage(activePageIndex - 1)}
              disabled={activePageIndex <= 0}
              aria-label="Previous page"
              className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <input
                type="text"
                inputMode="numeric"
                aria-label="Current page number"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
                onBlur={commitPageInput}
                onKeyDown={handlePageKeyDown}
                className="w-11 h-7 px-1.5 text-center text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
              />
              <span className="whitespace-nowrap">/ {doc.pageCount}</span>
            </div>

            <button
              type="button"
              onClick={() => jumpToPage(activePageIndex + 1)}
              disabled={activePageIndex >= doc.pageCount - 1}
              aria-label="Next page"
              className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div aria-hidden="true" className="hidden md:block h-5 w-px bg-slate-200 dark:bg-slate-800" />

          {/* Zoom */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={zoomOut}
              disabled={zoom <= 0.25}
              aria-label="Zoom out"
              className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <select
              aria-label="Zoom level"
              value={fitMode !== 'custom' ? fitMode : String(zoom)}
              onChange={handleZoomSelect}
              className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 cursor-pointer"
            >
              <option value="fit-width">Fit width ({zoomPercent}%)</option>
              <option value="fit-page">Fit page ({zoomPercent}%)</option>
              {!ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.005) && fitMode === 'custom' && (
                <option value={String(zoom)}>{zoomPercent}%</option>
              )}
              {ZOOM_PRESETS.map((preset) => (
                <option key={preset} value={String(preset)}>
                  {Math.round(preset * 100)}%
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={zoomIn}
              disabled={zoom >= 4.0}
              aria-label="Zoom in"
              className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setFitMode('fit-width')}
              title="Fit width"
              aria-label="Fit width"
              aria-pressed={fitMode === 'fit-width'}
              className={`inline-flex items-center justify-center h-8 w-8 rounded-md transition-colors ${
                fitMode === 'fit-width'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <MoveHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setFitMode('fit-page')}
              title="Fit page"
              aria-label="Fit page"
              aria-pressed={fitMode === 'fit-page'}
              className={`inline-flex items-center justify-center h-8 w-8 rounded-md transition-colors ${
                fitMode === 'fit-page'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Right zone: install + theme + export + open */}
      <div className="flex items-center gap-2 shrink-0">
        {!doc && <PWAInstallButton />}

        {doc && (
          <>
            <button
              type="button"
              onClick={() => setSearchOpen(!searchOpen)}
              aria-label="Find in document"
              aria-pressed={searchOpen}
              title="Find text (Ctrl/Cmd+F)"
              className={`inline-flex items-center justify-center h-8 w-8 rounded-md transition-colors shrink-0 ${
                searchOpen
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setToolsOpen(!toolsOpen)}
              aria-label="Document tools"
              aria-pressed={toolsOpen}
              title="OCR, Merge, Split, Compress & Export Image"
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                toolsOpen || isOcrRunning
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isOcrRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wrench className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">{isOcrRunning ? 'OCR…' : 'Tools'}</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={toggleDarkMode}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {doc && (
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void exportDocument()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Export</span>
          </button>
        )}

        <button
          type="button"
          onClick={onRequestOpenFile}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <FileUp className="w-3.5 h-3.5" />
          Open PDF
        </button>
      </div>
    </header>
  );
}
