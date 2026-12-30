import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '@/src/state/useOnlineStatus';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 flex items-center justify-center gap-2 px-4 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900/70 text-xs font-medium text-amber-900 dark:text-amber-200"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode — running from cached PDFium WebAssembly and app shell.</span>
    </div>
  );
}
