import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUiFeedback } from '../contexts/UiFeedbackContext';
import { AppItem } from '../types';
import { GatewayError, toolboxGateway } from '../services/ipc';
import {
    launchExternalTool,
    openPathWithSystem,
    pickDirectory,
    pickFile,
} from '../services/desktopBridge';

interface AddAppForm {
    name: string;
    version: string;
    category: string;
    execPath: string;
}

interface ConfigForm {
    id: string;
    name: string;
    icon: string;
    iconColor: string;
    version: string;
    category: string;
    status: AppItem['status'];
    execPath: string;
    launchArgs: string;
    description: string;
}

const DEFAULT_CATEGORY = 'Utilities';
const DRAG_EDGE_SCROLL_ZONE_PX = 72;
const DRAG_EDGE_SCROLL_MAX_STEP_PX = 24;
const FILE_NOT_FOUND_REASON = 'file not found';

type AppLaunchProbe = 'ready' | 'missing' | 'unknown';

const AppManager: React.FC = () => {
    const { t } = useLanguage();
    const { confirm } = useUiFeedback();
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
    const [selectedApp, setSelectedApp] = useState<AppItem | null>(null);
    const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

    // State for customizable categories
    const [categories, setCategories] = useState(['All Apps', 'Design', 'Development', 'Productivity', 'Utilities']);
    const [selectedCategory, setSelectedCategory] = useState('All Apps');
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [categoryDraftName, setCategoryDraftName] = useState('');
    const [categoryRenameTarget, setCategoryRenameTarget] = useState<string | null>(null);
    const [categoryRenameDraft, setCategoryRenameDraft] = useState('');
    const [categoryManageError, setCategoryManageError] = useState<string | null>(null);
    const [isCategoryManaging, setIsCategoryManaging] = useState(false);

    const handleOpenConfig = (app: AppItem) => {
        setSelectedApp(app);
        setActiveMenuId(null);
        setActionError(null);
        setConfigForm({
            id: app.id,
            name: app.name,
            icon: app.icon,
            iconColor: app.iconColor,
            version: app.version,
            category: app.category,
            status: app.status,
            execPath: app.execPath ?? '',
            launchArgs: app.launchArgs ?? '',
            description: app.description ?? '',
        });
        setIsConfigModalOpen(true);
    };

    const [apps, setApps] = useState<AppItem[]>([]);
    const [launchProbeMap, setLaunchProbeMap] = useState<Record<string, AppLaunchProbe>>({});
    const [isAppsLoading, setIsAppsLoading] = useState(true);
    const [appsError, setAppsError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [draggingAppId, setDraggingAppId] = useState<string | null>(null);
    const [dragOverAppId, setDragOverAppId] = useState<string | null>(null);
    const [addForm, setAddForm] = useState<AddAppForm>({
        name: '',
        version: 'v1.0.0',
        category: DEFAULT_CATEGORY,
        execPath: '',
    });
    const [appsRootPath, setAppsRootPath] = useState('./PortableData/Apps');
    const [configForm, setConfigForm] = useState<ConfigForm | null>(null);
    const dragOriginOrderRef = useRef<string[] | null>(null);
    const dragPointerRef = useRef<{ x: number; y: number } | null>(null);
    const appListScrollRef = useRef<HTMLDivElement | null>(null);

    const formatErrorMessage = useCallback(
        (error: unknown): string => {
            if (error instanceof GatewayError) {
                return `${error.code}: ${error.message}`;
            }

            if (typeof error === 'string' && error.trim().length > 0) {
                return error;
            }

            if (error instanceof Error) {
                return error.message;
            }

            return t('common.unknown_error');
        },
        [t],
    );

    const upsertAppWithStatus = useCallback(
        async (app: AppItem, status: AppItem['status']) => {
            await toolboxGateway.app.upsert({
                id: app.id,
                name: app.name,
                version: app.version,
                category: app.category,
                status,
                progress: app.progress,
                icon: app.icon,
                iconColor: app.iconColor,
                execPath: app.execPath,
                launchArgs: app.launchArgs,
                description: app.description,
            });
        },
        [],
    );

    const detectAppLaunchState = useCallback(async (app: AppItem): Promise<AppLaunchProbe> => {
        const execPath = app.execPath?.trim();
        if (!execPath) {
            return 'unknown';
        }

        try {
            const preview = await toolboxGateway.file.preview(execPath, 1);
            if (
                preview.kind === 'unsupported' &&
                typeof preview.reason === 'string' &&
                preview.reason.toLowerCase().includes(FILE_NOT_FOUND_REASON)
            ) {
                return 'missing';
            }
            return 'ready';
        } catch {
            return 'missing';
        }
    }, []);

    const probeAndBackfillAppStatus = useCallback(
        async (items: AppItem[]) => {
            if (items.length === 0) {
                setLaunchProbeMap({});
                return;
            }

            const probeEntries = await Promise.all(
                items.map(async (app) => [app.id, await detectAppLaunchState(app)] as const),
            );
            const probeMap = Object.fromEntries(probeEntries) as Record<string, AppLaunchProbe>;
            setLaunchProbeMap(probeMap);

            const statusUpdates = items.filter((app) => {
                const probe = probeMap[app.id];
                const targetStatus: AppItem['status'] =
                    probe === 'ready'
                        ? 'Ready'
                        : probe === 'missing'
                            ? 'Update Available'
                            : app.status;
                return targetStatus !== app.status;
            });

            if (statusUpdates.length === 0) {
                return;
            }

            await Promise.all(
                statusUpdates.map(async (app) => {
                    const probe = probeMap[app.id];
                    const targetStatus: AppItem['status'] =
                        probe === 'ready'
                            ? 'Ready'
                            : probe === 'missing'
                                ? 'Update Available'
                                : app.status;
                    await upsertAppWithStatus(app, targetStatus);
                }),
            );

            setApps((prev) =>
                sortAppsByOrder(
                    prev.map((item) => {
                        const probe = probeMap[item.id];
                        if (probe === 'ready') {
                            return { ...item, status: 'Ready' };
                        }
                        if (probe === 'missing') {
                            return { ...item, status: 'Update Available' };
                        }
                        return item;
                    }),
                ),
            );
        },
        [detectAppLaunchState, upsertAppWithStatus],
    );

    const refreshApps = useCallback(async () => {
        setIsAppsLoading(true);
        setAppsError(null);

        try {
            const items = await toolboxGateway.app.list();
            setApps(sortAppsByOrder(items));

            const dynamicCategories = [...new Set(items.map((item) => item.category).filter(Boolean))];
            setCategories((prev) => {
                const customCategories = prev.filter(
                    (cat) => cat !== 'All Apps' && !dynamicCategories.includes(cat),
                );
                const merged = ['All Apps', ...dynamicCategories, ...customCategories];
                return [...new Set(merged)];
            });
            void probeAndBackfillAppStatus(items).catch(() => {
                // ignore status probe failures and keep list usable
            });
        } catch (error) {
            setAppsError(formatErrorMessage(error));
        } finally {
            setIsAppsLoading(false);
        }
    }, [formatErrorMessage, probeAndBackfillAppStatus]);

    const refreshAppsRootPath = useCallback(async () => {
        try {
            const items = await toolboxGateway.config.get({
                keys: ['PATH_APPS_ROOT'],
            });
            const nextPath = items.PATH_APPS_ROOT?.trim();
            if (nextPath) {
                setAppsRootPath(nextPath);
            }
        } catch {
            // ignore config load failure; fallback path remains.
        }
    }, []);

    useEffect(() => {
        void refreshApps();
    }, [refreshApps]);

    useEffect(() => {
        void refreshAppsRootPath();
        const onSettingsUpdated = () => {
            void refreshAppsRootPath();
            void refreshApps();
        };
        window.addEventListener('pm:settings-updated', onSettingsUpdated);
        return () => window.removeEventListener('pm:settings-updated', onSettingsUpdated);
    }, [refreshApps, refreshAppsRootPath]);

    const closeAddModal = () => {
        setIsAddModalOpen(false);
        setActionError(null);
        setAddForm({
            name: '',
            version: 'v1.0.0',
            category: DEFAULT_CATEGORY,
            execPath: '',
        });
    };

    const closeConfigModal = () => {
        setIsConfigModalOpen(false);
        setSelectedApp(null);
        setConfigForm(null);
        setActionError(null);
    };

    const openCategoryModal = useCallback(() => {
        setCategoryManageError(null);
        setCategoryDraftName('');
        setCategoryRenameTarget(null);
        setCategoryRenameDraft('');
        setIsCategoryModalOpen(true);
    }, []);

    const closeCategoryModal = useCallback(() => {
        setCategoryManageError(null);
        setCategoryDraftName('');
        setCategoryRenameTarget(null);
        setCategoryRenameDraft('');
        setIsCategoryModalOpen(false);
    }, []);

    const handleAddCategoryFromModal = useCallback(() => {
        const trimmed = categoryDraftName.trim();
        if (!trimmed) {
            setCategoryManageError(t('apps.cat_modal_invalid'));
            return;
        }

        const duplicate = categories.some((cat) => cat.toLowerCase() === trimmed.toLowerCase());
        if (duplicate) {
            setCategoryManageError(t('apps.cat_modal_duplicate', { name: trimmed }));
            return;
        }

        setCategories((prev) => [...prev, trimmed]);
        setCategoryDraftName('');
        setCategoryManageError(null);
    }, [categories, categoryDraftName, t]);

    const handleDeleteCategoryFromModal = useCallback(
        (cat: string) => {
            if (cat === 'All Apps') return;
            setCategories((prev) => prev.filter((item) => item !== cat));
            if (categoryRenameTarget === cat) {
                setCategoryRenameTarget(null);
                setCategoryRenameDraft('');
            }
            if (selectedCategory === cat) {
                setSelectedCategory('All Apps');
            }
        },
        [categoryRenameTarget, selectedCategory],
    );

    const startRenameCategory = useCallback((category: string) => {
        setCategoryManageError(null);
        setCategoryRenameTarget(category);
        setCategoryRenameDraft(category);
    }, []);

    const cancelRenameCategory = useCallback(() => {
        setCategoryRenameTarget(null);
        setCategoryRenameDraft('');
        setCategoryManageError(null);
    }, []);

    const handleRenameCategoryFromModal = useCallback(async () => {
        const source = categoryRenameTarget;
        if (!source || source === 'All Apps') return;

        const trimmed = categoryRenameDraft.trim();
        if (!trimmed) {
            setCategoryManageError(t('apps.cat_modal_invalid'));
            return;
        }

        const duplicate = categories.some(
            (cat) => cat !== source && cat.toLowerCase() === trimmed.toLowerCase(),
        );
        if (duplicate) {
            setCategoryManageError(t('apps.cat_modal_duplicate', { name: trimmed }));
            return;
        }

        const affectedApps = apps.filter((app) => app.category === source);
        setIsCategoryManaging(true);
        setCategoryManageError(null);
        try {
            if (affectedApps.length > 0) {
                await Promise.all(
                    affectedApps.map((app) =>
                        toolboxGateway.app.upsert({
                            id: app.id,
                            name: app.name,
                            version: app.version,
                            category: trimmed,
                            status: app.status,
                            progress: app.progress,
                            icon: app.icon,
                            iconColor: app.iconColor,
                            execPath: app.execPath,
                            launchArgs: app.launchArgs,
                            description: app.description,
                        }),
                    ),
                );
            }

            setApps((prev) =>
                sortAppsByOrder(
                    prev.map((app) =>
                        app.category === source
                            ? {
                                  ...app,
                                  category: trimmed,
                              }
                            : app,
                    ),
                ),
            );
            setCategories((prev) => prev.map((cat) => (cat === source ? trimmed : cat)));
            if (selectedCategory === source) {
                setSelectedCategory(trimmed);
            }
            setAddForm((prev) =>
                prev.category === source
                    ? {
                          ...prev,
                          category: trimmed,
                      }
                    : prev,
            );
            setConfigForm((prev) =>
                prev && prev.category === source
                    ? {
                          ...prev,
                          category: trimmed,
                      }
                    : prev,
            );
            cancelRenameCategory();
            await refreshApps();
        } catch (renameError) {
            setCategoryManageError(t('apps.error.action_failed', { message: formatErrorMessage(renameError) }));
        } finally {
            setIsCategoryManaging(false);
        }
    }, [
        apps,
        cancelRenameCategory,
        categories,
        categoryRenameDraft,
        categoryRenameTarget,
        formatErrorMessage,
        refreshApps,
        selectedCategory,
        t,
    ]);

    const handlePickExecutable = async () => {
        try {
            const selected = await pickFile({
                initialPath: configForm?.execPath || selectedApp?.execPath,
                extensions: ['exe', 'bat', 'cmd', 'com', 'appimage'],
            });
            if (!selected) return;
            setConfigForm((prev) =>
                prev
                    ? {
                          ...prev,
                          execPath: selected,
                      }
                    : prev,
            );
        } catch (pickError) {
            setActionError(formatErrorMessage(pickError));
        }
    };

    const applyPathToAddForm = useCallback((path: string) => {
        const trimmed = path.trim();
        if (!trimmed) return;
        const inferredName = inferAppNameFromPath(trimmed);
        setAddForm((prev) => ({
            ...prev,
            execPath: trimmed,
            name: prev.name.trim() ? prev.name : inferredName,
        }));
    }, []);

    const handlePickAddFile = useCallback(async () => {
        try {
            const selected = await pickFile({
                initialPath: addForm.execPath || appsRootPath,
                extensions: ['exe', 'bat', 'cmd', 'com', 'appimage', 'zip', 'paf', 'msi'],
            });
            if (!selected) return;
            applyPathToAddForm(selected);
        } catch (pickError) {
            setActionError(formatErrorMessage(pickError));
        }
    }, [addForm.execPath, appsRootPath, applyPathToAddForm, formatErrorMessage]);

    const handlePickAddDirectory = useCallback(async () => {
        try {
            const selected = await pickDirectory(addForm.execPath || appsRootPath);
            if (!selected) return;
            applyPathToAddForm(selected);
        } catch (pickError) {
            setActionError(formatErrorMessage(pickError));
        }
    }, [addForm.execPath, appsRootPath, applyPathToAddForm, formatErrorMessage]);

    const handleSubmitAddApp = async () => {
        if (!addForm.name.trim()) {
            setActionError(t('apps.error.app_name_required'));
            return;
        }

        setIsActionLoading(true);
        setActionError(null);

        try {
            await toolboxGateway.app.upsert({
                name: addForm.name.trim(),
                version: addForm.version.trim() || 'v1.0.0',
                category: addForm.category || DEFAULT_CATEGORY,
                status: 'Ready',
                icon: 'widgets',
                iconColor: 'bg-pastel-blue',
                execPath: addForm.execPath.trim() || undefined,
            });
            closeAddModal();
            await refreshApps();
        } catch (error) {
            setActionError(formatErrorMessage(error));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleSaveConfig = async () => {
        if (!configForm) {
            return;
        }

        setIsActionLoading(true);
        setActionError(null);

        try {
            await toolboxGateway.app.upsert({
                id: configForm.id,
                name: configForm.name.trim(),
                version: configForm.version.trim() || 'v1.0.0',
                category: configForm.category || DEFAULT_CATEGORY,
                status: configForm.status,
                icon: configForm.icon || 'widgets',
                iconColor: configForm.iconColor || 'bg-pastel-blue',
                execPath: configForm.execPath.trim() || undefined,
                launchArgs: configForm.launchArgs.trim() || undefined,
                description: configForm.description.trim() || undefined,
            });

            closeConfigModal();
            await refreshApps();
        } catch (error) {
            setActionError(formatErrorMessage(error));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleDeleteApp = async (app: AppItem) => {
        const isConfirmed = await confirm({
            title: t('common.delete'),
            message: t('apps.delete_confirm', { name: app.name }),
            confirmText: t('common.delete'),
            cancelText: t('common.cancel'),
            tone: 'danger',
        });
        if (!isConfirmed) {
            return;
        }

        setIsActionLoading(true);
        setActionError(null);
        setActiveMenuId(null);

        try {
            await toolboxGateway.app.delete(app.id);
            await refreshApps();
        } catch (error) {
            setActionError(formatErrorMessage(error));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleLaunchApp = useCallback(
        async (app: AppItem) => {
            const execPath = app.execPath?.trim() ?? '';
            if (!execPath) {
                setActionError('Executable path is empty');
                return;
            }

            setIsActionLoading(true);
            setActionError(null);
            setActiveMenuId(null);

            try {
                const probeResult = await toolboxGateway.file.preview(execPath, 1);
                if (
                    probeResult.kind === 'unsupported' &&
                    typeof probeResult.reason === 'string' &&
                    probeResult.reason.toLowerCase().includes(FILE_NOT_FOUND_REASON)
                ) {
                    throw new Error(`${execPath} not found`);
                }

                const args = parseLaunchArgs(app.launchArgs);
                let launched = await launchExternalTool(execPath, args);
                if (!launched) {
                    launched = await openPathWithSystem(execPath);
                }
                if (!launched) {
                    throw new Error('failed to launch process');
                }

                if (app.status !== 'Ready') {
                    await upsertAppWithStatus(app, 'Ready');
                }

                setLaunchProbeMap((prev) => ({
                    ...prev,
                    [app.id]: 'ready',
                }));
                setApps((prev) =>
                    sortAppsByOrder(
                        prev.map((item) =>
                            item.id === app.id
                                ? {
                                      ...item,
                                      status: 'Ready',
                                  }
                                : item,
                        ),
                    ),
                );
            } catch (launchError) {
                setActionError(formatErrorMessage(launchError));
            } finally {
                setIsActionLoading(false);
            }
        },
        [formatErrorMessage, upsertAppWithStatus],
    );

    // Filter apps
    const filteredApps = useMemo(
        () => filterAppsByCategory(apps, selectedCategory, t('apps.cat.all')),
        [apps, selectedCategory, t],
    );

    const availableCategories = useMemo(() => {
        const next = categories.filter((cat) => cat !== 'All Apps');
        if (!next.includes(DEFAULT_CATEGORY)) {
            next.push(DEFAULT_CATEGORY);
        }
        return next;
    }, [categories]);

    const persistReorderedApps = useCallback(
        async (nextApps: AppItem[]) => {
            setIsActionLoading(true);
            setActionError(null);
            try {
                await toolboxGateway.app.reorder({
                    ids: nextApps.map((item) => item.id),
                });
            } catch (reorderError) {
                setActionError(formatErrorMessage(reorderError));
                await refreshApps();
            } finally {
                setIsActionLoading(false);
            }
        },
        [formatErrorMessage, refreshApps],
    );

    const applyLiveReorder = useCallback(
        (sourceId: string, targetId: string) => {
            if (sourceId === targetId) {
                return;
            }

            setApps((prevApps) => {
                const visibleApps = filterAppsByCategory(prevApps, selectedCategory, t('apps.cat.all'));
                const nextApps = reorderAppsByVisibleSubset(prevApps, visibleApps, sourceId, targetId);
                return nextApps ?? prevApps;
            });
        },
        [selectedCategory, t],
    );

    const handleReorderApps = useCallback(
        async (sourceId: string, targetId: string) => {
            const nextApps = reorderAppsByVisibleSubset(apps, filteredApps, sourceId, targetId);
            if (!nextApps) {
                return;
            }

            setApps(nextApps);
            await persistReorderedApps(nextApps);
        },
        [apps, filteredApps, persistReorderedApps],
    );

    const beginPointerDrag = useCallback(
        (event: React.PointerEvent<HTMLElement>, appId: string) => {
            event.preventDefault();
            event.stopPropagation();
            if (isActionLoading) {
                return;
            }
            dragOriginOrderRef.current = apps.map((item) => item.id);
            dragPointerRef.current = { x: event.clientX, y: event.clientY };
            setDraggingAppId(appId);
            setDragOverAppId(appId);
        },
        [apps, isActionLoading],
    );

    const handleMoveApp = useCallback(
        async (appId: string, direction: -1 | 1) => {
            const sourceIndex = filteredApps.findIndex((item) => item.id === appId);
            if (sourceIndex < 0) return;
            const targetIndex = sourceIndex + direction;
            if (targetIndex < 0 || targetIndex >= filteredApps.length) return;
            const target = filteredApps[targetIndex];
            if (!target) return;
            await handleReorderApps(appId, target.id);
        },
        [filteredApps, handleReorderApps],
    );

    useEffect(() => {
        if (!draggingAppId) {
            return;
        }

        const previousUserSelect = document.body.style.userSelect;
        const previousCursor = document.body.style.cursor;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';

        const updateDragTarget = (clientX: number, clientY: number) => {
            const target = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
            const card = target?.closest<HTMLElement>('[data-app-card-id]');
            const targetId = card?.dataset.appCardId;
            if (!targetId || targetId === draggingAppId) {
                return;
            }

            setDragOverAppId((previous) => {
                if (previous === targetId) {
                    return previous;
                }
                applyLiveReorder(draggingAppId, targetId);
                return targetId;
            });
        };

        const handlePointerMove = (event: PointerEvent) => {
            dragPointerRef.current = { x: event.clientX, y: event.clientY };
            autoScrollByPointer(appListScrollRef.current, event.clientY);
            updateDragTarget(event.clientX, event.clientY);
        };

        const autoScrollTimer = window.setInterval(() => {
            const pointer = dragPointerRef.current;
            if (!pointer) {
                return;
            }
            const didScroll = autoScrollByPointer(appListScrollRef.current, pointer.y);
            if (didScroll) {
                updateDragTarget(pointer.x, pointer.y);
            }
        }, 16);

        const resetDragState = () => {
            dragPointerRef.current = null;
            setDraggingAppId(null);
            setDragOverAppId(null);
        };

        const finalizeReorder = () => {
            const originOrder = dragOriginOrderRef.current;
            dragOriginOrderRef.current = null;
            resetDragState();
            if (!originOrder) {
                return;
            }
            const currentOrder = apps.map((item) => item.id);
            if (areIdOrdersEqual(originOrder, currentOrder)) {
                return;
            }
            void persistReorderedApps(apps);
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', finalizeReorder);
        window.addEventListener('pointercancel', finalizeReorder);

        return () => {
            window.clearInterval(autoScrollTimer);
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', finalizeReorder);
            window.removeEventListener('pointercancel', finalizeReorder);
            document.body.style.userSelect = previousUserSelect;
            document.body.style.cursor = previousCursor;
        };
    }, [applyLiveReorder, apps, draggingAppId, persistReorderedApps]);

    return (
        <div 
            className="flex flex-col h-full w-full bg-bg-light relative" 
            onClick={() => setActiveMenuId(null)}
        >
             <header className="h-20 px-8 flex items-center justify-between sticky top-0 z-10 bg-bg-light/80 backdrop-blur-md">
                <h1 className="text-2xl font-bold tracking-tight text-slate-800">{t('apps.title')}</h1>
                <div className="flex gap-2">
                    <button 
                        onClick={openCategoryModal}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm transition-all border bg-white border-gray-200 text-slate-600 hover:bg-gray-50"
                    >
                        <span className="material-symbols-outlined text-lg">edit_note</span>
                        <span>{t('apps.manage_cats')}</span>
                    </button>
                    <button 
                        onClick={() => {
                            setActionError(null);
                            setAddForm({
                                name: '',
                                version: 'v1.0.0',
                                category:
                                    selectedCategory && selectedCategory !== 'All Apps'
                                        ? selectedCategory
                                        : DEFAULT_CATEGORY,
                                execPath: '',
                            });
                            setIsAddModalOpen(true);
                        }}
                        className="flex items-center gap-2 px-5 py-2.5 bg-slate-800 text-white rounded-full font-bold text-sm hover:bg-slate-700 transition-all shadow-lg hover:shadow-xl active:scale-95"
                    >
                        <span className="material-symbols-outlined text-lg">add_circle</span>
                        <span>{t('apps.add')}</span>
                    </button>
                </div>
            </header>

            <div ref={appListScrollRef} className="p-8 pt-2 overflow-y-auto flex-1">
                <div className="mb-4 flex items-center justify-between">
                    <div />
                    <div className="flex items-center gap-3">
                        {isActionLoading && (
                            <div className="text-xs font-bold text-primary animate-pulse">{t('apps.syncing')}</div>
                        )}
                        {isAppsLoading && (
                            <div className="text-xs font-bold text-slate-400 animate-pulse">{t('apps.loading')}</div>
                        )}
                    </div>
                </div>
                {appsError && (
                    <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
                        {t('apps.error.load_failed', { message: appsError })}
                    </div>
                )}
                {actionError && !isAddModalOpen && !isConfigModalOpen && (
                    <div className="mb-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700">
                        {t('apps.error.action_failed', { message: actionError })}
                    </div>
                )}
                {/* Categories */}
                <div className="flex gap-2 mb-8 overflow-x-auto pb-2 scrollbar-hide items-center">
                    {categories.map((cat) => (
                        <button 
                            key={cat}
                            onClick={() => setSelectedCategory(cat)}
                            className={`px-5 py-2 rounded-full text-sm font-bold whitespace-nowrap transition-all ${
                                selectedCategory === cat 
                                ? 'bg-primary text-white shadow-md' 
                                : 'bg-white text-slate-500 hover:bg-gray-50'
                            }`}
                        >
                            {cat === 'All Apps' ? t('apps.cat.all') : cat}
                        </button>
                    ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {filteredApps.map((app, index) => {
                        const isDragging = draggingAppId === app.id;
                        const isDragOver = dragOverAppId === app.id && draggingAppId !== app.id;
                        const storageDir = inferStorageDirectory(app.execPath);
                        const probe = launchProbeMap[app.id] ?? 'unknown';
                        const statusClass =
                            app.status === 'Ready'
                                ? 'bg-emerald-50 text-emerald-600'
                                : app.status === 'Update Available'
                                    ? 'bg-amber-50 text-amber-600'
                                    : 'bg-slate-100 text-slate-500';
                        const statusLabel =
                            app.status === 'Ready'
                                ? t('apps.ready')
                                : app.status === 'Update Available'
                                    ? t('apps.update')
                                    : t('apps.updating');
                        const launchDisabled = isActionLoading || app.progress !== undefined || probe === 'missing';

                        return (
                            <div
                                key={app.id}
                                data-app-card-id={app.id}
                                onPointerEnter={() => {
                                    if (!draggingAppId || draggingAppId === app.id) {
                                        return;
                                    }
                                    if (dragOverAppId !== app.id) {
                                        setDragOverAppId(app.id);
                                        applyLiveReorder(draggingAppId, app.id);
                                    }
                                }}
                                className={`bg-white rounded-2xl p-6 border border-white/50 shadow-clay hover:shadow-lg transition-all flex flex-col group relative ${
                                    isDragging ? 'opacity-60 scale-[0.98]' : ''
                                } ${isDragOver ? 'ring-2 ring-primary/50' : ''}`}
                            >
                                <div className="flex justify-between items-start mb-4">
                                    <div className={`size-16 rounded-2xl ${app.iconColor} flex items-center justify-center text-slate-700 shadow-inner group-hover:scale-110 transition-transform duration-300`}>
                                        <span className="material-symbols-fill material-symbols-outlined text-3xl opacity-75">{app.icon}</span>
                                    </div>
                                    <div className="flex flex-col items-end gap-1.5">
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                                            #{index + 1}
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                disabled={index === 0 || isActionLoading}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    void handleMoveApp(app.id, -1);
                                                }}
                                                className="size-6 rounded-md bg-slate-100 text-slate-500 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
                                                title={t('apps.move_up')}
                                            >
                                                <span className="material-symbols-outlined text-sm">arrow_upward</span>
                                            </button>
                                            <button
                                                type="button"
                                                disabled={index >= filteredApps.length - 1 || isActionLoading}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    void handleMoveApp(app.id, 1);
                                                }}
                                                className="size-6 rounded-md bg-slate-100 text-slate-500 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
                                                title={t('apps.move_down')}
                                            >
                                                <span className="material-symbols-outlined text-sm">arrow_downward</span>
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isActionLoading}
                                                onPointerDown={(event) => beginPointerDrag(event, app.id)}
                                                className="size-6 rounded-md bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600 cursor-grab active:cursor-grabbing disabled:opacity-40 disabled:cursor-not-allowed"
                                                title={t('apps.drag_reorder')}
                                            >
                                                <span className="material-symbols-outlined text-sm">drag_indicator</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                                
                                <div className="mb-6">
                                    <h3 className="text-lg font-bold text-slate-800">{app.name}</h3>
                                    <div className="mt-1 flex flex-wrap items-center gap-2">
                                        <p className="text-xs text-slate-400 font-medium">{app.version} / {app.category}</p>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusClass}`}>
                                            {statusLabel}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 mt-2">
                                        {t('apps.joined_at')}: <span className="font-medium">{app.joinedAt ?? '--'}</span>
                                    </p>
                                    {storageDir && (
                                        <p className="text-[11px] text-slate-500 mt-1 truncate" title={storageDir}>
                                            {t('apps.storage_dir')}: <span className="font-medium">{storageDir}</span>
                                        </p>
                                    )}
                                    
                                    {app.progress !== undefined && (
                                        <div className="mt-3 w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                            <div className="bg-primary h-full rounded-full transition-all duration-500" style={{ width: `${app.progress}%` }}></div>
                                        </div>
                                    )}
                                </div>

                                <div className="mt-auto flex gap-3 relative">
                                    <button 
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void handleLaunchApp(app);
                                        }}
                                        disabled={launchDisabled}
                                        className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm ${
                                            launchDisabled ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-primary text-white hover:bg-blue-500 hover:shadow-primary/30'
                                        }`}
                                    >
                                        {app.progress ? t('apps.waiting') : t('apps.launch')}
                                    </button>
                                    <button 
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveMenuId(activeMenuId === app.id ? null : app.id);
                                        }}
                                        className={`size-10 flex items-center justify-center rounded-xl transition-colors ${activeMenuId === app.id ? 'bg-slate-200 text-slate-800' : 'bg-gray-50 text-slate-600 hover:bg-gray-100'}`}
                                    >
                                        <span className="material-symbols-outlined">more_vert</span>
                                    </button>
                                    
                                    {/* App Context Menu */}
                                    {activeMenuId === app.id && (
                                        <div className="absolute bottom-12 right-0 w-48 bg-white rounded-xl shadow-xl border border-gray-100 py-1 z-20 animate-in fade-in zoom-in-95 duration-100">
                                            <button 
                                                onClick={() => handleOpenConfig(app)}
                                                className="w-full text-left px-4 py-2 text-sm font-bold text-slate-600 hover:bg-primary/10 hover:text-primary flex items-center gap-2"
                                            >
                                                <span className="material-symbols-outlined text-lg">settings</span>
                                                {t('apps.configure')}
                                            </button>
                                            <div className="h-px bg-gray-100 my-1"></div>
                                            <button
                                                onClick={() => {
                                                    void handleDeleteApp(app);
                                                }}
                                                className="w-full text-left px-4 py-2 text-sm font-bold text-red-500 hover:bg-red-50 flex items-center gap-2"
                                            >
                                                <span className="material-symbols-outlined text-lg">delete</span>
                                                {t('apps.uninstall')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}

                    {/* Add New Placeholder */}
                    <div 
                        onClick={() => {
                            setActionError(null);
                            setAddForm({
                                name: '',
                                version: 'v1.0.0',
                                category:
                                    selectedCategory && selectedCategory !== 'All Apps'
                                        ? selectedCategory
                                        : DEFAULT_CATEGORY,
                                execPath: '',
                            });
                            setIsAddModalOpen(true);
                        }}
                        className="border-2 border-dashed border-slate-200 rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-white/50 hover:border-primary/50 transition-all min-h-[220px] group"
                    >
                        <div className="size-16 bg-slate-100 rounded-full flex items-center justify-center mb-4 group-hover:bg-primary/10 transition-colors">
                            <span className="material-symbols-outlined text-slate-400 text-3xl group-hover:text-primary">add</span>
                        </div>
                        <p className="font-bold text-slate-600">{t('apps.install')}</p>
                        <p className="text-xs text-slate-400 mt-1">{t('apps.drag')}</p>
                    </div>
                </div>
            </div>

            {isCategoryModalOpen && (
                <div className="absolute inset-0 z-50 flex items-center justify-center p-8 bg-slate-900/20 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="px-8 py-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <div>
                                <h2 className="text-xl font-bold text-slate-800">{t('apps.cat_modal_title')}</h2>
                                <p className="text-xs text-slate-400 mt-1">{t('apps.cat_modal_desc')}</p>
                            </div>
                            <button
                                onClick={closeCategoryModal}
                                className="size-8 rounded-full bg-white border border-gray-200 flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-500 hover:border-red-100 transition-colors"
                            >
                                <span className="material-symbols-outlined text-lg">close</span>
                            </button>
                        </div>
                        <div className="p-8 space-y-4">
                            {categoryManageError && (
                                <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700">
                                    {categoryManageError}
                                </div>
                            )}
                            <div className="flex items-center gap-2">
                                <input
                                    value={categoryDraftName}
                                    disabled={isCategoryManaging}
                                    onChange={(event) => {
                                        setCategoryManageError(null);
                                        setCategoryDraftName(event.target.value);
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            handleAddCategoryFromModal();
                                        }
                                    }}
                                    placeholder={t('apps.cat_modal_input_placeholder')}
                                    className="flex-1 px-4 py-3 rounded-xl bg-gray-50 border border-transparent focus:border-primary/40 focus:ring-2 focus:ring-primary/20 transition-all font-medium text-slate-700"
                                />
                                <button
                                    onClick={handleAddCategoryFromModal}
                                    disabled={isCategoryManaging}
                                    className="px-4 py-3 rounded-xl bg-primary text-white text-xs font-bold hover:bg-blue-600 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    {t('apps.cat_modal_add')}
                                </button>
                            </div>
                            <div className="max-h-72 overflow-y-auto rounded-2xl border border-gray-100 bg-gray-50/60 divide-y divide-gray-100">
                                {categories.filter((cat) => cat !== 'All Apps').length === 0 ? (
                                    <div className="px-4 py-6 text-center text-sm text-slate-400">
                                        {t('apps.cat_modal_empty')}
                                    </div>
                                ) : (
                                    categories
                                        .filter((cat) => cat !== 'All Apps')
                                        .map((cat) => (
                                            <div key={cat} className="flex items-center justify-between px-4 py-3">
                                                <div className="flex-1 min-w-0">
                                                    {categoryRenameTarget === cat ? (
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                value={categoryRenameDraft}
                                                                onChange={(event) => {
                                                                    setCategoryManageError(null);
                                                                    setCategoryRenameDraft(event.target.value);
                                                                }}
                                                                onKeyDown={(event) => {
                                                                    if (event.key === 'Enter') {
                                                                        event.preventDefault();
                                                                        void handleRenameCategoryFromModal();
                                                                    }
                                                                    if (event.key === 'Escape') {
                                                                        event.preventDefault();
                                                                        cancelRenameCategory();
                                                                    }
                                                                }}
                                                                className="flex-1 px-3 py-2 rounded-lg border border-primary/30 focus:border-primary/50 focus:ring-2 focus:ring-primary/20 text-sm font-medium text-slate-700"
                                                            />
                                                            <button
                                                                onClick={() => {
                                                                    void handleRenameCategoryFromModal();
                                                                }}
                                                                disabled={isCategoryManaging}
                                                                className="size-8 rounded-lg bg-primary text-white hover:bg-blue-600 transition-colors flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                                                title={t('apps.cat_modal_rename')}
                                                            >
                                                                <span className="material-symbols-outlined text-base">check</span>
                                                            </button>
                                                            <button
                                                                onClick={cancelRenameCategory}
                                                                disabled={isCategoryManaging}
                                                                className="size-8 rounded-lg bg-white border border-gray-200 text-slate-500 hover:bg-slate-100 transition-colors flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                                            >
                                                                <span className="material-symbols-outlined text-base">close</span>
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            onClick={() => setSelectedCategory(cat)}
                                                            className="text-sm font-semibold text-slate-700 hover:text-primary transition-colors text-left truncate"
                                                        >
                                                            {cat}
                                                        </button>
                                                    )}
                                                </div>
                                                {categoryRenameTarget !== cat && (
                                                    <div className="flex items-center gap-2 ml-3">
                                                        <button
                                                            onClick={() => startRenameCategory(cat)}
                                                            disabled={isCategoryManaging}
                                                            className="size-8 rounded-lg bg-white border border-blue-100 text-blue-500 hover:bg-blue-50 transition-colors flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                                            title={t('apps.cat_modal_rename')}
                                                        >
                                                            <span className="material-symbols-outlined text-base">drive_file_rename_outline</span>
                                                        </button>
                                                        <button
                                                            onClick={() => handleDeleteCategoryFromModal(cat)}
                                                            disabled={isCategoryManaging}
                                                            className="size-8 rounded-lg bg-white border border-red-100 text-red-500 hover:bg-red-50 transition-colors flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                                            title={t('apps.cat_modal_delete')}
                                                        >
                                                            <span className="material-symbols-outlined text-base">delete</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        ))
                                )}
                            </div>
                        </div>
                        <div className="px-8 py-5 bg-gray-50 flex justify-end">
                            <button
                                onClick={closeCategoryModal}
                                className="px-5 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-white transition-colors"
                            >
                                {t('common.close')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Add App Modal */}
            {isAddModalOpen && (
                <div className="absolute inset-0 z-50 flex items-center justify-center p-8 bg-slate-900/20 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="px-8 py-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <h2 className="text-xl font-bold text-slate-800">{t('apps.add')}</h2>
                            <button onClick={closeAddModal} className="size-8 rounded-full bg-white border border-gray-200 flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-500 hover:border-red-100 transition-colors">
                                <span className="material-symbols-outlined text-lg">close</span>
                            </button>
                        </div>
                        <div className="p-8 space-y-6">
                            {actionError && (
                                <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700">
                                    {actionError}
                                </div>
                            )}
                            <div
                                className="border-2 border-dashed border-primary/30 bg-primary/5 rounded-2xl min-h-36 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-primary/10 transition-colors p-4"
                                onClick={() => {
                                    void handlePickAddFile();
                                }}
                                onDragOver={(event) => {
                                    event.preventDefault();
                                }}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    const dropped = Array.from(event.dataTransfer.files ?? []);
                                    const first = dropped[0];
                                    if (!first) return;
                                    const withPath = first as File & { path?: string };
                                    const path = withPath.path?.trim();
                                    if (path) {
                                        applyPathToAddForm(path);
                                    }
                                }}
                            >
                                <span className="material-symbols-outlined text-3xl text-primary mb-2">upload_file</span>
                                <p className="text-sm font-bold text-primary">{t('apps.drag_exec_title')}</p>
                                <p className="text-xs text-slate-500 mt-1">{t('apps.drag_exec_hint')}</p>
                                <div className="mt-3 flex gap-2">
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void handlePickAddFile();
                                        }}
                                        className="px-3 py-1.5 rounded-full text-[10px] font-bold bg-white border border-slate-200 text-slate-700 hover:border-primary/50 hover:text-primary"
                                    >
                                        {t('apps.pick_exec')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void handlePickAddDirectory();
                                        }}
                                        className="px-3 py-1.5 rounded-full text-[10px] font-bold bg-white border border-slate-200 text-slate-700 hover:border-primary/50 hover:text-primary"
                                    >
                                        {t('explorer.select_folder')}
                                    </button>
                                </div>
                            </div>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.form.app_name')}</label>
                                    <input
                                        type="text"
                                        value={addForm.name}
                                        onChange={(event) =>
                                            setAddForm((prev) => ({
                                                ...prev,
                                                name: event.target.value,
                                            }))
                                        }
                                        placeholder={t('apps.form.app_name_placeholder')}
                                        className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.form.version')}</label>
                                        <input
                                            type="text"
                                            value={addForm.version}
                                            onChange={(event) =>
                                                setAddForm((prev) => ({
                                                    ...prev,
                                                    version: event.target.value,
                                                }))
                                            }
                                            placeholder={t('apps.form.version_placeholder')}
                                            className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.form.category')}</label>
                                        <select
                                            value={addForm.category}
                                            onChange={(event) =>
                                                setAddForm((prev) => ({
                                                    ...prev,
                                                    category: event.target.value,
                                                }))
                                            }
                                            className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700 cursor-pointer"
                                        >
                                            {availableCategories.map((cat) => (
                                                <option key={cat}>{cat}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.exec_path')}</label>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            value={addForm.execPath}
                                            onChange={(event) =>
                                                setAddForm((prev) => ({
                                                    ...prev,
                                                    execPath: event.target.value,
                                                }))
                                            }
                                            placeholder={appsRootPath}
                                            className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700 font-mono text-sm"
                                        />
                                        <button
                                            type="button"
                                            title={t('apps.pick_exec')}
                                            onClick={() => {
                                                void handlePickAddFile();
                                            }}
                                            className="px-3 bg-gray-100 rounded-xl hover:bg-gray-200 text-slate-600"
                                        >
                                            <span className="material-symbols-outlined">folder_open</span>
                                        </button>
                                    </div>
                                    <p className="text-[10px] text-slate-400 mt-1 ml-1">
                                        {t('apps.portable_layout_hint', { root: appsRootPath })}
                                    </p>
                                </div>
                            </div>
                        </div>
                        <div className="px-8 py-6 bg-gray-50 flex justify-end gap-3">
                            <button onClick={closeAddModal} className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-white hover:text-slate-700 transition-colors">{t('common.cancel')}</button>
                            <button
                                disabled={isActionLoading}
                                onClick={() => {
                                    void handleSubmitAddApp();
                                }}
                                className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-blue-600 shadow-lg shadow-primary/30 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isActionLoading ? t('apps.saving') : t('apps.add')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Config Modal */}
            {isConfigModalOpen && selectedApp && configForm && (
                <div className="absolute inset-0 z-50 flex items-center justify-center p-8 bg-slate-900/20 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="px-8 py-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <div className="flex items-center gap-3">
                                <div className={`size-8 rounded-lg ${configForm.iconColor} flex items-center justify-center text-slate-700`}>
                                     <span className="material-symbols-outlined text-sm">{configForm.icon}</span>
                                </div>
                                <h2 className="text-xl font-bold text-slate-800">{t('apps.settings')}</h2>
                            </div>
                            <button onClick={closeConfigModal} className="size-8 rounded-full bg-white border border-gray-200 flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-500 hover:border-red-100 transition-colors">
                                <span className="material-symbols-outlined text-lg">close</span>
                            </button>
                        </div>
                        <div className="p-8 space-y-5">
                            {actionError && (
                                <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700">
                                    {actionError}
                                </div>
                            )}
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.exec_path')}</label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={configForm.execPath}
                                        onChange={(event) =>
                                            setConfigForm((prev) =>
                                                prev
                                                    ? {
                                                          ...prev,
                                                          execPath: event.target.value,
                                                      }
                                                    : prev,
                                            )
                                        }
                                        placeholder={`D:/Apps/${selectedApp.name.replace(/\s/g, '')}/${selectedApp.name}.exe`}
                                        className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700 font-mono text-sm"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            void handlePickExecutable();
                                        }}
                                        title={t('apps.pick_exec')}
                                        className="px-3 bg-gray-100 rounded-xl hover:bg-gray-200 text-slate-600"
                                    >
                                        <span className="material-symbols-outlined">folder_open</span>
                                    </button>
                                </div>
                            </div>
                             <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.launch_args')}</label>
                                <input
                                    type="text"
                                    value={configForm.launchArgs}
                                    onChange={(event) =>
                                        setConfigForm((prev) =>
                                            prev
                                                ? {
                                                      ...prev,
                                                      launchArgs: event.target.value,
                                                  }
                                                : prev,
                                        )
                                    }
                                    placeholder={t('apps.form.launch_args_placeholder')}
                                    className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700 font-mono text-sm"
                                />
                                <p className="text-[10px] text-slate-400 mt-1 ml-1">{t('apps.form.launch_args_example')}</p>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t('apps.form.category')}</label>
                                <select
                                    value={configForm.category}
                                    onChange={(event) =>
                                        setConfigForm((prev) =>
                                            prev
                                                ? {
                                                      ...prev,
                                                      category: event.target.value,
                                                  }
                                                : prev,
                                        )
                                    }
                                    className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700 cursor-pointer"
                                >
                                     {availableCategories.map((cat) => (
                                         <option key={cat}>{cat}</option>
                                     ))}
                                </select>
                            </div>
                        </div>
                        <div className="px-8 py-6 bg-gray-50 flex justify-end gap-3">
                            <button onClick={closeConfigModal} className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-white hover:text-slate-700 transition-colors">{t('common.cancel')}</button>
                            <button
                                disabled={isActionLoading}
                                onClick={() => {
                                    void handleSaveConfig();
                                }}
                                className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-blue-600 shadow-lg shadow-primary/30 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isActionLoading ? t('apps.saving') : t('apps.save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

function sortAppsByOrder(items: AppItem[]): AppItem[] {
    return [...items]
        .sort((left, right) => {
            const leftOrder =
                typeof left.sortOrder === 'number' && Number.isFinite(left.sortOrder)
                    ? left.sortOrder
                    : Number.MAX_SAFE_INTEGER;
            const rightOrder =
                typeof right.sortOrder === 'number' && Number.isFinite(right.sortOrder)
                    ? right.sortOrder
                    : Number.MAX_SAFE_INTEGER;

            return leftOrder - rightOrder || left.name.localeCompare(right.name);
        })
        .map((item, index) => ({
            ...item,
            sortOrder: index + 1,
        }));
}

function filterAppsByCategory(items: AppItem[], selectedCategory: string, allCategoryLabel: string): AppItem[] {
    if (selectedCategory === 'All Apps' || selectedCategory === allCategoryLabel) {
        return items;
    }

    return items.filter((app) => app.category === selectedCategory);
}

function reorderAppsByVisibleSubset(
    allApps: AppItem[],
    visibleApps: AppItem[],
    sourceId: string,
    targetId: string,
): AppItem[] | null {
    const sourceIndex = visibleApps.findIndex((item) => item.id === sourceId);
    const targetIndex = visibleApps.findIndex((item) => item.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
        return null;
    }

    const nextVisible = [...visibleApps];
    const [moved] = nextVisible.splice(sourceIndex, 1);
    nextVisible.splice(targetIndex, 0, moved);

    const visibleMap = new Map(nextVisible.map((item) => [item.id, item] as const));
    const visibleQueue = [...nextVisible];
    const nextAll = allApps.map((item) => {
        if (!visibleMap.has(item.id)) {
            return item;
        }
        return visibleQueue.shift() ?? item;
    });

    return nextAll.map((item, index) => ({
        ...item,
        sortOrder: index + 1,
    }));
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

function areIdOrdersEqual(left: string[], right: string[]): boolean {
    if (left.length !== right.length) {
        return false;
    }
    for (let index = 0; index < left.length; index += 1) {
        if (left[index] !== right[index]) {
            return false;
        }
    }
    return true;
}

function inferAppNameFromPath(path: string): string {
    const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0) {
        return 'New App';
    }

    const lastSegment = segments[segments.length - 1];
    const fileName = lastSegment.replace(/\.[^.]+$/, '');
    return fileName || lastSegment;
}

function inferStorageDirectory(execPath?: string): string | null {
    const trimmed = execPath?.trim();
    if (!trimmed) {
        return null;
    }

    const normalized = trimmed.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!normalized) {
        return null;
    }

    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0) {
        return null;
    }

    const lastSegment = segments[segments.length - 1];
    const looksLikeFile = /\.[^./\\]+$/.test(lastSegment);
    if (!looksLikeFile) {
        return normalized;
    }

    if (segments.length === 1) {
        return normalized;
    }

    return segments.slice(0, -1).join('/');
}

function parseLaunchArgs(rawArgs: string | undefined): string[] {
    const input = rawArgs?.trim() ?? '';
    if (!input) {
        return [];
    }

    const args: string[] = [];
    let current = '';
    let quote: '"' | "'" | null = null;

    for (let index = 0; index < input.length; index += 1) {
        const char = input[index];

        if ((char === '"' || char === "'") && !quote) {
            quote = char;
            continue;
        }
        if (quote && char === quote) {
            quote = null;
            continue;
        }
        if (!quote && /\s/.test(char)) {
            if (current) {
                args.push(current);
                current = '';
            }
            continue;
        }
        if (char === '\\' && index + 1 < input.length) {
            const next = input[index + 1];
            if (next === '"' || next === "'" || next === '\\') {
                current += next;
                index += 1;
                continue;
            }
        }
        current += char;
    }

    if (current) {
        args.push(current);
    }
    return args;
}

export default AppManager;
