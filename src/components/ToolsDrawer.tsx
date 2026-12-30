import { useRef, useState } from 'react';
import {
  Copy,
  FileArchive,
  FileImage,
  FilePlus2,
  Loader2,
  ScanText,
  Scissors,
  Undo2,
  X,
} from 'lucide-react';
import { OCR_LANGUAGES } from '@/src/ocr/types';
import { useViewer } from '@/src/state/viewerStore';

export function ToolsDrawer() {
  const {
    document: doc,
    activePageIndex,
    toolsOpen,
    setToolsOpen,
    isExporting,
    isOcrRunning,
    ocrProgress,
    canUndoOcr,
    runOcr,
    cancelOcr,
    undoLastOcr,
    mergeWithFiles,
    splitDocumentByRange,
    compressDocument,
    exportPageAsImage,
    copyPageText,
  } = useViewer();

  const [ocrLang, setOcrLang] = useState('eng');
  const [ocrScope, setOcrScope] = useState<'current' | 'all'>('current');
  const [splitRange, setSplitRange] = useState('1');
  const [compressQuality, setCompressQuality] = useState(0.72);
  const [compressMaxDim, setCompressMaxDim] = useState(1400);
  const [imageScale, setImageScale] = useState<1 | 2 | 3>(2);
  const mergeInputRef = useRef<HTMLInputElement | null>(null);

  if (!doc || !toolsOpen) return null;

  const pct = Math.round((ocrProgress?.progress ?? 0) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/55 backdrop-blur-[1px] p-4"
      onClick={() => {
        if (!isOcrRunning) setToolsOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Document tools"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-xl bg-white dark:bg-[#171B22] border border-slate-200 dark:border-slate-800 shadow-[0_24px_48px_-16px_rgba(15,23,42,0.28)]"
      >
        <div className="sticky top-0 flex items-center justify-between px-5 py-3.5 bg-white dark:bg-[#171B22] border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Document Tools
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All operations run 100% locally in WebAssembly — reversible until export.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToolsOpen(false)}
            aria-label="Close tools"
            className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {/* 1. Offline OCR */}
          <section className="p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ScanText className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                    Offline OCR (Invisible Searchable Text)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Runs Tesseract.js locally in a Web Worker and injects invisible{' '}
                    <code className="font-mono text-[11px]">Tr 3</code> text via pdf-lib without altering visual pixels.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void copyPageText(activePageIndex)}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                >
                  <Copy className="w-3 h-3" />
                  Copy p.{activePageIndex + 1}
                </button>
                {canUndoOcr && !isOcrRunning && (
                  <button
                    type="button"
                    onClick={() => void undoLastOcr()}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-[11px] font-medium text-amber-800 dark:text-amber-200"
                  >
                    <Undo2 className="w-3 h-3" />
                    Undo OCR
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <select
                aria-label="OCR language"
                value={ocrLang}
                disabled={isOcrRunning}
                onChange={(e) => setOcrLang(e.target.value)}
                className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
              >
                {OCR_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} — {lang.bundled ? 'Offline bundled' : 'Self-hosted'}
                  </option>
                ))}
              </select>

              <select
                aria-label="OCR page scope"
                value={ocrScope}
                disabled={isOcrRunning}
                onChange={(e) => setOcrScope(e.target.value as 'current' | 'all')}
                className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
              >
                <option value="current">Current page (p.{activePageIndex + 1})</option>
                <option value="all">All pages ({doc.pageCount})</option>
              </select>

              {isOcrRunning ? (
                <button
                  type="button"
                  onClick={cancelOcr}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-xs font-medium"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel OCR
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void runOcr({ scope: ocrScope, language: ocrLang })}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium"
                >
                  <ScanText className="w-3.5 h-3.5" />
                  Run Offline OCR
                </button>
              )}
            </div>

            {isOcrRunning && ocrProgress && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  <span className="truncate">{ocrProgress.message}</span>
                  <span>{pct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* 2. Merge & Split */}
          <section className="p-5 grid sm:grid-cols-2 gap-5">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <FilePlus2 className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                  Merge PDFs
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Append one or more local PDF files after page {doc.pageCount}.
              </p>
              <input
                ref={mergeInputRef}
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  const list = e.target.files ? Array.from(e.target.files) : [];
                  if (list.length > 0) void mergeWithFiles(list);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={isExporting || isOcrRunning}
                onClick={() => mergeInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Choose PDFs to Append
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                  Split / Extract Pages
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Export selected 1-based pages (e.g. <code className="font-mono text-[11px]">1-3, 5</code>).
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={splitRange}
                  onChange={(e) => setSplitRange(e.target.value)}
                  placeholder={`1-${doc.pageCount}`}
                  aria-label="Page range to extract"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={isExporting || isOcrRunning}
                  onClick={() => void splitDocumentByRange(splitRange)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap"
                >
                  Extract
                </button>
              </div>
            </div>
          </section>

          {/* 3. Compress (Image Downsampling + qpdf.wasm) */}
          <section className="p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <FileArchive className="w-4 h-4 text-slate-600 dark:text-slate-300 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                  Compress PDF (JPEG Downsampling + qpdf.wasm)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Downsamples oversized embedded JPEG images locally and runs self-hosted{' '}
                  <code className="font-mono text-[11px]">qpdf.wasm</code> stream optimization. Original bytes kept if smaller.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                Max image px
                <select
                  value={compressMaxDim}
                  onChange={(e) => setCompressMaxDim(Number(e.target.value))}
                  className="h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs"
                >
                  <option value={1000}>1000 px</option>
                  <option value={1400}>1400 px</option>
                  <option value={2000}>2000 px</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                JPEG quality
                <select
                  value={compressQuality}
                  onChange={(e) => setCompressQuality(Number(e.target.value))}
                  className="h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs"
                >
                  <option value={0.55}>55%</option>
                  <option value={0.72}>72%</option>
                  <option value={0.85}>85%</option>
                </select>
              </label>

              <button
                type="button"
                disabled={isExporting || isOcrRunning}
                onClick={() =>
                  void compressDocument({
                    maxImageDimension: compressMaxDim,
                    jpegQuality: compressQuality,
                    useQpdf: true,
                  })
                }
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 disabled:opacity-50 text-xs font-medium"
              >
                {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileArchive className="w-3.5 h-3.5" />}
                Compress Working Copy
              </button>
            </div>
          </section>

          {/* 4. Export Page to PNG / JPEG */}
          <section className="p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <FileImage className="w-4 h-4 text-slate-600 dark:text-slate-300 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                  Export Page {activePageIndex + 1} as Image
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Rasterizes the current page via PDFium WebAssembly directly to PNG or JPEG.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Export image scale"
                value={imageScale}
                onChange={(e) => setImageScale(Number(e.target.value) as 1 | 2 | 3)}
                className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs"
              >
                <option value={1}>1× (96 DPI)</option>
                <option value={2}>2× (192 DPI)</option>
                <option value={3}>3× (288 DPI)</option>
              </select>
              <button
                type="button"
                disabled={isExporting || isOcrRunning}
                onClick={() => void exportPageAsImage(activePageIndex, 'png', imageScale)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                Export PNG
              </button>
              <button
                type="button"
                disabled={isExporting || isOcrRunning}
                onClick={() => void exportPageAsImage(activePageIndex, 'jpeg', imageScale)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                Export JPEG
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
