import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUiFeedback } from '../contexts/UiFeedbackContext';
import { ShelfItem } from '../types';
import { GatewayError, toolboxGateway, type FilePreviewResult } from '../services/ipc';
import {
  copyShelfBundle,
  launchExternalTool,
  openPathWithSystem,
  pickFiles,
  toPreviewSrc,
} from '../services/desktopBridge';

const NOTE_COLORS = ['yellow', 'blue', 'rose', 'green', 'white'] as const;
const MAX_TEXT_COPY_BYTES = 200_000;
const SHELF_COLUMNS = 5;
const EXECUTABLE_EXTENSIONS = new Set(['exe', 'msi', 'bat', 'cmd', 'com', 'ps1']);
const SHORTCUT_EXTENSIONS = new Set(['lnk', 'url', 'website', 'appref-ms']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);
const DOCUMENT_EXTENSIONS = new Set([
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
  'epub',
  'xps',
  'djvu',
]);
const MEDIA_EXTENSIONS = new Set([
  'mp4',
  'mkv',
  'avi',
  'mov',
  'wmv',
  'flv',
  'webm',
  'mp3',
  'wav',
  'flac',
  'aac',
  'ogg',
  'm4a',
]);

interface ExternalPreviewTools {
  documentToolPath: string;
  mediaToolPath: string;
  genericToolPath: string;
}

const DEFAULT_EXTERNAL_PREVIEW_TOOLS: ExternalPreviewTools = {
  documentToolPath: '',
  mediaToolPath: '',
  genericToolPath: '',
};

const NOTE_COLOR_CLASSES: Record<string, string> = {
  yellow: 'bg-yellow-50',
  blue: 'bg-blue-50',
  rose: 'bg-rose-50',
  green: 'bg-green-50',
  white: 'bg-white',
};

interface FileDraft {
  path: string;
  name: string;
  bytes?: number;
}

interface ShelfPreviewState {
  item: ShelfItem;
  result: FilePreviewResult;
  src?: string;
}

const CreamyShelf: React.FC = () => {
  const { t } = useLanguage();
  const { confirm } = useUiFeedback();

  const [items, setItems] = useState<ShelfItem[]>([]);
  const [sortBy, setSortBy] = useState<'time' | 'type'>('time');
  const [isLoading, setIsLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<ShelfPreviewState | null>(null);
  const [externalPreviewTools, setExternalPreviewTools] = useState<ExternalPreviewTools>(
    DEFAULT_EXTERNAL_PREVIEW_TOOLS,
  );
  const dragDepthRef = useRef(0);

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

  const emitShelfUpdated = useCallback(() => {
    window.dispatchEvent(new Event('pm:shelf-updated'));
  }, []);

  const refreshExternalPreviewTools = useCallback(async () => {
    try {
      const items = await toolboxGateway.config.get({
        keys: ['PREVIEW_TOOL_DOC_PATH', 'PREVIEW_TOOL_MEDIA_PATH', 'PREVIEW_TOOL_GENERIC_PATH'],
      });
      setExternalPreviewTools({
        documentToolPath: items.PREVIEW_TOOL_DOC_PATH ?? '',
        mediaToolPath: items.PREVIEW_TOOL_MEDIA_PATH ?? '',
        genericToolPath: items.PREVIEW_TOOL_GENERIC_PATH ?? '',
      });
    } catch {
      // ignore and keep defaults
    }
  }, []);

  const refreshShelf = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const next = await toolboxGateway.shelf.list({ sortBy });
      setItems(next);
    } catch (loadError) {
      setError(formatErrorMessage(loadError));
    } finally {
      setIsLoading(false);
    }
  }, [formatErrorMessage, sortBy]);

  useEffect(() => {
    void refreshShelf();
  }, [refreshShelf]);

  useEffect(() => {
    void refreshExternalPreviewTools();
    const handleSettingsUpdated = () => {
      void refreshExternalPreviewTools();
    };
    window.addEventListener('pm:settings-updated', handleSettingsUpdated);
    return () => {
      window.removeEventListener('pm:settings-updated', handleSettingsUpdated);
    };
  }, [refreshExternalPreviewTools]);

  useEffect(() => {
    setSelectedItemIds((prev) => prev.filter((id) => items.some((item) => item.id === id)));
  }, [items]);

  const handleDeleteItem = useCallback(
    async (id: string) => {
      setIsActionLoading(true);
      setError(null);
      setSuccess(null);

      try {
        await toolboxGateway.shelf.delete(id);
        await refreshShelf();
        emitShelfUpdated();
      } catch (actionError) {
        setError(formatErrorMessage(actionError));
      } finally {
        setIsActionLoading(false);
      }
    },
    [emitShelfUpdated, formatErrorMessage, refreshShelf],
  );

  const handleClearShelf = useCallback(async () => {
    const isConfirmed = await confirm({
      title: t('shelf.clear'),
      message: t('shelf.confirm_clear'),
      confirmText: t('shelf.clear'),
      cancelText: t('common.cancel'),
      tone: 'danger',
    });

    if (!isConfirmed) {
      return;
    }

    setIsActionLoading(true);
    setError(null);
    setSuccess(null);

    try {
      await toolboxGateway.shelf.clear();
      await refreshShelf();
      emitShelfUpdated();
    } catch (actionError) {
      setError(formatErrorMessage(actionError));
    } finally {
      setIsActionLoading(false);
    }
  }, [confirm, emitShelfUpdated, formatErrorMessage, refreshShelf, t]);

  const addFilesToShelf = useCallback(
    async (files: FileDraft[]) => {
      const normalizedInput = files
        .map((file) => ({
          ...file,
          path: file.path.trim(),
        }))
        .filter((file) => file.path.length > 0);
      if (normalizedInput.length === 0) return;

      const seenPaths = new Set<string>();
      const uniqueInput = normalizedInput.filter((file) => {
        const key = normalizeFilePath(file.path);
        if (seenPaths.has(key)) return false;
        seenPaths.add(key);
        return true;
      });

      const existingFilePaths = new Set(
        items
          .filter((item) => item.type === 'file')
          .map((item) => normalizeFilePath(item.content)),
      );
      const toAdd = uniqueInput.filter((file) => !existingFilePaths.has(normalizeFilePath(file.path)));
      const skippedCount = normalizedInput.length - toAdd.length;

      if (toAdd.length === 0) {
        setSuccess(
          skippedCount > 0
            ? `${t('shelf.add_files_success', { count: 0 })} (ignored ${skippedCount} duplicate file(s))`
            : t('shelf.add_files_success', { count: 0 }),
        );
        return;
      }

      setIsActionLoading(true);
      setError(null);
      setSuccess(null);

      try {
        for (const file of toAdd) {
          await toolboxGateway.shelf.upsert({
            type: 'file',
            title: file.name || getFileName(file.path),
            content: file.path,
            timestamp: Date.now(),
            rotation: Number((Math.random() * 6 - 3).toFixed(2)),
            color: 'white',
            bytes: file.bytes,
          });
        }
        await refreshShelf();
        emitShelfUpdated();
        setSuccess(
          skippedCount > 0
            ? `${t('shelf.add_files_success', { count: toAdd.length })} (ignored ${skippedCount} duplicate file(s))`
            : t('shelf.add_files_success', { count: toAdd.length }),
        );
      } catch (upsertError) {
        setError(t('shelf.add_files_error', { message: formatErrorMessage(upsertError) }));
      } finally {
        setIsActionLoading(false);
      }
    },
    [emitShelfUpdated, formatErrorMessage, items, refreshShelf, t],
  );

  const handleAddFilesFromDialog = useCallback(async () => {
    try {
      const selected = await pickFiles({ multiple: true });
      if (!selected || selected.length === 0) return;
      const drafts: FileDraft[] = selected.map((path) => ({
        path,
        name: getFileName(path),
      }));
      await addFilesToShelf(drafts);
    } catch (pickError) {
      setError(t('shelf.add_files_error', { message: formatErrorMessage(pickError) }));
    }
  }, [addFilesToShelf, formatErrorMessage, t]);

  const copyItemsToClipboard = useCallback(
    async (targetItems: ShelfItem[]) => {
      if (targetItems.length === 0) {
        setError(t('shelf.copy_error_empty'));
        return;
      }

      const fileItems = targetItems.filter((item) => item.type === 'file' && item.content.trim().length > 0);
      const noteItems = targetItems.filter((item) => item.type === 'note' && item.content.trim().length > 0);
      const imageItems = targetItems.filter((item) => item.type === 'image' && item.content.trim().length > 0);

      try {
        if (fileItems.length > 0 && (noteItems.length > 0 || imageItems.length > 0)) {
          const textEntries = [
            ...noteItems.map((item, index) => ({
              name: `note_${index + 1}_${safeBundleName(item.title || 'note')}.txt`,
              content: item.content,
            })),
            ...imageItems.map((item, index) => ({
              name: `image_${index + 1}_${safeBundleName(item.title || 'image')}.url`,
              content: item.content,
            })),
          ];
          const result = await copyShelfBundle({
            filePaths: fileItems.map((item) => item.content),
            textEntries,
            saveAsZip: true,
          });
          if (!result || result.mode === 'cancelled') {
            return;
          }
          setSuccess(t('shelf.copy_success_zip_saved'));
          return;
        }

        if (fileItems.length >= 2 || imageItems.length > 0) {
          const textEntries = [
            ...noteItems.map((item, index) => ({
              name: `note_${index + 1}_${safeBundleName(item.title || 'note')}.txt`,
              content: item.content,
            })),
            ...imageItems.map((item, index) => ({
              name: `image_${index + 1}_${safeBundleName(item.title || 'image')}.url`,
              content: item.content,
            })),
          ];
          const result = await copyShelfBundle({
            filePaths: fileItems.map((item) => item.content),
            textEntries,
            saveAsZip: true,
          });
          if (!result || result.mode === 'cancelled') {
            return;
          }
          setSuccess(t('shelf.copy_success_zip_saved'));
          return;
        }

        if (fileItems.length === 1 && targetItems.length === 1) {
          await copyShelfBundle({
            filePaths: [fileItems[0].content],
          });
          setSuccess(t('shelf.copy_success_file'));
          return;
        }

        const textPayload =
          noteItems.length === 1 && targetItems.length === 1
            ? noteItems[0].content
            : noteItems.map((item) => `${item.title}\n${item.content}`).join('\n\n----------------\n\n');

        if (!textPayload.trim()) {
          setError(t('shelf.copy_error_empty'));
          return;
        }

        const textBytes = new TextEncoder().encode(textPayload).length;
        if (textBytes > MAX_TEXT_COPY_BYTES) {
          setError(t('shelf.copy_error_large'));
          return;
        }

        await copyShelfBundle({
          filePaths: [],
          text: textPayload,
          maxTextBytes: MAX_TEXT_COPY_BYTES,
        });
        setSuccess(t('shelf.copy_success_text'));
      } catch (copyError) {
        setError(t('shelf.copy_error_failed', { message: formatErrorMessage(copyError) }));
      }
    },
    [formatErrorMessage, t],
  );

  const handleCopyAll = useCallback(async () => {
    setError(null);
    setSuccess(null);
    await copyItemsToClipboard(items);
  }, [copyItemsToClipboard, items]);

  const handleCopySelected = useCallback(async () => {
    setError(null);
    setSuccess(null);
    const selected = items.filter((item) => selectedItemIds.includes(item.id));
    await copyItemsToClipboard(selected);
  }, [copyItemsToClipboard, items, selectedItemIds]);

  const handleDeleteSelected = useCallback(async () => {
    if (selectedItemIds.length === 0) {
      return;
    }

    const isConfirmed = await confirm({
      title: t('common.delete'),
      message: `${t('common.delete')} ${selectedItemIds.length} item(s)?`,
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
      tone: 'danger',
    });
    if (!isConfirmed) {
      return;
    }

    setIsActionLoading(true);
    setError(null);
    setSuccess(null);

    try {
      await Promise.all(selectedItemIds.map((id) => toolboxGateway.shelf.delete(id)));
      setSelectedItemIds([]);
      setIsBatchMode(false);
      await refreshShelf();
      emitShelfUpdated();
    } catch (deleteError) {
      setError(t('shelf.error.action_failed', { message: formatErrorMessage(deleteError) }));
    } finally {
      setIsActionLoading(false);
    }
  }, [confirm, emitShelfUpdated, formatErrorMessage, refreshShelf, selectedItemIds, t]);

  const toggleSelectItem = useCallback((id: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id],
    );
  }, []);

  const handlePreviewItem = useCallback(
    async (item: ShelfItem) => {
      setError(null);
      setSuccess(null);

      if (item.type === 'note') {
        setPreview({
          item,
          result: {
            kind: 'text',
            path: item.id,
            text: item.content,
            mime: 'text/plain',
          },
        });
        return;
      }

      if (item.type === 'image') {
        setPreview({
          item,
          result: {
            kind: 'image',
            path: item.content,
            mime: 'image/*',
          },
          src: toPreviewSrc(item.content) || item.content,
        });
        return;
      }

      if (item.type !== 'file' || !item.content.trim()) {
        return;
      }

      if (isExecutablePath(item.content) || isShortcutPath(item.content)) {
        setIsActionLoading(true);
        try {
          await openPathWithSystem(item.content);
        } catch (openError) {
          setError(t('shelf.preview_error', { message: formatErrorMessage(openError) }));
        } finally {
          setIsActionLoading(false);
        }
        return;
      }

      if (isImagePath(item.content)) {
        setPreview({
          item,
          result: {
            kind: 'image',
            path: item.content,
            mime: 'image/*',
          },
          src: toPreviewSrc(item.content) || item.content,
        });
        return;
      }

      const externalToolPath = resolveExternalPreviewTool(item.content, externalPreviewTools);
      if (externalToolPath) {
        setIsActionLoading(true);
        try {
          const launched = await launchExternalTool(externalToolPath, [item.content]);
          if (launched) {
            return;
          }
        } catch (launchError) {
          setError(t('shelf.preview_error', { message: formatErrorMessage(launchError) }));
          return;
        } finally {
          setIsActionLoading(false);
        }
      }

      setIsActionLoading(true);
      try {
        const result = await toolboxGateway.file.preview(item.content, 300_000);
        setPreview({
          item,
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
        setError(t('shelf.preview_error', { message: formatErrorMessage(previewError) }));
      } finally {
        setIsActionLoading(false);
      }
    },
    [externalPreviewTools, formatErrorMessage, t],
  );

  const handleCopyTextContent = useCallback(
    async (item: ShelfItem) => {
      let textPayload = '';
      if (item.type === 'note') {
        textPayload = item.content;
      } else if (item.type === 'file') {
        const previewResult = await toolboxGateway.file.preview(item.content, MAX_TEXT_COPY_BYTES);
        if (previewResult.kind !== 'text' || !previewResult.text?.trim()) {
          throw new Error(t('shelf.preview_unsupported'));
        }
        textPayload = previewResult.text;
      } else {
        throw new Error(t('shelf.preview_unsupported'));
      }

      await copyShelfBundle({
        filePaths: [],
        text: textPayload,
        maxTextBytes: MAX_TEXT_COPY_BYTES,
      });
      setSuccess(t('shelf.copy_success_text'));
    },
    [t],
  );

  useEffect(() => {
    const handlePaste = async (event: ClipboardEvent) => {
      const clipboardData = event.clipboardData;
      if (!clipboardData) {
        return;
      }

      const text = clipboardData.getData('text');
      if (!text || !text.trim()) {
        return;
      }

      event.preventDefault();
      setIsActionLoading(true);
      setError(null);
      setSuccess(null);

      const color = NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)];
      const rotation = Number((Math.random() * 6 - 3).toFixed(2));

      try {
        await toolboxGateway.shelf.upsert({
          type: 'note',
          title: `${t('shelf.item_note')} ${new Date().toLocaleTimeString()}`,
          content: text,
          timestamp: Date.now(),
          rotation,
          color,
        });
        await refreshShelf();
        emitShelfUpdated();
      } catch (pasteError) {
        setError(formatErrorMessage(pasteError));
      } finally {
        setIsActionLoading(false);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [emitShelfUpdated, formatErrorMessage, refreshShelf, t]);

  const sortedItems = useMemo(() => {
    const next = [...items];
    if (sortBy === 'type') {
      return next.sort((a, b) => a.type.localeCompare(b.type) || b.timestamp - a.timestamp);
    }
    return next.sort((a, b) => b.timestamp - a.timestamp);
  }, [items, sortBy]);

  const selectedItemSet = useMemo(() => new Set(selectedItemIds), [selectedItemIds]);

  const shelfRows = useMemo(() => {
    const rowCount = Math.max(2, Math.ceil(sortedItems.length / SHELF_COLUMNS));
    return Array.from({ length: rowCount }, (_, rowIndex) =>
      sortedItems.slice(rowIndex * SHELF_COLUMNS, rowIndex * SHELF_COLUMNS + SHELF_COLUMNS),
    );
  }, [sortedItems]);

  const getIcon = (type: ShelfItem['type']) => {
    switch (type) {
      case 'note':
        return 'sticky_note_2';
      case 'image':
        return 'image';
      default:
        return 'description';
    }
  };

  const formatTime = (ms: number) => {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const addDroppedPaths = useCallback(
    (paths: string[]) => {
      const drafts = paths
        .map((path) => path.trim())
        .filter((path) => path.length > 0)
        .map<FileDraft>((path) => ({
          path,
          name: getFileName(path),
        }));
      if (drafts.length > 0) {
        void addFilesToShelf(drafts);
      }
    },
    [addFilesToShelf],
  );

  const onDropFiles = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragActive(false);
      dragDepthRef.current = 0;

      const fileList = Array.from(event.dataTransfer.files ?? []);
      const draftsFromFileList = fileList
        .map<FileDraft | null>((file) => {
          const withPath = file as File & { path?: string };
          const path = withPath.path?.trim();
          if (!path) return null;
          return {
            path,
            name: file.name || getFileName(path),
            bytes: Number.isFinite(file.size) ? file.size : undefined,
          };
        })
        .filter((item): item is FileDraft => item !== null);

      if (draftsFromFileList.length > 0) {
        void addFilesToShelf(draftsFromFileList);
        return;
      }

      const uriList = event.dataTransfer.getData('text/uri-list');
      if (uriList.trim()) {
        const paths = parseFileUriList(uriList);
        if (paths.length > 0) {
          addDroppedPaths(paths);
        }
      }
    },
    [addDroppedPaths, addFilesToShelf],
  );

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let isDisposed = false;

    const registerNativeDrop = async () => {
      if (!isTauriRuntime()) {
        return;
      }

      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        if (isDisposed) return;

        unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') {
            setIsDragActive(true);
            return;
          }
          if (payload.type === 'leave') {
            setIsDragActive(false);
            dragDepthRef.current = 0;
            return;
          }
          if (payload.type === 'drop') {
            setIsDragActive(false);
            dragDepthRef.current = 0;
            addDroppedPaths(payload.paths);
          }
        });
      } catch {
        // Ignore native drag-drop listener failure in browser/mock runtime.
      }
    };

    void registerNativeDrop();

    return () => {
      isDisposed = true;
      if (unlisten) {
        unlisten();
      }
    };
  }, [addDroppedPaths]);

  useEffect(() => {
    const preventDefaultDrop = (event: DragEvent) => {
      event.preventDefault();
    };

    window.addEventListener('dragover', preventDefaultDrop);
    window.addEventListener('drop', preventDefaultDrop);
    return () => {
      window.removeEventListener('dragover', preventDefaultDrop);
      window.removeEventListener('drop', preventDefaultDrop);
    };
  }, []);

  return (
    <div className="flex h-full w-full bg-[#fdfaf6] relative overflow-hidden">
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(#000 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />

      <div className="flex-1 flex flex-col relative z-10">
        <header className="h-24 px-8 flex items-end justify-between pb-6">
          <div>
            <h1 className="text-4xl font-extrabold text-slate-800 tracking-tight">{t('shelf.title')}</h1>
            <p className="text-slate-400 font-medium italic mt-1">{t('shelf.subtitle')}</p>
          </div>
          <div className="flex items-center gap-3">
            {(isLoading || isActionLoading) && (
              <p className="text-xs font-bold text-slate-400 animate-pulse mt-1">
                {isActionLoading ? t('shelf.syncing') : t('shelf.loading')}
              </p>
            )}
            <button
              onClick={() => {
                void handleAddFilesFromDialog();
              }}
              className="px-4 py-2 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600 hover:text-primary hover:border-primary/50 transition-colors shadow-sm"
            >
              {t('shelf.add_files')}
            </button>
          </div>
        </header>

        <div className="flex-1 p-8 pt-0 flex items-stretch justify-center relative">
          <div
            data-shelf-dropzone="true"
            className={`w-full h-full rounded-[44px] border p-6 md:p-8 overflow-y-auto relative transition-all ${
              isDragActive
                ? 'border-primary/60 shadow-[0_0_0_5px_rgba(59,130,246,0.12)]'
                : 'border-[#d8b890]/70'
            }`}
            style={{
              background:
                'linear-gradient(180deg, #f8ead7 0%, #efd8bb 58%, #e4c39c 100%)',
              boxShadow:
                'inset 0 0 0 1px rgba(255,255,255,0.35), inset 0 24px 40px rgba(255,255,255,0.28), 0 28px 45px -38px rgba(92,54,20,0.58)',
            }}
            onDragEnter={(event) => {
              event.preventDefault();
              event.stopPropagation();
              dragDepthRef.current += 1;
              setIsDragActive(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsDragActive(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              event.stopPropagation();
              dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
              if (dragDepthRef.current === 0) {
                setIsDragActive(false);
              }
            }}
            onDrop={onDropFiles}
          >
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute left-3 top-3 bottom-3 w-4 rounded-full bg-[#9c6d3f]/40 shadow-[inset_0_0_12px_rgba(0,0,0,0.22)]" />
              <div className="absolute right-3 top-3 bottom-3 w-4 rounded-full bg-[#9c6d3f]/40 shadow-[inset_0_0_12px_rgba(0,0,0,0.22)]" />
            </div>

            {error && (
              <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600 mb-4">
                {t('shelf.error.action_failed', { message: error })}
              </div>
            )}
            {success && (
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700 mb-4">
                {success}
              </div>
            )}

            <div className="relative space-y-8 px-2 md:px-5">
              {shelfRows.map((rowItems, rowIndex) => {
                const showAddTile = rowIndex === shelfRows.length - 1 && rowItems.length < SHELF_COLUMNS;
                return (
                  <div key={`shelf-row-${rowIndex}`} className="relative pb-6">
                    <div
                      className="absolute left-0 right-0 bottom-0 h-5 rounded-full"
                      style={{
                        background:
                          'linear-gradient(180deg, #bb8650 0%, #a46f41 50%, #7f542f 100%)',
                        boxShadow:
                          '0 8px 12px -10px rgba(58,34,14,0.8), inset 0 1px 0 rgba(255,255,255,0.28)',
                      }}
                    />
                    <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-5 pr-2">
                      {rowItems.map((item) => (
                        <div
                          key={item.id}
                          data-shelf-card-id={item.id}
                          onClick={(event) => {
                            if (isBatchMode) {
                              event.preventDefault();
                              toggleSelectItem(item.id);
                              return;
                            }
                            const isCtrlClick = event.ctrlKey || event.metaKey;
                            if (isCtrlClick && (item.type === 'file' || item.type === 'note')) {
                              event.preventDefault();
                              void handleCopyTextContent(item).catch((copyError) => {
                                setError(t('shelf.copy_error_failed', { message: formatErrorMessage(copyError) }));
                              });
                              return;
                            }
                            void handlePreviewItem(item);
                          }}
                          className={`group relative min-h-[180px] rounded-2xl border bg-gradient-to-b from-white to-[#fff7ed] p-4 shadow-[0_18px_26px_-22px_rgba(67,35,5,0.75)] transition-all cursor-pointer ${
                            selectedItemSet.has(item.id)
                              ? 'border-primary ring-2 ring-primary/40'
                              : 'border-white/70 hover:-translate-y-1 hover:shadow-[0_22px_36px_-20px_rgba(67,35,5,0.72)]'
                          }`}
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                        >
                          {isBatchMode && (
                            <div className="absolute -top-2 -left-2 size-7 rounded-full border border-primary/30 bg-white shadow-sm flex items-center justify-center">
                              <span className="material-symbols-outlined text-sm text-primary">
                                {selectedItemSet.has(item.id) ? 'check_circle' : 'radio_button_unchecked'}
                              </span>
                            </div>
                          )}
                          {!isBatchMode && (
                            <div
                              className="absolute -top-3 -right-3 size-8 bg-white rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100 cursor-pointer hover:bg-red-50 text-red-500"
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleDeleteItem(item.id);
                              }}
                            >
                              <span className="material-symbols-outlined text-sm">close</span>
                            </div>
                          )}

                          {item.type === 'note' && (
                            <div
                              className={`h-full rounded-xl ${NOTE_COLOR_CLASSES[item.color] ?? 'bg-yellow-50'} p-3 flex flex-col gap-2`}
                            >
                              <span className="text-[10px] font-bold text-slate-400 uppercase">
                                {t('shelf.item_note')}
                              </span>
                              <p className="text-xs text-slate-700 leading-relaxed break-words line-clamp-6">
                                {item.content}
                              </p>
                            </div>
                          )}

                          {item.type === 'image' && (
                            <div className="h-full flex flex-col">
                              <img
                                src={item.content}
                                alt={item.title}
                                className="w-full h-28 object-cover rounded-xl border border-white/80"
                              />
                              <p className="text-[11px] mt-2 text-slate-600 font-semibold truncate">{item.title}</p>
                            </div>
                          )}

                          {item.type === 'file' && (
                            <div className="h-full flex flex-col items-center justify-center text-center gap-2">
                              <div className="size-14 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-700">
                                <span className="material-symbols-outlined">description</span>
                              </div>
                              <p className="text-xs font-semibold text-slate-700 break-all line-clamp-3">
                                {item.title || getFileName(item.content)}
                              </p>
                            </div>
                          )}
                        </div>
                      ))}

                      {showAddTile && (
                        <button
                          onClick={() => {
                            void handleAddFilesFromDialog();
                          }}
                          className={`min-h-[180px] rounded-2xl border-2 border-dashed flex flex-col items-center justify-center transition-all ${
                            isDragActive
                              ? 'border-primary text-primary bg-white/75'
                              : 'border-amber-300/70 text-amber-700/70 hover:bg-white/50 hover:border-primary/50 hover:text-primary'
                          }`}
                        >
                          <span className="material-symbols-outlined text-4xl mb-2">shelves</span>
                          <span className="text-xs font-bold uppercase tracking-wider">{t('shelf.drop')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="w-80 bg-white/60 backdrop-blur-xl border-l border-white/50 flex flex-col z-20 shadow-xl">
        <div className="h-20 px-6 flex items-center justify-between border-b border-gray-100">
          <h2 className="font-bold text-slate-800">{t('shelf.list_title')}</h2>
          <div className="flex bg-gray-100 rounded-lg p-0.5">
            <button
              onClick={() => setSortBy('time')}
              className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${
                sortBy === 'time' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {t('shelf.sort_time')}
            </button>
            <button
              onClick={() => setSortBy('type')}
              className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${
                sortBy === 'type' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {t('shelf.sort_type')}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {sortedItems.map((item) => (
            <div
              key={item.id}
              data-shelf-list-item-id={item.id}
              onClick={(event) => {
                if (isBatchMode) {
                  event.preventDefault();
                  toggleSelectItem(item.id);
                  return;
                }
                const isCtrlClick = event.ctrlKey || event.metaKey;
                if (isCtrlClick && (item.type === 'file' || item.type === 'note')) {
                  event.preventDefault();
                  void handleCopyTextContent(item).catch((copyError) => {
                    setError(t('shelf.copy_error_failed', { message: formatErrorMessage(copyError) }));
                  });
                  return;
                }
                void handlePreviewItem(item);
              }}
              className={`bg-white p-3 rounded-xl border shadow-sm hover:shadow-md transition-all flex items-start gap-3 group ${
                selectedItemSet.has(item.id)
                  ? 'border-primary ring-1 ring-primary/40'
                  : 'border-gray-100'
              } ${
                item.type === 'file' || item.type === 'image' || item.type === 'note' ? 'cursor-pointer' : ''
              }`}
            >
              {isBatchMode && (
                <span className="material-symbols-outlined text-primary text-lg mt-1">
                  {selectedItemSet.has(item.id) ? 'check_circle' : 'radio_button_unchecked'}
                </span>
              )}
              <div className="size-10 rounded-lg flex items-center justify-center bg-gray-50 text-slate-500">
                <span className="material-symbols-outlined">{getIcon(item.type)}</span>
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-sm text-slate-700 truncate">{item.title}</h4>
                <p className="text-[10px] text-slate-400 mt-0.5">{formatTime(item.timestamp)}</p>
                {item.type === 'note' && (
                  <p className="text-[10px] text-slate-500 mt-1 truncate">{item.content}</p>
                )}
                {item.type === 'file' && (
                  <p className="text-[10px] text-slate-500 mt-1 truncate">{item.content}</p>
                )}
              </div>
              {!isBatchMode && (
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleDeleteItem(item.id);
                  }}
                  className="p-1 hover:bg-red-50 hover:text-red-500 rounded transition-all text-slate-400"
                  title={t('common.delete')}
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              )}
            </div>
          ))}
          {sortedItems.length === 0 && (
            <div className="text-center py-10 text-slate-400">
              <span className="material-symbols-outlined text-4xl mb-2 opacity-50">inbox</span>
              <p className="text-xs">{t('shelf.empty')}</p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-gray-100 bg-white/50">
          <div className="grid grid-cols-2 gap-2">
            <button
              disabled={isBatchMode && selectedItemIds.length === 0}
              onClick={() => {
                if (isBatchMode) {
                  void handleCopySelected();
                } else {
                  void handleCopyAll();
                }
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-slate-600 font-bold rounded-lg hover:bg-gray-50 transition-all text-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-sm">content_copy</span>
              {isBatchMode ? `${t('shelf.copy')} (${selectedItemIds.length})` : t('shelf.copy')}
            </button>
            <button
              disabled={isBatchMode && selectedItemIds.length === 0}
              onClick={() => {
                if (isBatchMode) {
                  void handleDeleteSelected();
                } else {
                  void handleClearShelf();
                }
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-red-500 font-bold rounded-lg hover:bg-red-50 transition-all text-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-sm">delete_sweep</span>
              {isBatchMode ? `${t('common.delete')} (${selectedItemIds.length})` : t('shelf.clear')}
            </button>
            <button
              onClick={() => {
                setIsBatchMode((prev) => {
                  const next = !prev;
                  if (!next) {
                    setSelectedItemIds([]);
                  }
                  return next;
                });
              }}
              className={`col-span-2 flex items-center justify-center gap-2 px-4 py-2 border font-bold rounded-lg transition-all text-xs ${
                isBatchMode
                  ? 'bg-primary text-white border-primary hover:bg-blue-600'
                  : 'bg-white border-gray-200 text-slate-600 hover:bg-gray-50'
              }`}
            >
              <span className="material-symbols-outlined text-sm">
                {isBatchMode ? 'checklist_rtl' : 'checklist'}
              </span>
              {isBatchMode ? 'Exit Batch Mode' : 'Batch Select'}
            </button>
          </div>
        </div>
      </div>

      {preview && (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm flex items-center justify-center p-8">
          <div className="w-full max-w-4xl max-h-[85vh] bg-white rounded-xl border border-white/70 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <div>
                <p className="text-sm font-bold">{preview.item.title || getFileName(preview.item.content)}</p>
                <p className="text-xs text-slate-400">{preview.item.content}</p>
              </div>
              <div className="flex items-center gap-2">
                {(preview.item.type === 'file' || preview.item.type === 'image') && (
                  <button
                    onClick={() => {
                      void openPathWithSystem(preview.result.path || preview.item.content);
                    }}
                    className="px-3 py-1.5 rounded border border-slate-200 text-xs"
                  >
                    {t('common.open_with_system')}
                  </button>
                )}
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
                  alt={preview.item.title}
                  className="max-w-full max-h-[68vh] mx-auto rounded-lg border border-slate-200"
                />
              )}
              {preview.result.kind === 'pdf' && preview.src && (
                <iframe
                  src={preview.src}
                  title={preview.item.title}
                  className="w-full min-h-[68vh] rounded-lg border border-slate-200 bg-white"
                />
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
              {preview.result.kind === 'unsupported' && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('shelf.preview_unsupported')}
                </div>
              )}
              {(preview.result.kind === 'image' ||
                preview.result.kind === 'pdf' ||
                preview.result.kind === 'media') &&
                !preview.src && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('shelf.preview_unsupported')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function getFileName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  return segments.length > 0 ? segments[segments.length - 1] : path;
}

function getPathExtension(path: string): string {
  const fileName = getFileName(path).toLowerCase();
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex < 0 || dotIndex === fileName.length - 1) {
    return '';
  }
  return fileName.slice(dotIndex + 1);
}

function isExecutablePath(path: string): boolean {
  return EXECUTABLE_EXTENSIONS.has(getPathExtension(path));
}

function isShortcutPath(path: string): boolean {
  return SHORTCUT_EXTENSIONS.has(getPathExtension(path));
}

function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.has(getPathExtension(path));
}

function resolveExternalPreviewTool(path: string, tools: ExternalPreviewTools): string | null {
  const ext = getPathExtension(path);
  if (!ext) {
    return normalizeToolPath(tools.genericToolPath);
  }

  if (MEDIA_EXTENSIONS.has(ext)) {
    return (
      normalizeToolPath(tools.mediaToolPath) ??
      normalizeToolPath(tools.genericToolPath)
    );
  }

  if (DOCUMENT_EXTENSIONS.has(ext)) {
    return (
      normalizeToolPath(tools.documentToolPath) ??
      normalizeToolPath(tools.genericToolPath)
    );
  }

  return normalizeToolPath(tools.genericToolPath);
}

function normalizeToolPath(path: string | undefined | null): string | null {
  const trimmed = path?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function parseFileUriList(uriList: string): string[] {
  return uriList
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => {
      if (!line.startsWith('file://')) return '';
      try {
        const url = new URL(line);
        const pathname = decodeURIComponent(url.pathname || '');
        if (!pathname) return '';
        if (/^\/[A-Za-z]:\//.test(pathname)) {
          return pathname.slice(1);
        }
        return pathname;
      } catch {
        return '';
      }
    })
    .filter((path) => path.length > 0);
}

function normalizeFilePath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
}

function isVideoMime(mime: string | undefined): boolean {
  const value = mime?.toLowerCase().trim();
  return Boolean(value && value.startsWith('video/'));
}

function safeBundleName(value: string): string {
  return value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 40) || 'item';
}

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const runtimeWindow = window as Window & {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };

  return Boolean(runtimeWindow.__TAURI_INTERNALS__ ?? runtimeWindow.__TAURI__);
}

export default CreamyShelf;
