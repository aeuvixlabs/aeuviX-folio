import {
  Highlighter,
  Loader2,
  MessageSquarePlus,
  MessageSquareQuote,
  MousePointer2,
  PenTool,
  ShieldAlert,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react';
import {
  ANNOTATION_COLORS,
  ANNOTATION_PALETTE,
  type AnnotationTool,
} from '@/src/annotations/types';
import { useViewer } from '@/src/state/viewerStore';

const TOOLS: Array<{
  id: AnnotationTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
  danger?: boolean;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { id: 'highlight', label: 'Highlight', shortcut: 'H', icon: Highlighter },
  { id: 'underline', label: 'Underline', shortcut: 'U', icon: Underline },
  { id: 'strikethrough', label: 'Strike', shortcut: 'S', icon: Strikethrough },
  { id: 'ink', label: 'Ink', shortcut: 'I', icon: PenTool },
  { id: 'note', label: 'Note', shortcut: 'N', icon: MessageSquarePlus },
  { id: 'callout', label: 'Callout', shortcut: 'C', icon: MessageSquareQuote },
  { id: 'redact', label: 'Redact', shortcut: 'R', icon: ShieldAlert, danger: true },
];

export function AnnotationToolbar() {
  const {
    document: doc,
    toolMode,
    activeColor,
    annotations,
    activePageIndex,
    stagedRedactionCount,
    isExporting,
    setToolMode,
    setActiveColor,
    clearPageAnnotations,
    applyRedactionsAndReload,
  } = useViewer();

  if (!doc) return null;

  const pageCount = annotations.filter((item) => item.pageIndex === activePageIndex).length;

  return (
    <div
      role="toolbar"
      aria-label="Annotation and redaction tools"
      className="h-10 shrink-0 px-3 sm:px-4 flex items-center justify-between gap-3 bg-[#F8FAFC] dark:bg-[#141820] border-b border-slate-200 dark:border-slate-800 z-20 overflow-x-auto"
    >
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        {/* Segmented tool mode switch */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800/90 shrink-0">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const active = toolMode === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setToolMode(tool.id)}
                title={`${tool.label} (${tool.shortcut})`}
                aria-label={tool.label}
                aria-pressed={active}
                className={`inline-flex items-center gap-1 h-7 px-2 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  active
                    ? tool.danger
                      ? 'bg-rose-700 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm dark:bg-[#1F2530] dark:text-slate-100'
                    : tool.danger
                      ? 'text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div aria-hidden="true" className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0" />

        {/* Active ink/highlight color swatches */}
        <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Annotation color">
          {ANNOTATION_COLORS.map((colorKey) => {
            const entry = ANNOTATION_PALETTE[colorKey];
            const active = activeColor === colorKey;
            return (
              <button
                key={colorKey}
                type="button"
                title={entry.label}
                aria-label={`${entry.label} color`}
                aria-pressed={active}
                onClick={() => setActiveColor(colorKey)}
                className={`h-4 w-4 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  entry.swatchClass
                } ${
                  active
                    ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-slate-100 dark:ring-offset-[#141820] scale-105'
                    : 'opacity-70 hover:opacity-100'
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {stagedRedactionCount > 0 && (
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void applyRedactionsAndReload()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5" />
            )}
            Apply {stagedRedactionCount} {stagedRedactionCount === 1 ? 'redaction' : 'redactions'}
          </button>
        )}

        {pageCount > 0 && (
          <button
            type="button"
            onClick={() => clearPageAnnotations(activePageIndex)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 dark:text-slate-300 dark:hover:text-red-400 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear page</span>
          </button>
        )}
      </div>
    </div>
  );
}
