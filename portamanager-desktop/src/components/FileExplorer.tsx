import React, { useCallback, useEffect, useMemo, useState } from 'react';
import DocViewer, { DocViewerRenderers } from '@cyntler/react-doc-viewer';
import { FileType, ViewMode, type FileItem } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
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

  const [viewMode, setViewMode] = useState<ViewMode>(ViewMode.Grid);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
        setHasPendingOrder(false);
      } catch (loadError) {
        setFiles([]);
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

  const relativePath = useMemo(() => toRelativePath(currentPath, rootPath), [currentPath, rootPath]);
  const breadcrumbs = useMemo(() => splitRelativePath(relativePath), [relativePath]);
  const selectedFile = useMemo(
    () => files.find((file) => file.id === selectedId) ?? null,
    [files, selectedId],
  );

  const openFile = useCallback(
    async (file: FileItem) => {
      setSelectedId(file.id);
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
            result.kind === 'image' || result.kind === 'pdf' || result.kind === 'unsupported'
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
    if (!selectedFile) return;
    setIsActionLoading(true);
    try {
      await openPathWithSystem(selectedFile.id);
    } catch (openError) {
      setError(
        t('explorer.error.system_open_failed', {
          message: formatErrorMessage(openError),
        }),
      );
    } finally {
      setIsActionLoading(false);
    }
  }, [formatErrorMessage, selectedFile, t]);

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

  const handleReorderFiles = useCallback(
    (sourceId: string, targetId: string) => {
      if (!canReorder) {
        return;
      }

      const nextFiles = reorderFilesByVisibleSubset(files, files, sourceId, targetId);
      if (!nextFiles) {
        return;
      }

      setFiles(nextFiles);
      setHasPendingOrder(true);
    },
    [canReorder, files],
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
      if ((event.key === 'Backspace' || (event.altKey && event.key === 'ArrowUp')) && parentPath) {
        event.preventDefault();
        void navigateToPath(parentPath);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigateToPath, parentPath]);

  const contextMenuFile = useMemo(
    () => files.find((file) => file.id === contextMenu?.fileId) ?? null,
    [contextMenu?.fileId, files],
  );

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

      <div className="p-6 space-y-4">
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
                  draggable={canReorder}
                  onDragStart={(event) => {
                    if (!canReorder) return;
                    setDraggingFileId(file.id);
                    setDragOverFileId(file.id);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', file.id);
                  }}
                  onDragOver={(event) => {
                    if (!canReorder) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    const sourceId = draggingFileId ?? event.dataTransfer.getData('text/plain');
                    if (sourceId && sourceId !== file.id) {
                      handleReorderFiles(sourceId, file.id);
                    }
                    if (dragOverFileId !== file.id) {
                      setDragOverFileId(file.id);
                    }
                  }}
                  onDrop={(event) => {
                    if (!canReorder) return;
                    event.preventDefault();
                    setDraggingFileId(null);
                    setDragOverFileId(null);
                  }}
                  onDragEnd={() => {
                    setDraggingFileId(null);
                    setDragOverFileId(null);
                  }}
                  onClick={() => setSelectedId(file.id)}
                  onDoubleClick={() => {
                    void openFile(file);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setSelectedId(file.id);
                    setContextMenu({ x: event.clientX, y: event.clientY, fileId: file.id });
                  }}
                  className={`rounded-2xl border p-4 cursor-pointer bg-white/80 shadow-sm hover:shadow-md transition-all ${
                    selectedId === file.id ? 'border-primary ring-2 ring-primary/20' : 'border-white/70'
                  } ${isDragging ? 'opacity-60 scale-[0.98]' : ''} ${isDragOver ? 'ring-2 ring-primary/50' : ''}`}
                >
                  <div className="size-12 rounded-lg bg-slate-100 flex items-center justify-center mx-auto mb-3">
                    <FileIcon type={file.type} />
                  </div>
                  <p className="text-sm font-semibold text-center truncate">{file.name}</p>
                  {file.relativePath && file.relativePath !== file.name && (
                    <p className="text-[10px] text-center text-slate-400 truncate mt-1">/{file.relativePath}</p>
                  )}
                  <p className="text-[10px] text-center text-slate-500 mt-1">
                    {file.itemCount !== undefined ? `${file.itemCount} ${t('explorer.items')}` : file.size ?? '--'}
                  </p>
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-1">
                    <p className="text-[10px] text-slate-400">
                      {t('explorer.created_at')}: {file.dateCreated ?? '--'}
                    </p>
                    <p className="text-[10px] text-slate-400">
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
                  draggable={canReorder}
                  onDragStart={(event) => {
                    if (!canReorder) return;
                    setDraggingFileId(file.id);
                    setDragOverFileId(file.id);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', file.id);
                  }}
                  onDragOver={(event) => {
                    if (!canReorder) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    const sourceId = draggingFileId ?? event.dataTransfer.getData('text/plain');
                    if (sourceId && sourceId !== file.id) {
                      handleReorderFiles(sourceId, file.id);
                    }
                    if (dragOverFileId !== file.id) {
                      setDragOverFileId(file.id);
                    }
                  }}
                  onDrop={(event) => {
                    if (!canReorder) return;
                    event.preventDefault();
                    setDraggingFileId(null);
                    setDragOverFileId(null);
                  }}
                  onDragEnd={() => {
                    setDraggingFileId(null);
                    setDragOverFileId(null);
                  }}
                  onClick={() => setSelectedId(file.id)}
                  onDoubleClick={() => {
                    void openFile(file);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setSelectedId(file.id);
                    setContextMenu({ x: event.clientX, y: event.clientY, fileId: file.id });
                  }}
                  className={`grid grid-cols-12 px-4 py-3 border-b border-white/70 text-sm cursor-pointer items-center ${
                    selectedId === file.id ? 'bg-primary/10' : ''
                  } ${isDragging ? 'opacity-60' : ''} ${isDragOver ? 'ring-2 ring-primary/50' : ''}`}
                >
                  <div className="col-span-5 flex items-center gap-2">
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
            {selectedId ? 1 : 0} {t('explorer.selected')}
          </span>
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

      {contextMenu && contextMenuFile && (
        <div
          className="fixed z-50 min-w-[180px] rounded-lg bg-white border border-white/70 shadow-md py-1"
          style={{ top: contextMenu.y, left: contextMenu.x }}
        >
          <button
            onClick={() => {
              void openFile(contextMenuFile);
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50"
          >
            {t('ctx.open')}
          </button>
          <button
            onClick={() => {
              void openPathWithSystem(contextMenuFile.id);
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50"
          >
            {t('ctx.open_with_system')}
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
