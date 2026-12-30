import { useCallback, useEffect, useRef } from 'react';
import { PdfViewport } from './canvas/PdfViewport';
import { AnnotationToolbar } from './components/AnnotationToolbar';
import { EmptyDropzone } from './components/EmptyDropzone';
import { ErrorBanner } from './components/ErrorBanner';
import { OfflineBanner } from './components/OfflineBanner';
import { SearchBar } from './components/SearchBar';
import { StatusBar } from './components/StatusBar';
import { ThumbnailSidebar } from './components/ThumbnailSidebar';
import { ToolsDrawer } from './components/ToolsDrawer';
import { TopBar } from './components/TopBar';
import { ViewerProvider, useViewer } from './state/viewerStore';

function Workspace() {
  const {
    document: doc,
    openFile,
    zoomIn,
    zoomOut,
    setZoom,
    jumpToPage,
    activePageIndex,
    setToolMode,
    selectedAnnotationId,
    selectAnnotation,
    deleteAnnotation,
    undo,
    redo,
    setSearchOpen,
  } = useViewer();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleRequestOpenFile = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void openFile(file);
    }
    event.target.value = '';
  };

  // Keyboard shortcuts for navigation, zooming, undo/redo, and annotation tools
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        handleRequestOpenFile();
        return;
      }

      if (!doc || isEditing) return;

      if (event.metaKey || event.ctrlKey) {
        const lower = event.key.toLowerCase();
        if (lower === 'f') {
          event.preventDefault();
          setSearchOpen(true);
        } else if (lower === 'z') {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
        } else if (lower === 'y') {
          event.preventDefault();
          redo();
        } else if (event.key === '=' || event.key === '+') {
          event.preventDefault();
          zoomIn();
        } else if (event.key === '-') {
          event.preventDefault();
          zoomOut();
        } else if (event.key === '0') {
          event.preventDefault();
          setZoom(1.0, 'custom');
        }
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === 'v') {
        setToolMode('select');
      } else if (lower === 'h') {
        setToolMode('highlight');
      } else if (lower === 'u') {
        setToolMode('underline');
      } else if (lower === 's') {
        setToolMode('strikethrough');
      } else if (lower === 'i') {
        setToolMode('ink');
      } else if (lower === 'n') {
        setToolMode('note');
      } else if (lower === 'c') {
        setToolMode('callout');
      } else if (lower === 'r') {
        setToolMode('redact');
      } else if (event.key === 'Escape') {
        selectAnnotation(null);
        setToolMode('select');
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedAnnotationId) {
        event.preventDefault();
        deleteAnnotation(selectedAnnotationId);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        jumpToPage(activePageIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        jumpToPage(activePageIndex + 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        jumpToPage(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        jumpToPage(doc.pageCount - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePageIndex,
    deleteAnnotation,
    doc,
    handleRequestOpenFile,
    jumpToPage,
    redo,
    selectAnnotation,
    selectedAnnotationId,
    setSearchOpen,
    setToolMode,
    setZoom,
    undo,
    zoomIn,
    zoomOut,
  ]);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#EDF0F3] dark:bg-[#11151B] text-slate-900 dark:text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      <OfflineBanner />
      <TopBar onRequestOpenFile={handleRequestOpenFile} />
      <AnnotationToolbar />
      <ErrorBanner />
      <SearchBar />
      <ToolsDrawer />

      {doc ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <ThumbnailSidebar />
          <PdfViewport />
        </div>
      ) : (
        <EmptyDropzone onRequestOpenFile={handleRequestOpenFile} />
      )}

      <StatusBar />
    </div>
  );
}

export default function App() {
  return (
    <ViewerProvider>
      <Workspace />
    </ViewerProvider>
  );
}
