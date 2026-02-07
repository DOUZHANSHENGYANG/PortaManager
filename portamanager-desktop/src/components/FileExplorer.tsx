import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileType, ViewMode, type FileItem } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { GatewayError, getGatewayMode, toolboxGateway } from '../services/ipc';

const FileIcon: React.FC<{ type: FileType }> = ({ type }) => {
    switch (type) {
        case FileType.Folder:
            return (
                <div className="size-full flex items-center justify-center text-4xl text-amber-400 drop-shadow-sm">
                    <span className="material-symbols-fill material-symbols-outlined">folder</span>
                </div>
            );
        case FileType.Image:
            return (
                <div className="size-full flex items-center justify-center text-4xl text-emerald-500 drop-shadow-sm">
                    <span className="material-symbols-fill material-symbols-outlined">image</span>
                </div>
            );
        case FileType.Text:
            return (
                <div className="size-full flex items-center justify-center text-4xl text-blue-500 drop-shadow-sm">
                    <span className="material-symbols-fill material-symbols-outlined">description</span>
                </div>
            );
        case FileType.Archive:
            return (
                <div className="size-full flex items-center justify-center text-4xl text-purple-500 drop-shadow-sm">
                    <span className="material-symbols-fill material-symbols-outlined">folder_zip</span>
                </div>
            );
        case FileType.Pdf:
            return (
                <div className="size-full flex items-center justify-center text-4xl text-red-400 drop-shadow-sm">
                    <span className="material-symbols-fill material-symbols-outlined">picture_as_pdf</span>
                </div>
            );
        default:
            return (
                <div className="size-full flex items-center justify-center text-4xl text-slate-400">
                    <span className="material-symbols-outlined">draft</span>
                </div>
            );
    }
};

interface ContextMenuState {
    x: number;
    y: number;
    fileId: string | null;
}

const FileExplorer: React.FC = () => {
    const { t } = useLanguage();
    const [viewMode, setViewMode] = useState<ViewMode>(ViewMode.Grid);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [files, setFiles] = useState<FileItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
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

    const refreshFiles = useCallback(async () => {
        setIsLoading(true);
        setError(null);

        try {
            const items = await toolboxGateway.file.list({
                limit: 1000,
            });
            setFiles(items);
        } catch (loadError) {
            setError(formatErrorMessage(loadError));
            setFiles([]);
        } finally {
            setIsLoading(false);
        }
    }, [formatErrorMessage]);

    // Handle global click to close context menu
    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        window.addEventListener('click', handleClick);
        return () => window.removeEventListener('click', handleClick);
    }, []);

    useEffect(() => {
        void refreshFiles();
    }, [refreshFiles]);

    const filteredFiles = useMemo(() => {
        const keyword = searchTerm.trim().toLowerCase();
        if (!keyword) {
            return files;
        }

        return files.filter((file) => file.name.toLowerCase().includes(keyword));
    }, [files, searchTerm]);

    useEffect(() => {
        if (selectedId && !filteredFiles.some((file) => file.id === selectedId)) {
            setSelectedId(null);
        }
    }, [filteredFiles, selectedId]);

    const handleContextMenu = (event: React.MouseEvent, fileId: string | null = null) => {
        event.preventDefault();
        event.stopPropagation();

        const x = event.clientX;
        const y = event.clientY;

        if (fileId) {
            setSelectedId(fileId);
        }

        setContextMenu({ x, y, fileId });
    };

    const ContextMenu = ({ x, y, fileId }: ContextMenuState) => {
        if (!contextMenu) return null;

        return (
            <div
                className="fixed z-50 min-w-[180px] bg-white/80 backdrop-blur-xl rounded-xl border border-white/50 shadow-clay py-1.5 flex flex-col animate-in fade-in zoom-in-95 duration-100"
                style={{ top: y, left: x }}
            >
                {fileId ? (
                    <>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">open_in_new</span>
                            {t('ctx.open')}
                        </button>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">edit</span>
                            {t('ctx.rename')}
                        </button>
                        <div className="h-px bg-slate-200/50 my-1 mx-2"></div>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">content_copy</span>
                            {t('ctx.copy')}
                        </button>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">content_cut</span>
                            {t('ctx.cut')}
                        </button>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">shelves</span>
                            {t('ctx.shelf')}
                        </button>
                        <div className="h-px bg-slate-200/50 my-1 mx-2"></div>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-red-50 hover:text-red-500 text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">delete</span>
                            {t('ctx.delete')}
                        </button>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">info</span>
                            {t('ctx.props')}
                        </button>
                    </>
                ) : (
                    <>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">create_new_folder</span>
                            {t('ctx.newFolder')}
                        </button>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">note_add</span>
                            {t('ctx.newFile')}
                        </button>
                        <div className="h-px bg-slate-200/50 my-1 mx-2"></div>
                        <button
                            onClick={() => {
                                void refreshFiles();
                            }}
                            className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors"
                        >
                            <span className="material-symbols-outlined text-lg">refresh</span>
                            {t('ctx.refresh')}
                        </button>
                        <button className="flex items-center gap-3 px-4 py-2 hover:bg-primary/10 hover:text-primary text-sm font-medium text-slate-700 text-left transition-colors">
                            <span className="material-symbols-outlined text-lg">settings</span>
                            {t('ctx.props')}
                        </button>
                    </>
                )}
            </div>
        );
    };

    return (
        <div
            className="flex flex-col h-full w-full"
            ref={containerRef}
            onContextMenu={(event) => handleContextMenu(event, null)}
        >
            {/* Header / Breadcrumbs */}
            <header
                className="h-20 px-8 flex items-center justify-between sticky top-0 z-10"
                style={{ backgroundColor: 'var(--bg-surface-glass)', backdropFilter: 'blur(12px)' }}
            >
                <div className="flex items-center gap-2 text-sm">
                    <span className="text-slate-400 hover:text-primary cursor-pointer transition-colors">
                        {t('explorer.home')}
                    </span>
                    <span className="material-symbols-outlined text-xs text-slate-300">
                        chevron_right
                    </span>
                    <span className="text-slate-400 hover:text-primary cursor-pointer transition-colors">
                        {t('explorer.docs')}
                    </span>
                    <span className="material-symbols-outlined text-xs text-slate-300">
                        chevron_right
                    </span>
                    <span className="font-bold text-slate-800 bg-white/50 px-3 py-1 rounded-lg shadow-sm">
                        {t('explorer.projects')}
                    </span>
                </div>

                <div className="flex items-center gap-4">
                    {/* Updated Search Bar */}
                    <div className="relative group w-64 transition-all duration-300 focus-within:w-80">
                        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors z-10">
                            search
                        </span>
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(event) => setSearchTerm(event.target.value)}
                            placeholder={t('explorer.search')}
                            className="w-full pl-10 pr-4 py-2.5 bg-white/50 dark:bg-black/20 border border-white/40 dark:border-white/10 rounded-full shadow-inner focus:outline-none focus:ring-2 focus:ring-primary/50 focus:bg-white/80 dark:focus:bg-black/40 text-sm font-medium transition-all placeholder:text-slate-400 dark:text-slate-200"
                        />
                    </div>

                    <div className="flex bg-white/50 dark:bg-black/20 p-1 rounded-full shadow-sm border border-white/40 backdrop-blur-sm">
                        <button
                            onClick={() => setViewMode(ViewMode.Grid)}
                            className={`size-8 rounded-full flex items-center justify-center transition-colors ${viewMode === ViewMode.Grid ? 'bg-primary text-primary-fg shadow-md' : 'text-slate-400 hover:bg-white/30 hover:text-slate-600'}`}
                        >
                            <span className="material-symbols-outlined text-[20px]">grid_view</span>
                        </button>
                        <button
                            onClick={() => setViewMode(ViewMode.List)}
                            className={`size-8 rounded-full flex items-center justify-center transition-colors ${viewMode === ViewMode.List ? 'bg-primary text-primary-fg shadow-md' : 'text-slate-400 hover:bg-white/30 hover:text-slate-600'}`}
                        >
                            <span className="material-symbols-outlined text-[20px]">view_list</span>
                        </button>
                    </div>
                </div>
            </header>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto p-8 pt-2">
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-2xl font-bold tracking-tight text-slate-800 drop-shadow-sm">
                        {t('explorer.title')}
                    </h2>
                    <div className="text-right text-xs text-slate-500">
                        <p>
                            Data Source:{' '}
                            <span className="font-bold uppercase text-primary">{gatewayMode}</span>
                        </p>
                        {isLoading && (
                            <p className="font-bold text-slate-400 animate-pulse mt-1">
                                Loading files...
                            </p>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
                        Failed to load files: {error}
                    </div>
                )}

                {viewMode === ViewMode.Grid ? (
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                        {filteredFiles.map((file) => (
                            <div
                                key={file.id}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setSelectedId(file.id);
                                }}
                                onContextMenu={(event) => handleContextMenu(event, file.id)}
                                className={`
                                    group flex flex-col items-center text-center p-6 rounded-2xl border transition-all duration-300 cursor-pointer relative
                                    ${selectedId === file.id
                                        ? 'bg-primary/10 border-primary shadow-clay scale-[1.02]'
                                        : 'bg-white/40 border-white/40 shadow-sm hover:shadow-clay hover:-translate-y-1 hover:bg-white/70 backdrop-blur-sm'
                                    }
                                `}
                            >
                                {selectedId === file.id && (
                                    <div className="absolute top-3 right-3 text-primary animate-in zoom-in duration-200">
                                        <span className="material-symbols-fill material-symbols-outlined text-xl">
                                            check_circle
                                        </span>
                                    </div>
                                )}
                                <div className={`size-20 rounded-2xl mb-4 flex items-center justify-center shadow-inner ${
                                    file.type === FileType.Folder
                                        ? 'bg-pastel-peach'
                                        : file.type === FileType.Image
                                            ? 'bg-pastel-mint'
                                            : file.type === FileType.Archive
                                                ? 'bg-pastel-lavender'
                                                : 'bg-white/50'
                                }`}>
                                    <FileIcon type={file.type} />
                                </div>
                                <p className="font-bold text-slate-700 truncate w-full">{file.name}</p>
                                <p className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-widest">
                                    {file.itemCount !== undefined && file.itemCount !== null
                                        ? `${file.itemCount} ${t('explorer.items')}`
                                        : file.size ?? '--'}
                                </p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="flex flex-col gap-2 bg-white/30 backdrop-blur-xl rounded-2xl p-2 border border-white/40">
                        <div className="grid grid-cols-12 px-6 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-gray-200/30">
                            <div className="col-span-6">{t('explorer.col.name')}</div>
                            <div className="col-span-3">{t('explorer.col.date')}</div>
                            <div className="col-span-3 text-right">{t('explorer.col.size')}</div>
                        </div>
                        {filteredFiles.map((file) => (
                            <div
                                key={file.id}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setSelectedId(file.id);
                                }}
                                onContextMenu={(event) => handleContextMenu(event, file.id)}
                                className={`
                                    grid grid-cols-12 px-6 py-3 items-center rounded-xl cursor-pointer transition-colors
                                    ${selectedId === file.id ? 'bg-primary/10' : 'hover:bg-white/40'}
                                `}
                            >
                                <div className="col-span-6 flex items-center gap-4">
                                    <div className={`size-10 rounded-lg flex items-center justify-center ${
                                        file.type === FileType.Folder
                                            ? 'bg-pastel-peach'
                                            : file.type === FileType.Image
                                                ? 'bg-pastel-mint'
                                                : 'bg-white/50'
                                    }`}>
                                        <div className="scale-50">
                                            <FileIcon type={file.type} />
                                        </div>
                                    </div>
                                    <span className={`font-semibold ${selectedId === file.id ? 'text-primary' : 'text-slate-700'}`}>
                                        {file.name}
                                    </span>
                                </div>
                                <div className="col-span-3 text-sm text-slate-500">{file.dateModified}</div>
                                <div className="col-span-3 text-sm text-slate-500 text-right font-mono">
                                    {file.size ?? '--'}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Footer / Status Bar */}
            <footer className="h-10 border-t border-white/20 bg-white/30 flex items-center justify-between px-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest backdrop-blur-md">
                <div className="flex gap-4">
                    <span>{filteredFiles.length} {t('explorer.items')}</span>
                    <span>{selectedId ? `1 ${t('explorer.selected')}` : `0 ${t('explorer.selected')}`}</span>
                </div>
                <div className="flex gap-2 items-center">
                    <span className="size-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.6)]"></span>
                    <span>{t('explorer.ready')}</span>
                </div>
            </footer>

            {/* Floating Action Button */}
            <button className="absolute bottom-16 right-8 size-14 bg-emerald-300 hover:bg-emerald-400 text-emerald-900 rounded-[20px] shadow-lg hover:shadow-emerald-300/50 transition-all flex items-center justify-center border-4 border-white/60 active:scale-95 backdrop-blur-sm">
                <span className="material-symbols-outlined text-3xl font-bold">add</span>
            </button>

            {/* Render Context Menu */}
            {contextMenu && <ContextMenu {...contextMenu} />}
        </div>
    );
};

export default FileExplorer;
