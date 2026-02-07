import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { ShelfItem } from '../types';
import { GatewayError, toolboxGateway, type FilePreviewResult } from '../services/ipc';
import { copyShelfBundle, openPathWithSystem, pickFiles, toPreviewSrc } from '../services/desktopBridge';

const NOTE_COLORS = ['yellow', 'blue', 'rose', 'green', 'white'] as const;
const MAX_TEXT_COPY_BYTES = 200_000;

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

  const [items, setItems] = useState<ShelfItem[]>([]);
  const [sortBy, setSortBy] = useState<'time' | 'type'>('time');
  const [isLoading, setIsLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const [preview, setPreview] = useState<ShelfPreviewState | null>(null);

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
    if (!confirm(t('shelf.confirm_clear'))) {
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
  }, [emitShelfUpdated, formatErrorMessage, refreshShelf, t]);

  const addFilesToShelf = useCallback(
    async (files: FileDraft[]) => {
      const valid = files.filter((file) => file.path.trim().length > 0);
      if (valid.length === 0) return;

      setIsActionLoading(true);
      setError(null);
      setSuccess(null);

      try {
        for (const file of valid) {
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
        setSuccess(t('shelf.add_files_success', { count: valid.length }));
      } catch (upsertError) {
        setError(t('shelf.add_files_error', { message: formatErrorMessage(upsertError) }));
      } finally {
        setIsActionLoading(false);
      }
    },
    [emitShelfUpdated, formatErrorMessage, refreshShelf, t],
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

  const handleCopyAll = useCallback(async () => {
    if (items.length === 0) {
      setError(t('shelf.copy_error_empty'));
      return;
    }
    setError(null);
    setSuccess(null);

    const fileItems = items.filter((item) => item.type === 'file' && item.content.trim().length > 0);
    const noteItems = items.filter((item) => item.type === 'note' && item.content.trim().length > 0);
    const imageItems = items.filter((item) => item.type === 'image' && item.content.trim().length > 0);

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

      if (fileItems.length === 1 && items.length === 1) {
        await copyShelfBundle({
          filePaths: [fileItems[0].content],
        });
        setSuccess(t('shelf.copy_success_file'));
        return;
      }

      const textPayload =
        noteItems.length === 1 && items.length === 1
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
  }, [formatErrorMessage, items, t]);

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

      setIsActionLoading(true);
      try {
        const result = await toolboxGateway.file.preview(item.content, 300_000);
        setPreview({
          item,
          result,
          src:
            result.kind === 'image' || result.kind === 'pdf' || result.kind === 'unsupported'
              ? toPreviewSrc(result.path)
              : undefined,
        });
      } catch (previewError) {
        setError(t('shelf.preview_error', { message: formatErrorMessage(previewError) }));
      } finally {
        setIsActionLoading(false);
      }
    },
    [formatErrorMessage, t],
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

  const onDropFiles = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragActive(false);

      const fileList = Array.from(event.dataTransfer.files ?? []);
      const drafts = fileList
        .map<FileDraft | null>((file) => {
          const withPath = file as File & { path?: string };
          const path = withPath.path?.trim() || file.name.trim();
          if (!path) return null;
          return {
            path,
            name: file.name || getFileName(path),
            bytes: Number.isFinite(file.size) ? file.size : undefined,
          };
        })
        .filter((item): item is FileDraft => item !== null);

      if (drafts.length > 0) {
        void addFilesToShelf(drafts);
      }
    },
    [addFilesToShelf],
  );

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

        <div className="flex-1 p-8 pt-0 flex items-center justify-center relative">
          <div
            className={`w-full h-full bg-white/40 backdrop-blur-xl rounded-[40px] border border-white shadow-[inset_0_0_40px_rgba(255,255,255,0.8)] p-12 flex flex-wrap content-start gap-12 overflow-y-auto transition-colors ${
              isDragActive ? 'border-primary/60 bg-primary/5' : ''
            }`}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragActive(true);
            }}
            onDragLeave={() => setIsDragActive(false)}
            onDrop={onDropFiles}
          >
            {error && (
              <div className="w-full rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
                {t('shelf.error.action_failed', { message: error })}
              </div>
            )}
            {success && (
              <div className="w-full rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700">
                {success}
              </div>
            )}

            {items.map((item) => (
              <div
                key={item.id}
                onClick={(event) => {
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
                className={`w-40 h-auto min-h-[160px] bg-white shadow-float p-4 hover:scale-105 transition-all duration-300 group relative flex flex-col ${
                  item.type === 'file' || item.type === 'image' || item.type === 'note'
                    ? 'cursor-pointer'
                    : 'cursor-grab active:cursor-grabbing'
                }`}
                style={{ transform: `rotate(${item.rotation}deg)` }}
              >
                <div
                  className="absolute -top-3 -right-3 size-8 bg-white rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100 cursor-pointer hover:bg-red-50 text-red-500"
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleDeleteItem(item.id);
                  }}
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                </div>

                {item.type === 'note' && (
                  <div
                    className={`flex-1 ${NOTE_COLOR_CLASSES[item.color] ?? 'bg-yellow-50'} p-2 flex flex-col gap-2`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">
                        {t('shelf.item_note')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed break-words">{item.content}</p>
                  </div>
                )}

                {item.type === 'image' && (
                  <div className="flex-1 flex flex-col">
                    <img src={item.content} alt={item.title} className="w-full h-24 object-cover rounded-lg" />
                    <p className="text-[10px] mt-2 text-slate-500 truncate">{item.title}</p>
                  </div>
                )}

                {item.type === 'file' && (
                  <div className="flex-1 flex flex-col items-center justify-center text-center">
                    <div className="size-12 rounded-2xl bg-gray-100 flex items-center justify-center text-slate-500 mb-3">
                      <span className="material-symbols-outlined">description</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-600 break-all">
                      {item.title || getFileName(item.content)}
                    </p>
                  </div>
                )}
              </div>
            ))}

            <div
              className={`w-40 h-40 rounded-3xl border-2 border-dashed flex flex-col items-center justify-center transition-all ${
                isDragActive
                  ? 'border-primary text-primary bg-white/70'
                  : 'border-slate-300 text-slate-300 hover:bg-white/50 hover:border-primary/50 hover:text-primary'
              }`}
            >
              <span className="material-symbols-outlined text-4xl mb-2">add</span>
              <span className="text-xs font-bold uppercase tracking-wider">{t('shelf.drop')}</span>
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
              onClick={(event) => {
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
              className={`bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-all flex items-start gap-3 group ${
                item.type === 'file' || item.type === 'image' || item.type === 'note' ? 'cursor-pointer' : ''
              }`}
            >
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
              onClick={() => {
                void handleCopyAll();
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-slate-600 font-bold rounded-lg hover:bg-gray-50 transition-all text-xs"
            >
              <span className="material-symbols-outlined text-sm">content_copy</span>
              {t('shelf.copy')}
            </button>
            <button
              onClick={() => {
                void handleClearShelf();
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-red-500 font-bold rounded-lg hover:bg-red-50 transition-all text-xs"
            >
              <span className="material-symbols-outlined text-sm">delete_sweep</span>
              {t('shelf.clear')}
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
              {preview.result.kind === 'unsupported' && (
                <div className="text-sm text-slate-500 bg-white border border-slate-100 rounded-lg p-4">
                  {t('shelf.preview_unsupported')}
                </div>
              )}
              {(preview.result.kind === 'image' || preview.result.kind === 'pdf') && !preview.src && (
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

function safeBundleName(value: string): string {
  return value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 40) || 'item';
}

export default CreamyShelf;
