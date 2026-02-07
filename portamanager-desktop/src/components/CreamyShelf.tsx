import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { ShelfItem } from '../types';
import { GatewayError, getGatewayMode, toolboxGateway } from '../services/ipc';

const NOTE_COLORS = ['yellow', 'blue', 'rose', 'green', 'white'] as const;

const NOTE_COLOR_CLASSES: Record<string, string> = {
    yellow: 'bg-yellow-50',
    blue: 'bg-blue-50',
    rose: 'bg-rose-50',
    green: 'bg-green-50',
    white: 'bg-white',
};

const CreamyShelf: React.FC = () => {
    const { t } = useLanguage();

    const [items, setItems] = useState<ShelfItem[]>([]);
    const [sortBy, setSortBy] = useState<'time' | 'type'>('time');
    const [isLoading, setIsLoading] = useState(true);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const gatewayMode = getGatewayMode();

    const formatErrorMessage = useCallback((value: unknown): string => {
        if (value instanceof GatewayError) {
            return `${value.code}: ${value.message}`;
        }

        if (value instanceof Error) {
            return value.message;
        }

        return 'Unknown error';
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

            try {
                await toolboxGateway.shelf.delete(id);
                await refreshShelf();
            } catch (actionError) {
                setError(formatErrorMessage(actionError));
            } finally {
                setIsActionLoading(false);
            }
        },
        [formatErrorMessage, refreshShelf],
    );

    const handleClearShelf = useCallback(async () => {
        if (!confirm('Clear all shelf items?')) {
            return;
        }

        setIsActionLoading(true);
        setError(null);

        try {
            await toolboxGateway.shelf.clear();
            await refreshShelf();
        } catch (actionError) {
            setError(formatErrorMessage(actionError));
        } finally {
            setIsActionLoading(false);
        }
    }, [formatErrorMessage, refreshShelf]);

    const handleCopyAll = useCallback(async () => {
        if (items.length === 0) {
            return;
        }

        const text = items
            .map((item) => `${item.title}\n${item.content}`)
            .join('\n\n----------------\n\n');

        try {
            await navigator.clipboard.writeText(text);
        } catch (copyError) {
            setError(formatErrorMessage(copyError));
        }
    }, [formatErrorMessage, items]);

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

            const color = NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)];
            const rotation = Number((Math.random() * 6 - 3).toFixed(2));

            try {
                await toolboxGateway.shelf.upsert({
                    type: 'note',
                    title: `Note ${new Date().toLocaleTimeString()}`,
                    content: text,
                    timestamp: Date.now(),
                    rotation,
                    color,
                });
                await refreshShelf();
            } catch (pasteError) {
                setError(formatErrorMessage(pasteError));
            } finally {
                setIsActionLoading(false);
            }
        };

        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, [formatErrorMessage, refreshShelf]);

    const sortedItems = useMemo(() => {
        const next = [...items];
        if (sortBy === 'type') {
            return next.sort(
                (a, b) => a.type.localeCompare(b.type) || b.timestamp - a.timestamp,
            );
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

    return (
        <div className="flex h-full w-full bg-[#fdfaf6] relative overflow-hidden">
            {/* Background Pattern */}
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
                        <h1 className="text-4xl font-extrabold text-slate-800 tracking-tight">
                            {t('shelf.title')}
                        </h1>
                        <p className="text-slate-400 font-medium italic mt-1">
                            {t('shelf.subtitle')}
                        </p>
                    </div>
                    <div className="text-right">
                        <p className="text-xs text-slate-500">
                            Data Source:{' '}
                            <span className="font-bold uppercase text-primary">{gatewayMode}</span>
                        </p>
                        {(isLoading || isActionLoading) && (
                            <p className="text-xs font-bold text-slate-400 animate-pulse mt-1">
                                {isActionLoading ? 'Syncing shelf...' : 'Loading shelf...'}
                            </p>
                        )}
                    </div>
                </header>

                <div className="flex-1 p-8 pt-0 flex items-center justify-center relative">
                    {/* The Shelf Container (Canvas) */}
                    <div className="w-full h-full bg-white/40 backdrop-blur-xl rounded-[40px] border border-white shadow-[inset_0_0_40px_rgba(255,255,255,0.8)] p-12 flex flex-wrap content-start gap-12 overflow-y-auto">
                        {error && (
                            <div className="w-full rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
                                Shelf action failed: {error}
                            </div>
                        )}

                        {items.map((item) => (
                            <div
                                key={item.id}
                                className="w-40 h-auto min-h-[160px] bg-white shadow-float p-4 hover:scale-105 transition-all duration-300 cursor-grab active:cursor-grabbing group relative flex flex-col"
                                style={{ transform: `rotate(${item.rotation}deg)` }}
                            >
                                <div
                                    className="absolute -top-3 -right-3 size-8 bg-white rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100 cursor-pointer hover:bg-red-50 text-red-500"
                                    onClick={() => {
                                        void handleDeleteItem(item.id);
                                    }}
                                >
                                    <span className="material-symbols-outlined text-sm">close</span>
                                </div>

                                {item.type === 'note' && (
                                    <div
                                        className={`flex-1 ${
                                            NOTE_COLOR_CLASSES[item.color] ?? 'bg-yellow-50'
                                        } p-2 flex flex-col gap-2`}
                                    >
                                        <div className="flex justify-between items-center">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase">
                                                NOTE
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-700 leading-relaxed break-words">
                                            {item.content}
                                        </p>
                                    </div>
                                )}

                                {item.type === 'image' && (
                                    <div className="flex-1 flex flex-col">
                                        <img
                                            src={item.content}
                                            alt={item.title}
                                            className="w-full h-24 object-cover rounded-lg"
                                        />
                                        <p className="text-[10px] mt-2 text-slate-500 truncate">
                                            {item.title}
                                        </p>
                                    </div>
                                )}

                                {item.type === 'file' && (
                                    <div className="flex-1 flex flex-col items-center justify-center text-center">
                                        <div className="size-12 rounded-2xl bg-gray-100 flex items-center justify-center text-slate-500 mb-3">
                                            <span className="material-symbols-outlined">description</span>
                                        </div>
                                        <p className="text-xs font-semibold text-slate-600 break-all">
                                            {item.content}
                                        </p>
                                    </div>
                                )}
                            </div>
                        ))}

                        {/* Drag Target */}
                        <div className="w-40 h-40 rounded-3xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-300 hover:bg-white/50 hover:border-primary/50 hover:text-primary transition-all">
                            <span className="material-symbols-outlined text-4xl mb-2">add</span>
                            <span className="text-xs font-bold uppercase tracking-wider">
                                {t('shelf.drop')}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Right Sidebar List View */}
            <div className="w-80 bg-white/60 backdrop-blur-xl border-l border-white/50 flex flex-col z-20 shadow-xl">
                <div className="h-20 px-6 flex items-center justify-between border-b border-gray-100">
                    <h2 className="font-bold text-slate-800">{t('shelf.list_title')}</h2>
                    <div className="flex bg-gray-100 rounded-lg p-0.5">
                        <button
                            onClick={() => setSortBy('time')}
                            className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${
                                sortBy === 'time'
                                    ? 'bg-white shadow-sm text-slate-800'
                                    : 'text-slate-400 hover:text-slate-600'
                            }`}
                        >
                            {t('shelf.sort_time')}
                        </button>
                        <button
                            onClick={() => setSortBy('type')}
                            className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${
                                sortBy === 'type'
                                    ? 'bg-white shadow-sm text-slate-800'
                                    : 'text-slate-400 hover:text-slate-600'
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
                            className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-all flex items-start gap-3 group"
                        >
                            <div className="size-10 rounded-lg flex items-center justify-center bg-gray-50 text-slate-500">
                                <span className="material-symbols-outlined">{getIcon(item.type)}</span>
                            </div>
                            <div className="flex-1 min-w-0">
                                <h4 className="font-bold text-sm text-slate-700 truncate">{item.title}</h4>
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                    {formatTime(item.timestamp)}
                                </p>
                                {item.type === 'note' && (
                                    <p className="text-[10px] text-slate-500 mt-1 truncate">
                                        {item.content}
                                    </p>
                                )}
                            </div>
                            <button
                                onClick={() => {
                                    void handleDeleteItem(item.id);
                                }}
                                className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-50 hover:text-red-500 rounded transition-all"
                            >
                                <span className="material-symbols-outlined text-base">close</span>
                            </button>
                        </div>
                    ))}
                    {sortedItems.length === 0 && (
                        <div className="text-center py-10 text-slate-400">
                            <span className="material-symbols-outlined text-4xl mb-2 opacity-50">
                                inbox
                            </span>
                            <p className="text-xs">Empty Shelf</p>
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
        </div>
    );
};

export default CreamyShelf;
