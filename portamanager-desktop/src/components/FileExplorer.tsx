import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DocViewer, { DocViewerRenderers } from '@cyntler/react-doc-viewer';
import { FileType, ViewMode, type FileItem } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { useUiFeedback } from '../contexts/UiFeedbackContext';
import { GatewayError, toolboxGateway, type FileListResult, type FilePreviewResult } from '../services/ipc';
import { copyTextToClipboard, openPathWithSystem, toPreviewSrc } from '../services/desktopBridge';

interface ContextMenuState {
  x: number;
  y: number;
  fileId: string | null;
}

interface PreviewState {
  file: FileItem;
  result: FilePreviewResult;
  src?: string;
}

type FileClipboardMode = 'copy' | 'cut';

interface FileClipboardState {
  mode: FileClipboardMode;
  paths: string[];
  sourcePath: string;
}

const DOC_VIEWER_EXTENSIONS = new Set([
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'csv',
  'tsv',
  'md',
  'markdown',
  'json',
  'xml',
  'html',
  'htm',
  'mp4',
  'mp3',
  'wav',
]);

const DRAG_EDGE_SCROLL_ZONE_PX = 72;
const DRAG_EDGE_SCROLL_MAX_STEP_PX = 24;

const FileIcon: React.FC<{ type: FileType }> = ({ type }) => {
  const iconName =
    type === FileType.Folder
      ? 'folder'
      : type === FileType.Image
        ? 'image'
        : type === FileType.Pdf
          ? 'picture_as_pdf'
          : type === FileType.Archive
            ? 'folder_zip'
            : 'description';

  return (
    <span className="material-symbols-fill material-symbols-outlined text-3xl text-slate-600">
      {iconName}
    </span>
  );
};

const FileExplorer: React.FC = () => {
  const { t } = useLanguage();
  const { confirm } = useUiFeedback();

  const [viewMode, setViewMode] = useState<ViewMode>(ViewMode.Grid);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [rootPath, setRootPath] = useState('');
  const [currentPath, setCurrentPath] = useState('');
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dragOverFileId, setDragOverFileId] = useState<string | null>(null);
  const [hasPendingOrder, setHasPendingOrder] = useState(false);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [fileClipboard, setFileClipboard] = useState<FileClipboardState | null>(null);
  const filesRef = useRef<FileItem[]>([]);
  const dragPointerRef = useRef<{ x: number; y: number } | null>(null);
  const filesViewportRef = useRef<HTMLDivElement | null>(null);

  const formatErrorMessage = useCallback(
    (value: unknown): string => {
      if (value instanceof GatewayError) {
        return `${value.code}: ${value.message}`;
      }
      if (typeof value === 'string' && value.trim().length > 0) {
        return value;
      }
      if (value instanceof Error) {
        return value.message;
      }
      return t('common.unknown_error');
    },
    [t],
  );

  const isPathScopeValidationError = useCallback((value: unknown): value is GatewayError => {
    return (
      value instanceof GatewayError &&
      value.code === 'PM-VALIDATION-001' &&
      /PATH_FILES_ROOT/i.test(value.message)
    );
  }, []);

  const loadDirectory = useCallback(
    async (path?: string, keyword?: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const normalizedKeyword = keyword?.trim() ?? '';
        const normalizedPath = path?.trim() || undefined;
        const requestList = async (
          requestedPath: string | undefined,
          allowFallback: boolean,
        ): Promise<FileListResult> => {
          try {
            return await toolboxGateway.file.list({
              path: requestedPath,
              query: normalizedKeyword || undefined,
              recursive: normalizedKeyword.length > 0,
              limit: 1000,
            });
          } catch (listError) {
            if (allowFallback && requestedPath && isPathScopeValidationError(listError)) {
              return requestList(undefined, false);
            }
            throw listError;
          }
        };

        const result = await requestList(normalizedPath, true);
        setFiles(result.items);
        setRootPath(result.rootPath);
        setCurrentPath(result.currentPath);
        setSelectedId(null);
        setSelectedIds([]);
        setSelectionAnchorId(null);
        setHasPendingOrder(false);
      } catch (loadError) {
        setFiles([]);
        setSelectedId(null);
        setSelectedIds([]);
        setSelectionAnchorId(null);
        setError(t('explorer.error.load_failed', { message: formatErrorMessage(loadError) }));
      } finally {
        setIsLoading(false);
      }
    },
    [formatErrorMessage, isPathScopeValidationError, t],
  );

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    const onSettingsUpdated = () => {
      setSearchTerm('');
      void loadDirectory();
    };
    window.addEventListener('pm:settings-updated', onSettingsUpdated);
    return () => window.removeEventListener('pm:settings-updated', onSettingsUpdated);
  }, [loadDirectory]);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  useEffect(() => {
    const keyword = searchTerm.trim();
    if (!keyword) {
      return;
    }

    const timer = window.setTimeout(() => {
      void loadDirectory(currentPath || undefined, keyword);
    }, 220);

    return () => window.clearTimeout(timer);
  }, [currentPath, loadDirectory, searchTerm]);

  const isSearching = searchTerm.trim().length > 0;
  const canReorder = !isSearching;

  useEffect(() => {
    if (canReorder) {
      return;
    }
    dragPointerRef.current = null;
    setDraggingFileId(null);
    setDragOverFileId(null);
  }, [canReorder]);

  const relativePath = useMemo(() => toRelativePath(currentPath, rootPath), [currentPath, rootPath]);
  const breadcrumbs = useMemo(() => splitRelativePath(relativePath), [relativePath]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedFiles = useMemo(
    () => files.filter((file) => selectedIdSet.has(file.id)),
    [files, selectedIdSet],
  );
  const selectedFile = useMemo(
    () =>
      (selectedId ? files.find((file) => file.id === selectedId) : null) ??
      selectedFiles[0] ??
      null,
    [files, selectedFiles, selectedId],
  );

  const openFile = useCallback(
    async (file: FileItem) => {
      setSelectedId(file.id);
      setSelectedIds([file.id]);
      setSelectionAnchorId(file.id);
      setError(null);

      if (file.type === FileType.Folder) {
        if (searchTerm.trim()) {
          setSearchTerm('');
        }
        await loadDirectory(file.id);
        return;
      }

      setIsActionLoading(true);
      try {
        const result = await toolboxGateway.file.preview(file.id, 300_000);
        setPreview({
          file,
          result,
          src:
            result.kind === 'image' ||
            result.kind === 'pdf' ||
            result.kind === 'media' ||
            result.kind === 'unsupported'
              ? toPreviewSrc(result.path)
              : undefined,
        });
      } catch (previewError) {
        setError(t('explorer.error.open_failed', { message: formatErrorMessage(previewError) }));
      } finally {
        setIsActionLoading(false);
      }
    },
    [formatErrorMessage, loadDirectory, searchTerm, t],
  );

  const openSelectedWithSystem = useCallback(async () => {
    const targets = selectedFiles.length > 0 ? selectedFiles : selectedFile ? [selectedFile] : [];
    if (targets.length === 0) return;
    setIsActionLoading(true);
    try {
      for (const item of targets) {
        await openPathWithSystem(item.id);
      }
    } catch (openError) {
      setError(
        t('explorer.error.system_open_failed', {
          message: formatErrorMessage(openError),
        }),
      );
    } finally {
      setIsActionLoading(false);
    }
  }, [formatErrorMessage, selectedFile, selectedFiles, t]);

  const navigateToPath = useCallback(
    async (path: string) => {
      setSearchTerm('');
      await loadDirectory(path);
    },
    [loadDirectory],
  );

  const handleCopyCurrentPath = useCallback(async () => {
    const trimmed = currentPath.trim();
    if (!trimmed) {
      return;
    }

    try {
      await copyTextToClipboard(trimmed);
    } catch (copyError) {
      setError(t('explorer.error.load_failed', { message: formatErrorMessage(copyError) }));
    }
  }, [currentPath, formatErrorMessage, t]);

  const resolveSelectedPaths = useCallback(
    (contextFileId?: string | null) => {
      const existingIds = new Set(files.map((item) => item.id));
      let ids: string[] = [];

      if (contextFileId) {
        if (selectedIdSet.has(contextFileId)) {
          ids = selectedIds.length > 0 ? selectedIds : [contextFileId];
        } else {
          ids = [contextFileId];
        }
      } else if (selectedIds.length > 0) {
        ids = selectedIds;
      } else if (selectedId) {
        ids = [selectedId];
      }

      return [...new Set(ids)].filter((id) => existingIds.has(id));
    },
    [files, selectedId, selectedIds, selectedIdSet],
  );

  const applySingleSelection = useCallback((fileId: string) => {
    setSelectedId(fileId);
    setSelectedIds([fileId]);
    setSelectionAnchorId(fileId);
  }, []);

  const handleSelectFile = useCallback(
    (event: React.MouseEvent<HTMLElement>, file: FileItem) => {
      const ctrlLike = event.ctrlKey || event.metaKey;
      const shiftLike = event.shiftKey;

      if (shiftLike) {
        const anchor = selectionAnchorId ?? selectedId ?? file.id;
        const anchorIndex = files.findIndex((item) => item.id === anchor);
        const targetIndex = files.findIndex((item) => item.id === file.id);
        if (anchorIndex >= 0 && targetIndex >= 0) {
          const start = Math.min(anchorIndex, targetIndex);
          const end = Math.max(anchorIndex, targetIndex);
          const rangeIds = files.slice(start, end + 1).map((item) => item.id);
          if (ctrlLike) {
            setSelectedIds((prev) => [...new Set([...prev, ...rangeIds])]);
          } else {
            setSelectedIds(rangeIds);
          }
          setSelectedId(file.id);
          return;
        }
      }

      if (ctrlLike) {
        setSelectedIds((prev) => {
          const set = new Set(prev);
          if (set.has(file.id)) {
            set.delete(file.id);
          } else {
            set.add(file.id);
          }
          const next = [...set];
          setSelectedId(next.length > 0 ? (next.includes(file.id) ? file.id : next[0]) : null);
          return next;
        });
        setSelectionAnchorId(file.id);
        return;
      }

      applySingleSelection(file.id);
    },
    [applySingleSelection, files, selectedId, selectionAnchorId],
  );

  const prepareClipboard = useCallback(
    async (mode: FileClipboardMode, contextFileId?: string | null) => {
      const targetPaths = resolveSelectedPaths(contextFileId);
      if (targetPaths.length === 0) {
        return;
      }
      setFileClipboard({
        mode,
        paths: targetPaths,
        sourcePath: currentPath,
      });
      try {
        await copyTextToClipboard(targetPaths.join('\n'));
      } catch {
        // ignore clipboard fallback failure; internal clipboard still works.
      }
      setContextMenu(null);
    },
    [currentPath, resolveSelectedPaths],
  );

  const handlePasteToCurrentPath = useCallback(async () => {
    if (!fileClipboard || fileClipboard.paths.length === 0) {
      return;
    }

    setIsActionLoading(true);
    setError(null);
    try {
      await toolboxGateway.file.transfer({
        mode: fileClipboard.mode === 'cut' ? 'move' : 'copy',
        paths: fileClipboard.paths,
        targetPath: currentPath,
      });
      if (fileClipboard.mode === 'cut') {
        setFileClipboard(null);
      }
      await loadDirectory(currentPath);
    } catch (transferError) {
      setError(t('explorer.error.load_failed', { message: formatErrorMessage(transferError) }));
    } finally {
      setIsActionLoading(false);
      setContextMenu(null);
    }
  }, [currentPath, fileClipboard, formatErrorMessage, loadDirectory, t]);

  const handleDeleteSelection = useCallback(
    async (contextFileId?: string | null) => {
      const targetPaths = resolveSelectedPaths(contextFileId);
      if (targetPaths.length === 0) {
        return;
      }

      const confirmed = await confirm({
        title: t('explorer.delete'),
        message: t('explorer.confirm_delete', {
          count: targetPaths.length,
        }),
        confirmText: t('explorer.delete'),
        cancelText: t('common.cancel'),
        tone: 'danger',
      });
      if (!confirmed) {
        return;
      }

      setIsActionLoading(true);
      setError(null);
      try {
        await toolboxGateway.file.delete({
          paths: targetPaths,
        });
        setSelectedId(null);
        setSelectedIds([]);
        setSelectionAnchorId(null);
        setPreview(null);
        setFileClipboard((prev) => {
          if (!prev) return prev;
          const nextPaths = prev.paths.filter((path) => !targetPaths.includes(path));
          return nextPaths.length > 0 ? { ...prev, paths: nextPaths } : null;
        });
        await loadDirectory(currentPath);
      } catch (deleteError) {
        setError(t('explorer.error.load_failed', { message: formatErrorMessage(deleteError) }));
      } finally {
        setIsActionLoading(false);
        setContextMenu(null);
      }
    },
    [confirm, currentPath, formatErrorMessage, loadDirectory, resolveSelectedPaths, t],
  );

  const handleReorderFiles = useCallback(
    (sourceId: string, targetId: string) => {
      if (!canReorder) {
        return false;
      }
      if (!sourceId || !targetId || sourceId === targetId) {
        return false;
      }

      const nextFiles = reorderFilesByVisibleSubset(filesRef.current, filesRef.current, sourceId, targetId);
      if (!nextFiles) {
        return false;
      }
      filesRef.current = nextFiles;
      setFiles(nextFiles);
      setHasPendingOrder(true);
      return true;
    },
    [canReorder],
  );

  const handleSaveOrder = useCallback(async () => {
    if (!canReorder || !hasPendingOrder) {
      return;
    }

    setIsSavingOrder(true);
    setError(null);
    try {
      await toolboxGateway.file.reorder({
        path: currentPath,
        ids: files.map((item) => item.id),
      });
      setHasPendingOrder(false);
    } catch (reorderError) {
      setError(t('explorer.error.load_failed', { message: formatErrorMessage(reorderError) }));
      await loadDirectory(currentPath);
    } finally {
      setIsSavingOrder(false);
    }
  }, [canReorder, currentPath, files, formatErrorMessage, hasPendingOrder, loadDirectory, t]);

  const beginPointerDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>, fileId: string) => {
      if (!canReorder || isSearching || isSavingOrder || isLoading) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      dragPointerRef.current = { x: event.clientX, y: event.clientY };
      setDraggingFileId(fileId);
      setDragOverFileId(fileId);
    },
    [canReorder, isLoading, isSavingOrder, isSearching],
  );

  useEffect(() => {
    if (!draggingFileId) {
      return;
    }

    const previousUserSelect = document.body.style.userSelect;
    const previousCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';

    const updateDragTarget = (clientX: number, clientY: number) => {
      const target = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      const fileCard = target?.closest<HTMLElement>('[data-file-card-id]');
      const targetId = fileCard?.dataset.fileCardId;
      if (!targetId) {
        return;
      }
      const changed = handleReorderFiles(draggingFileId, targetId);
      if (changed) {
        setDragOverFileId(targetId);
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      dragPointerRef.current = { x: event.clientX, y: event.clientY };
      autoScrollByPointer(filesViewportRef.current, event.clientY);
      updateDragTarget(event.clientX, event.clientY);
    };

    const autoScrollTimer = window.setInterval(() => {
      const pointer = dragPointerRef.current;
      if (!pointer) {
        return;
      }
      const didScroll = autoScrollByPointer(filesViewportRef.current, pointer.y);
      if (didScroll) {
        updateDragTarget(pointer.x, pointer.y);
      }
    }, 16);

    const finalizeDrag = () => {
      dragPointerRef.current = null;
      setDraggingFileId(null);
      setDragOverFileId(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finalizeDrag);
    window.addEventListener('pointercancel', finalizeDrag);

    return () => {
      window.clearInterval(autoScrollTimer);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finalizeDrag);
      window.removeEventListener('pointercancel', finalizeDrag);
      document.body.style.userSelect = previousUserSelect;
      document.body.style.cursor = previousCursor;
    };
  }, [draggingFileId, handleReorderFiles]);

  const parentPath = getParentPath(currentPath, rootPath);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.getAttribute('contenteditable') === 'true')
      ) {
        return;
      }

      const ctrlLike = event.ctrlKey || event.metaKey;
      if (ctrlLike && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        void prepareClipboard('copy');
        return;
      }
      if (ctrlLike && event.key.toLowerCase() === 'x') {
        event.preventDefault();
        void prepareClipboard('cut');
        return;
      }
      if (ctrlLike && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        void handlePasteToCurrentPath();
        return;
      }
      if (event.key === 'Delete') {
        event.preventDefault();
        void handleDeleteSelection();
        return;
      }
      if ((event.key === 'Backspace' || (event.altKey && event.key === 'ArrowUp')) && parentPath) {
        event.preventDefault();
        void navigateToPath(parentPath);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteSelection,
    handlePasteToCurrentPath,
    navigateToPath,
    parentPath,
    prepareClipboard,
  ]);

  const contextMenuSelectionPaths = useMemo(
    () => resolveSelectedPaths(contextMenu?.fileId ?? null),
    [contextMenu?.fileId, resolveSelectedPaths],
  );
  const contextMenuFile = useMemo(() => {
    if (contextMenu?.fileId) {
      return files.find((file) => file.id === contextMenu.fileId) ?? null;
    }
    if (contextMenuSelectionPaths.length === 1) {
      return files.find((file) => file.id === contextMenuSelectionPaths[0]) ?? null;
    }
    return null;
  }, [contextMenu?.fileId, contextMenuSelectionPaths, files]);
  const canPaste = Boolean(fileClipboard && fileClipboard.paths.length > 0);

  const previewRelativePath = useMemo(
    () => (preview ? toRelativePath(preview.result.path, rootPath) : ''),
    [preview, rootPath],
  );

  const canUseDocViewer = useMemo(() => {
    if (!preview || preview.result.kind !== 'unsupported') return false;
    if (!preview.src) return false;
    const extension = getFileExtension(preview.file.name);
    return DOC_VIEWER_EXTENSIONS.has(extension);
  }, [preview]);

  return (
    <div
      className="flex flex-col h-full w-full relative"
      onContextMenu={(event) => {
        event.preventDefault();
        setContextMenu({ x: event.clientX, y: event.clientY, fileId: null });
      }}
    >
      <header className="h-20 px-8 flex items-center justify-between bg-white/40 backdrop-blur sticky top-0 z-10">
        <div className="flex items-center gap-2 text-sm text-slate-500 overflow-hidden">
          <button
            className={breadcrumbs.length === 0 ? 'font-bold text-slate-800' : 'hover:text-primary'}
            onClick={() => {
              if (rootPath) {
                void navigateToPath(rootPath);
              }
            }}
          >
            {t('explorer.root')}
          </button>
          {breadcrumbs.map((part, index) => (
            <React.Fragment key={`${part.relative}-${index}`}>
              <span className="material-symbols-outlined text-xs">chevron_right</span>
              <button
                onClick={() => {
                  void navigateToPath(joinPath(rootPath, part.relative));
                }}
                className={index === breadcrumbs.length - 1 ? 'font-bold text-slate-800' : 'hover:text-primary'}
              >
                {part.label}
              </button>
            </React.Fragment>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled={!parentPath || isLoading}
            onClick={() => {
              if (parentPath) {
                void navigateToPath(parentPath);
              }
            }}
            className="px-3 py-2 rounded-lg bg-white border border-white/50 text-xs disabled:opacity-50"
          >
            {t('explorer.go_up')}
          </button>
          <button
            onClick={() => setViewMode(ViewMode.Grid)}
            className={`size-8 rounded-full ${viewMode === ViewMode.Grid ? 'bg-primary text-white' : 'bg-white/60'}`}
          >
            <span className="material-symbols-outlined text-[18px]">grid_view</span>
          </button>
          <button
            onClick={() => setViewMode(ViewMode.List)}
            className={`size-8 rounded-full ${viewMode === ViewMode.List ? 'bg-primary text-white' : 'bg-white/60'}`}
          >
            <span className="material-symbols-outlined text-[18px]">view_list</span>
          </button>
        </div>
      </header>

      <div ref={filesViewportRef} className="p-6 space-y-4 flex-1 overflow-y-auto">
        <div className="flex gap-2">
          <div className="flex-1 flex gap-2">
            <input
              value={currentPath}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
              placeholder={t('explorer.input_path')}
              className="flex-1 px-4 py-2 rounded-lg border border-white/60 bg-white/80 text-sm text-slate-700 select-text"
            />
            <button
              onClick={() => {
                void handleCopyCurrentPath();
              }}
              title={t('explorer.copy_path')}
              className="px-3 py-2 rounded-lg bg-white border border-white/60 text-xs font-semibold text-slate-600 hover:text-primary"
            >
              <span className="material-symbols-outlined text-base leading-none">content_copy</span>
            </button>
          </div>
          <input
            value={searchTerm}
            onChange={(event) => {
              const nextValue = event.target.value;
              setSearchTerm(nextValue);
              if (!nextValue.trim()) {
                void loadDirectory(currentPath || undefined);
              }
            }}
            placeholder={t('explorer.search')}
            className="w-64 px-4 py-2 rounded-lg border border-white/60 bg-white/80 text-sm"
          />
        </div>
        <div className="text-[11px] text-slate-500 px-1">
          {t('explorer.current_relative')}: /{relativePath}
        </div>
        {isSearching && <div className="text-[11px] text-slate-500 px-1">{t('explorer.search_nested_hint')}</div>}

        {(isLoading || isActionLoading || isSavingOrder) && (
          <div className="text-xs text-slate-500">
            {isLoading ? t('explorer.loading') : isSavingOrder ? t('common.loading') : t('explorer.opening')}
          </div>
        )}

        {error && (
          <div className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {viewMode === ViewMode.Grid ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {files.map((file) => {
              const isDragging = draggingFileId === file.id;
              const isDragOver = dragOverFileId === file.id && draggingFileId !== file.id;
              return (
                <div
                  key={file.id}
                  data-file-card-id={file.id}
                  onPointerEnter={() => {
                    if (!draggingFileId || draggingFileId === file.id) {
                      return;
                    }
                    const changed = handleReorderFiles(draggingFileId, file.id);
                    if (changed) {
                      setDragOverFileId(file.id);
                    }
                  }}
                  onClick={(event) => handleSelectFile(event, file)}
                  onDoubleClick={() => {
                    void openFile(file);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!selectedIdSet.has(file.id)) {
                      applySingleSelection(file.id);
                    }
                    setContextMenu({ x: event.clientX, y: event.clientY, fileId: file.id });
                  }}
                  className={`group rounded-3xl border cursor-pointer bg-gradient-to-b from-white to-slate-50/90 shadow-[0_16px_40px_-34px_rgba(15,23,42,0.8)] hover:-translate-y-0.5 hover:shadow-[0_20px_40px_-30px_rgba(59,130,246,0.55)] transition-all relative overflow-hidden ${
                    selectedIdSet.has(file.id)
                      ? 'border-primary/60 ring-2 ring-primary/20'
                      : 'border-slate-200/80'
                  } ${isDragging ? 'opacity-60 scale-[0.98]' : ''} ${isDragOver ? 'ring-2 ring-primary/50' : ''}`}
                >
                  <div className="p-4 pb-3">
                    <div className="flex items-start justify-between">
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <span className="material-symbols-outlined text-[13px]">
                          {file.type === FileType.Folder ? 'folder' : 'description'}
                        </span>
                        {file.type === FileType.Folder ? t('explorer.type_folder') : t('explorer.type_file')}
                      </span>
                      <button
                        type="button"
                        disabled={!canReorder || isSearching || isSavingOrder || isLoading}
                        onPointerDown={(event) => beginPointerDrag(event, file.id)}
                        onClick={(event) => event.stopPropagation()}
                        className="size-7 rounded-lg bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600 cursor-grab active:cursor-grabbing flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                        title={t('apps.drag_reorder')}
                      >
                        <span className="material-symbols-outlined text-sm">drag_indicator</span>
                      </button>
                    </div>
                    <div className="size-14 rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200/80 flex items-center justify-center mx-auto mt-5 mb-4 shadow-inner">
                      <FileIcon type={file.type} />
                    </div>
                    <p className="text-[17px] leading-6 font-bold text-center truncate text-slate-800">
                      {file.name}
                    </p>
                    {file.relativePath && file.relativePath !== file.name && (
                      <p className="text-[11px] text-center text-slate-400 truncate mt-1">/{file.relativePath}</p>
                    )}
                    <p className="text-[11px] text-center text-slate-500 mt-2 font-semibold">
                      {file.itemCount !== undefined ? `${file.itemCount} ${t('explorer.items')}` : file.size ?? '--'}
                    </p>
                  </div>
                  <div className="border-t border-slate-100 bg-white/70 px-4 py-3 space-y-1">
                    <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[13px] text-slate-400">schedule</span>
                      {t('explorer.created_at')}: {file.dateCreated ?? '--'}
                    </p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[13px] text-slate-400">update</span>
                      {t('explorer.updated_at')}: {file.dateModified}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-white/70 bg-white/60">
            <div className="grid grid-cols-12 px-4 py-2 border-b border-white/70 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <div className="col-span-5">{t('explorer.name')}</div>
              <div className="col-span-3">{t('explorer.created_at')}</div>
              <div className="col-span-3">{t('explorer.updated_at')}</div>
              <div className="col-span-1 text-right">{t('explorer.size')}</div>
            </div>
            {files.map((file) => {
              const isDragging = draggingFileId === file.id;
              const isDragOver = dragOverFileId === file.id && draggingFileId !== file.id;
              return (
                <div
                  key={file.id}
                  data-file-card-id={file.id}
                  onPointerEnter={() => {
                    if (!draggingFileId || draggingFileId === file.id) {
                      return;
                    }
                    const changed = handleReorderFiles(draggingFileId, file.id);
                    if (changed) {
                      setDragOverFileId(file.id);
                    }
                  }}
                  onClick={(event) => handleSelectFile(event, file)}
                  onDoubleClick={() => {
                    void openFile(file);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!selectedIdSet.has(file.id)) {
                      applySingleSelection(file.id);
                    }
                    setContextMenu({ x: event.clientX, y: event.clientY, fileId: file.id });
                  }}
                  className={`grid grid-cols-12 px-4 py-3 border-b border-white/70 text-sm cursor-pointer items-center transition-colors ${
                    selectedIdSet.has(file.id) ? 'bg-primary/10' : 'hover:bg-white/80'
                  } ${isDragging ? 'opacity-60' : ''} ${isDragOver ? 'ring-2 ring-primary/50' : ''}`}
                >
                  <div className="col-span-5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canReorder || isSearching || isSavingOrder || isLoading}
                      onPointerDown={(event) => beginPointerDrag(event, file.id)}
                      onClick={(event) => event.stopPropagation()}
                      className="size-6 rounded-md bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600 cursor-grab active:cursor-grabbing flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                      title={t('apps.drag_reorder')}
                    >
                      <span className="material-symbols-outlined text-sm">drag_indicator</span>
                    </button>
                    <FileIcon type={file.type} />
                    <div className="min-w-0">
                      <span className="block truncate">{file.name}</span>
                      {file.relativePath && file.relativePath !== file.name && (
                        <span className="block text-[10px] text-slate-400 truncate">/{file.relativePath}</span>
                      )}
                    </div>
                  </div>
                  <div className="col-span-3 text-[12px] text-slate-500">{file.dateCreated ?? '--'}</div>
                  <div className="col-span-3 text-[12px] text-slate-500">{file.dateModified}</div>
                  <div className="col-span-1 text-right text-slate-500">
                    {file.itemCount !== undefined ? `${file.itemCount}` : file.size ?? '--'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <footer className="h-10 border-t border-white/20 bg-white/30 flex items-center justify-between px-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
        <div className="flex gap-4">
          <span>
            {files.length} {t('explorer.items')}
          </span>
          <span>
            {selectedIds.length} {t('explorer.selected')}
          </span>
          <span className="normal-case text-slate-400">{t('explorer.multi_select_hint')}</span>
          {hasPendingOrder && <span className="text-amber-600 normal-case">{t('common.save')} *</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled={!canReorder || !hasPendingOrder || isSavingOrder || isLoading}
            onClick={() => {
              void handleSaveOrder();
            }}
            className="px-2 py-1 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-700 disabled:opacity-50"
          >
            {isSavingOrder ? t('common.loading') : t('common.save')}
          </button>
          <button
            disabled={!selectedFile || isActionLoading}
            onClick={() => {
              void openSelectedWithSystem();
            }}
            className="px-2 py-1 rounded bg-white/70 border border-white/60 text-[10px] disabled:opacity-50"
          >
            {t('common.open_with_system')}
          </button>
        </div>
      </footer>

      {contextMenu && (
        <div
          className="fixed z-50 min-w-[220px] rounded-xl bg-white border border-white/80 shadow-xl py-1.5"
          style={{ top: contextMenu.y, left: contextMenu.x }}
        >
          {contextMenuFile && contextMenuSelectionPaths.length === 1 && (
            <>
              <button
                onClick={() => {
                  void openFile(contextMenuFile);
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-base">open_in_new</span>
                {t('ctx.open')}
              </button>
              <button
                onClick={() => {
                  void openPathWithSystem(contextMenuFile.id);
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-base">open_in_browser</span>
                {t('ctx.open_with_system')}
              </button>
              <div className="my-1 h-px bg-slate-100" />
            </>
          )}

          <button
            disabled={contextMenuSelectionPaths.length === 0}
            onClick={() => {
              void prepareClipboard('copy', contextMenu?.fileId ?? null);
            }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-base">content_copy</span>
            {t('explorer.copy')}
          </button>
          <button
            disabled={contextMenuSelectionPaths.length === 0}
            onClick={() => {
              void prepareClipboard('cut', contextMenu?.fileId ?? null);
            }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-base">content_cut</span>
            {t('explorer.cut')}
          </button>
          <button
            disabled={!canPaste}
            onClick={() => {
              void handlePasteToCurrentPath();
            }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-base">content_paste</span>
            {t('explorer.paste')}
          </button>
          <div className="my-1 h-px bg-slate-100" />
          <button
            disabled={contextMenuSelectionPaths.length === 0}
            onClick={() => {
              void handleDeleteSelection(contextMenu?.fileId ?? null);
            }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-red-50 text-red-600 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-base">delete</span>
            {t('explorer.delete')}
          </button>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm flex items-center justify-center p-8">
          <div className="w-full max-w-5xl max-h-[85vh] bg-white rounded-xl border border-white/70 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <div>
                <p className="text-sm font-bold">{preview.file.name}</p>
                <p className="text-xs text-slate-400">/{previewRelativePath}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    void openPathWithSystem(preview.result.path);
                  }}
                  className="px-3 py-1.5 rounded border border-slate-200 text-xs"
                >
                  {t('common.open_with_system')}
                </button>
                <button onClick={() => setPreview(null)} className="size-8 rounded-full hover:bg-slate-100">
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-50">
              {preview.result.kind === 'text' && (
                <pre className="text-xs whitespace-pre-wrap break-words font-mono bg-white border border-slate-100 rounded-lg p-4">
                  {preview.result.text ?? ''}
                </pre>
              )}
              {preview.result.kind === 'image' && preview.src && (
                <img
                  src={preview.src}
                  alt={preview.file.name}
                  className="max-w-full max-h-[68vh] mx-auto rounded-lg border border-slate-200"
                />
              )}
              {preview.result.kind === 'image' && !preview.src && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('explorer.preview.image_runtime')} {t('explorer.preview.fallback')}
                </div>
              )}
              {preview.result.kind === 'pdf' && preview.src && (
                <iframe
                  src={preview.src}
                  title={preview.file.name}
                  className="w-full min-h-[68vh] rounded-lg border border-slate-200 bg-white"
                />
              )}
              {preview.result.kind === 'pdf' && !preview.src && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('explorer.preview.pdf_runtime')} {t('explorer.preview.fallback')}
                </div>
              )}
              {preview.result.kind === 'media' && preview.src && (
                <div className="bg-white border border-slate-100 rounded-lg p-3">
                  {isVideoMime(preview.result.mime) ? (
                    <video
                      src={preview.src}
                      controls
                      className="w-full max-h-[68vh] rounded-lg border border-slate-200 bg-black"
                    />
                  ) : (
                    <audio src={preview.src} controls className="w-full" />
                  )}
                </div>
              )}
              {preview.result.kind === 'media' && !preview.src && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('explorer.preview.doc_runtime')} {t('explorer.preview.fallback')}
                </div>
              )}
              {preview.result.kind === 'unsupported' && canUseDocViewer && preview.src && (
                <div className="bg-white border border-slate-100 rounded-lg p-3">
                  <DocViewer
                    documents={[
                      {
                        uri: preview.src,
                        fileName: preview.file.name,
                      },
                    ]}
                    pluginRenderers={DocViewerRenderers}
                    prefetchMethod="GET"
                    style={{ minHeight: '68vh' }}
                    config={{
                      header: { disableHeader: true, disableFileName: true, retainURLParams: false },
                    }}
                  />
                </div>
              )}
              {preview.result.kind === 'unsupported' && (!canUseDocViewer || !preview.src) && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('explorer.preview.doc_runtime')} {t('explorer.preview.fallback')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

function toRelativePath(currentPath: string, rootPath: string): string {
  const current = normalizePath(currentPath);
  const root = normalizePath(rootPath);
  if (!current) return '';
  if (!root || current === root) return '';
  if (current.startsWith(`${root}/`)) {
    return current.slice(root.length + 1);
  }
  return current;
}

function splitRelativePath(path: string): Array<{ label: string; relative: string }> {
  const normalized = normalizePath(path);
  if (!normalized) return [];
  const parts = normalized.split('/').filter(Boolean);
  let cursor = '';
  return parts.map((part) => {
    cursor = cursor ? `${cursor}/${part}` : part;
    return { label: part, relative: cursor };
  });
}

function joinPath(rootPath: string, relativePath: string): string {
  const root = normalizePath(rootPath);
  const relative = normalizePath(relativePath);
  if (!root) return relative;
  if (!relative) return root;
  return `${root}/${relative}`;
}

function getParentPath(currentPath: string, rootPath: string): string | null {
  const current = normalizePath(currentPath);
  const root = normalizePath(rootPath);
  if (!current || (root && current === root)) return null;
  const index = current.lastIndexOf('/');
  if (index <= 0) return null;
  const parent = current.slice(0, index);
  if (!parent) return null;
  if (root && parent.length < root.length) return root;
  return parent;
}

function getFileExtension(fileName: string): string {
  const match = /\.([^.]+)$/.exec(fileName);
  return match ? match[1].toLowerCase() : '';
}

function isVideoMime(mime: string | undefined): boolean {
  const value = mime?.toLowerCase().trim();
  return Boolean(value && value.startsWith('video/'));
}

function autoScrollByPointer(container: HTMLElement | null, clientY: number): boolean {
  if (!container) {
    return false;
  }

  const rect = container.getBoundingClientRect();
  if (rect.height <= 0) {
    return false;
  }

  let delta = 0;
  const topTrigger = rect.top + DRAG_EDGE_SCROLL_ZONE_PX;
  const bottomTrigger = rect.bottom - DRAG_EDGE_SCROLL_ZONE_PX;

  if (clientY < topTrigger) {
    const intensity = (topTrigger - clientY) / DRAG_EDGE_SCROLL_ZONE_PX;
    delta = -Math.ceil(Math.max(2, DRAG_EDGE_SCROLL_MAX_STEP_PX * intensity));
  } else if (clientY > bottomTrigger) {
    const intensity = (clientY - bottomTrigger) / DRAG_EDGE_SCROLL_ZONE_PX;
    delta = Math.ceil(Math.max(2, DRAG_EDGE_SCROLL_MAX_STEP_PX * intensity));
  }

  if (delta === 0) {
    return false;
  }

  const previous = container.scrollTop;
  container.scrollTop += delta;
  return container.scrollTop !== previous;
}

function reorderFilesByVisibleSubset(
  allFiles: FileItem[],
  visibleFiles: FileItem[],
  sourceId: string,
  targetId: string,
): FileItem[] | null {
  const sourceIndex = visibleFiles.findIndex((item) => item.id === sourceId);
  const targetIndex = visibleFiles.findIndex((item) => item.id === targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
    return null;
  }

  const nextVisible = [...visibleFiles];
  const [moved] = nextVisible.splice(sourceIndex, 1);
  nextVisible.splice(targetIndex, 0, moved);

  const visibleMap = new Map(nextVisible.map((item) => [item.id, item] as const));
  const queue = [...nextVisible];
  return allFiles.map((item) => {
    if (!visibleMap.has(item.id)) {
      return item;
    }
    return queue.shift() ?? item;
  });
}

export default FileExplorer;
