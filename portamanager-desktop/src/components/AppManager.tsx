import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { AppItem } from '../types';
import { GatewayError, getGatewayMode, toolboxGateway } from '../services/ipc';

interface AddAppForm {
    name: string;
    version: string;
    category: string;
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

const AppManager: React.FC = () => {
    const { t } = useLanguage();
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
    const [selectedApp, setSelectedApp] = useState<AppItem | null>(null);
    const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

    // State for customizable categories
    const [categories, setCategories] = useState(['All Apps', 'Design', 'Development', 'Productivity', 'Utilities']);
    const [selectedCategory, setSelectedCategory] = useState('All Apps');
    const [isEditingCats, setIsEditingCats] = useState(false);

    const handleAddCategory = () => {
        const name = prompt(t('apps.add_cat'));
        if (name && !categories.includes(name)) {
            setCategories([...categories, name]);
        }
    };

    const handleDeleteCategory = (cat: string) => {
        if (cat === 'All Apps') return;
        if (confirm(`Delete category "${cat}"?`)) {
            setCategories(categories.filter(c => c !== cat));
            if (selectedCategory === cat) setSelectedCategory('All Apps');
        }
    };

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
    const [isAppsLoading, setIsAppsLoading] = useState(true);
    const [appsError, setAppsError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [addForm, setAddForm] = useState<AddAppForm>({
        name: '',
        version: 'v1.0.0',
        category: DEFAULT_CATEGORY,
    });
    const [configForm, setConfigForm] = useState<ConfigForm | null>(null);
    const gatewayMode = getGatewayMode();

    const formatErrorMessage = useCallback((error: unknown): string => {
        if (error instanceof GatewayError) {
            return `${error.code}: ${error.message}`;
        }

        if (error instanceof Error) {
            return error.message;
        }

        return 'Unknown error';
    }, []);

    const refreshApps = useCallback(async () => {
        setIsAppsLoading(true);
        setAppsError(null);

        try {
            const items = await toolboxGateway.app.list();
            setApps(items);

            const dynamicCategories = [...new Set(items.map((item) => item.category).filter(Boolean))];
            setCategories((prev) => {
                const customCategories = prev.filter(
                    (cat) => cat !== 'All Apps' && !dynamicCategories.includes(cat),
                );
                const merged = ['All Apps', ...dynamicCategories, ...customCategories];
                return [...new Set(merged)];
            });
        } catch (error) {
            setAppsError(formatErrorMessage(error));
        } finally {
            setIsAppsLoading(false);
        }
    }, [formatErrorMessage]);

    useEffect(() => {
        void refreshApps();
    }, [refreshApps]);

    const closeAddModal = () => {
        setIsAddModalOpen(false);
        setActionError(null);
        setAddForm({
            name: '',
            version: 'v1.0.0',
            category: DEFAULT_CATEGORY,
        });
    };

    const closeConfigModal = () => {
        setIsConfigModalOpen(false);
        setSelectedApp(null);
        setConfigForm(null);
        setActionError(null);
    };

    const handleSubmitAddApp = async () => {
        if (!addForm.name.trim()) {
            setActionError('App Name is required');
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
        if (!confirm(`Uninstall "${app.name}"?`)) {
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

    // Filter apps
    const filteredApps = useMemo(() => {
        if (selectedCategory === 'All Apps' || selectedCategory === t('apps.cat.all')) {
            return apps;
        }

        return apps.filter((app) => app.category === selectedCategory);
    }, [apps, selectedCategory, t]);

    const availableCategories = useMemo(() => {
        const next = categories.filter((cat) => cat !== 'All Apps');
        if (!next.includes(DEFAULT_CATEGORY)) {
            next.push(DEFAULT_CATEGORY);
        }
        return next;
    }, [categories]);

    return (
        <div 
            className="flex flex-col h-full w-full bg-bg-light relative" 
            onClick={() => setActiveMenuId(null)}
        >
             <header className="h-20 px-8 flex items-center justify-between sticky top-0 z-10 bg-bg-light/80 backdrop-blur-md">
                <h1 className="text-2xl font-bold tracking-tight text-slate-800">{t('apps.title')}</h1>
                <div className="flex gap-2">
                    <button 
                        onClick={() => setIsEditingCats(!isEditingCats)}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm transition-all border ${isEditingCats ? 'bg-orange-50 border-orange-200 text-orange-600' : 'bg-white border-gray-200 text-slate-600 hover:bg-gray-50'}`}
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

            <div className="p-8 pt-2 overflow-y-auto flex-1">
                <div className="mb-4 flex items-center justify-between">
                    <div className="text-xs text-slate-500">
                        Data Source:
                        <span className="ml-1 font-bold uppercase text-primary">{gatewayMode}</span>
                    </div>
                    <div className="flex items-center gap-3">
                        {isActionLoading && (
                            <div className="text-xs font-bold text-primary animate-pulse">Syncing changes...</div>
                        )}
                        {isAppsLoading && (
                            <div className="text-xs font-bold text-slate-400 animate-pulse">Loading apps...</div>
                        )}
                    </div>
                </div>
                {appsError && (
                    <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
                        Failed to load apps: {appsError}
                    </div>
                )}
                {actionError && !isAddModalOpen && !isConfigModalOpen && (
                    <div className="mb-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700">
                        Action failed: {actionError}
                    </div>
                )}
                {/* Categories */}
                <div className="flex gap-2 mb-8 overflow-x-auto pb-2 scrollbar-hide items-center">
                    {categories.map((cat) => (
                        <div key={cat} className="relative group">
                            <button 
                                onClick={() => setSelectedCategory(cat)}
                                className={`px-5 py-2 rounded-full text-sm font-bold whitespace-nowrap transition-all ${
                                    selectedCategory === cat 
                                    ? 'bg-primary text-white shadow-md' 
                                    : 'bg-white text-slate-500 hover:bg-gray-50'
                                }`}
                            >
                                {cat === 'All Apps' ? t('apps.cat.all') : cat}
                            </button>
                            {isEditingCats && cat !== 'All Apps' && (
                                <button 
                                    onClick={(e) => { e.stopPropagation(); handleDeleteCategory(cat); }}
                                    className="absolute -top-1 -right-1 size-5 bg-red-500 text-white rounded-full flex items-center justify-center shadow-sm hover:scale-110 transition-transform"
                                >
                                    <span className="material-symbols-outlined text-[10px]">close</span>
                                </button>
                            )}
                        </div>
                    ))}
                    {isEditingCats && (
                         <button 
                            onClick={handleAddCategory}
                            className="px-3 py-2 rounded-full bg-gray-100 text-slate-400 hover:bg-gray-200 hover:text-slate-600 transition-colors flex items-center"
                        >
                            <span className="material-symbols-outlined text-lg">add</span>
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {filteredApps.map((app) => (
                        <div key={app.id} className="bg-white rounded-2xl p-6 border border-white/50 shadow-clay hover:shadow-lg transition-all flex flex-col group relative">
                            <div className="flex justify-between items-start mb-4">
                                <div className={`size-16 rounded-2xl ${app.iconColor} flex items-center justify-center text-slate-700 shadow-inner group-hover:scale-110 transition-transform duration-300`}>
                                    <span className="material-symbols-fill material-symbols-outlined text-3xl opacity-75">{app.icon}</span>
                                </div>
                                <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                    app.status === 'Ready' ? 'bg-emerald-100 text-emerald-700' :
                                    app.status === 'Updating' ? 'bg-blue-100 text-blue-700' :
                                    'bg-amber-100 text-amber-700'
                                }`}>
                                    {app.status === 'Ready' ? t('apps.ready') : 
                                     app.status === 'Updating' ? t('apps.updating') : 
                                     t('apps.update')}
                                </div>
                            </div>
                            
                            <div className="mb-6">
                                <h3 className="text-lg font-bold text-slate-800">{app.name}</h3>
                                <p className="text-xs text-slate-400 font-medium mt-1">{app.version} • {app.category}</p>
                                
                                {app.progress !== undefined && (
                                    <div className="mt-3 w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                        <div className="bg-primary h-full rounded-full transition-all duration-500" style={{ width: `${app.progress}%` }}></div>
                                    </div>
                                )}
                            </div>

                            <div className="mt-auto flex gap-3 relative">
                                <button 
                                    className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm ${
                                        app.progress ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-primary text-white hover:bg-blue-500 hover:shadow-primary/30'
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
                                        <button className="w-full text-left px-4 py-2 text-sm font-bold text-slate-600 hover:bg-primary/10 hover:text-primary flex items-center gap-2">
                                            <span className="material-symbols-outlined text-lg">update</span>
                                            Check for Updates
                                        </button>
                                        <div className="h-px bg-gray-100 my-1"></div>
                                        <button
                                            onClick={() => {
                                                void handleDeleteApp(app);
                                            }}
                                            className="w-full text-left px-4 py-2 text-sm font-bold text-red-500 hover:bg-red-50 flex items-center gap-2"
                                        >
                                            <span className="material-symbols-outlined text-lg">delete</span>
                                            Uninstall
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}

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
                            <div className="border-2 border-dashed border-primary/30 bg-primary/5 rounded-2xl h-32 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-primary/10 transition-colors">
                                <span className="material-symbols-outlined text-3xl text-primary mb-2">upload_file</span>
                                <p className="text-sm font-bold text-primary">Drag & Drop Executable</p>
                                <p className="text-xs text-slate-500 mt-1">Supports .exe, .zip, .paf</p>
                            </div>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">App Name</label>
                                    <input
                                        type="text"
                                        value={addForm.name}
                                        onChange={(event) =>
                                            setAddForm((prev) => ({
                                                ...prev,
                                                name: event.target.value,
                                            }))
                                        }
                                        placeholder="e.g. VLC Media Player"
                                        className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Version</label>
                                        <input
                                            type="text"
                                            value={addForm.version}
                                            onChange={(event) =>
                                                setAddForm((prev) => ({
                                                    ...prev,
                                                    version: event.target.value,
                                                }))
                                            }
                                            placeholder="v1.0.0"
                                            className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Category</label>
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
                            </div>
                        </div>
                        <div className="px-8 py-6 bg-gray-50 flex justify-end gap-3">
                            <button onClick={closeAddModal} className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-white hover:text-slate-700 transition-colors">Cancel</button>
                            <button
                                disabled={isActionLoading}
                                onClick={() => {
                                    void handleSubmitAddApp();
                                }}
                                className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-blue-600 shadow-lg shadow-primary/30 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isActionLoading ? 'Saving...' : t('apps.add')}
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
                                    <button className="px-3 bg-gray-100 rounded-xl hover:bg-gray-200 text-slate-600">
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
                                    placeholder="--portable"
                                    className="w-full px-4 py-3 rounded-xl bg-gray-50 border-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-slate-700 font-mono text-sm"
                                />
                                <p className="text-[10px] text-slate-400 mt-1 ml-1">Example: --fullscreen --user-data-dir=./data</p>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Category</label>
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
                            <button onClick={closeConfigModal} className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-white hover:text-slate-700 transition-colors">Cancel</button>
                            <button
                                disabled={isActionLoading}
                                onClick={() => {
                                    void handleSaveConfig();
                                }}
                                className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-blue-600 shadow-lg shadow-primary/30 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isActionLoading ? 'Saving...' : t('apps.save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AppManager;
