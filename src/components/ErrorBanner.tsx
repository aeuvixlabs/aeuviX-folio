import { AlertCircle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { useViewer } from '@/src/state/viewerStore';

export function ErrorBanner() {
  const {
    error,
    storageWarning,
    redactionFailure,
    notice,
    clearError,
    clearRedactionFailure,
    clearNotice,
  } = useViewer();

  return (
    <>
      {redactionFailure && (
        <div
          role="alert"
          className="shrink-0 px-4 py-3 bg-rose-700 text-white border-b border-rose-900 flex items-start justify-between gap-4 z-30"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-tight">{redactionFailure.title}</p>
              <p className="mt-0.5 text-xs text-rose-100 leading-relaxed">
                {redactionFailure.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearRedactionFailure}
            aria-label="Dismiss redaction alert"
            className="p-1 rounded hover:bg-rose-800 text-rose-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {(error || storageWarning) && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 bg-red-50 dark:bg-red-950/50 border-b border-red-200 dark:border-red-900/70 text-xs text-red-900 dark:text-red-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
            <span className="truncate font-medium">{error ?? storageWarning}</span>
          </div>
          {error && (
            <button
              type="button"
              onClick={clearError}
              aria-label="Dismiss error"
              className="p-1 rounded text-red-700 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/40 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {notice && !redactionFailure && !error && (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate font-medium">{notice}</span>
          </div>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Dismiss notice"
            className="p-1 rounded text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
