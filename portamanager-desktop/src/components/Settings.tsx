import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { GatewayError, getGatewayMode, toolboxGateway } from '../services/ipc';

type UiLanguage = 'en' | 'zh';
type ThemeMode = 'light' | 'dark';

interface SettingsState {
    filesPath: string;
    appsPath: string;
    shelfPath: string;
    scale: number;
}

const DEFAULT_SETTINGS: SettingsState = {
    filesPath: 'D:/PortableData/Files',
    appsPath: 'D:/PortableData/Apps',
    shelfPath: 'D:/PortableData/Shelf',
    scale: 100,
};

const Settings: React.FC = () => {
    const { language, setLanguage, t } = useLanguage();
    const { theme, setTheme } = useTheme();

    const [settings, setSettings] = useState<SettingsState>(DEFAULT_SETTINGS);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saveMessage, setSaveMessage] = useState<string | null>(null);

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

    const loadConfig = useCallback(async () => {
        setIsLoading(true);
        setError(null);

        try {
            const items = await toolboxGateway.config.get({
                keys: [
                    'PATH_FILES_ROOT',
                    'PATH_APPS_ROOT',
                    'PATH_SHELF_ROOT',
                    'UI_SCALE',
                    'UI_LANGUAGE',
                    'UI_THEME',
                ],
            });

            const scale = Number.parseInt(items.UI_SCALE ?? '100', 10);
            const uiLanguage = items.UI_LANGUAGE as UiLanguage | undefined;
            const uiTheme = items.UI_THEME as ThemeMode | undefined;

            setSettings({
                filesPath: items.PATH_FILES_ROOT ?? DEFAULT_SETTINGS.filesPath,
                appsPath: items.PATH_APPS_ROOT ?? DEFAULT_SETTINGS.appsPath,
                shelfPath: items.PATH_SHELF_ROOT ?? DEFAULT_SETTINGS.shelfPath,
                scale:
                    Number.isFinite(scale) && scale >= 80 && scale <= 140
                        ? scale
                        : DEFAULT_SETTINGS.scale,
            });

            if (uiLanguage === 'en' || uiLanguage === 'zh') {
                setLanguage(uiLanguage);
            }
            if (uiTheme === 'light' || uiTheme === 'dark') {
                setTheme(uiTheme);
            }
        } catch (loadError) {
            setError(formatErrorMessage(loadError));
        } finally {
            setIsLoading(false);
        }
    }, [formatErrorMessage, setLanguage, setTheme]);

    useEffect(() => {
        void loadConfig();
    }, [loadConfig]);

    const pathRows = useMemo(
        () => [
            {
                key: 'filesPath' as const,
                label: t('settings.file_path'),
                icon: 'folder_open',
                color: 'bg-pastel-rose text-rose-500',
            },
            {
                key: 'appsPath' as const,
                label: t('settings.app_path'),
                icon: 'grid_view',
                color: 'bg-pastel-mint text-emerald-500',
            },
            {
                key: 'shelfPath' as const,
                label: t('settings.shelf_path'),
                icon: 'shelves',
                color: 'bg-pastel-lavender text-purple-500',
            },
        ],
        [t],
    );

    const handleBrowsePath = (key: keyof Pick<SettingsState, 'filesPath' | 'appsPath' | 'shelfPath'>) => {
        const current = settings[key];
        const next = prompt('Set path', current);
        if (next === null) {
            return;
        }
        setSaveMessage(null);
        setSettings((prev) => ({
            ...prev,
            [key]: next.trim() || current,
        }));
    };

    const handleSaveSettings = async () => {
        setIsSaving(true);
        setError(null);
        setSaveMessage(null);

        try {
            await toolboxGateway.config.set({
                items: {
                    PATH_FILES_ROOT: settings.filesPath,
                    PATH_APPS_ROOT: settings.appsPath,
                    PATH_SHELF_ROOT: settings.shelfPath,
                    UI_SCALE: String(settings.scale),
                    UI_LANGUAGE: language,
                    UI_THEME: theme,
                },
            });
            setSaveMessage('Settings saved');
        } catch (saveError) {
            setError(formatErrorMessage(saveError));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="flex flex-col h-full w-full overflow-y-auto">
            <header className="h-20 px-12 flex items-center justify-between bg-bg-light/80 backdrop-blur-md sticky top-0 z-10 transition-colors duration-300">
                <h1 className="text-3xl font-bold text-slate-800">{t('settings.title')}</h1>
                <div className="text-right">
                    <p className="text-xs text-slate-500">
                        Data Source:{' '}
                        <span className="font-bold uppercase text-primary">{gatewayMode}</span>
                    </p>
                    {(isLoading || isSaving) && (
                        <p className="text-xs font-bold text-slate-400 animate-pulse mt-1">
                            {isSaving ? 'Saving settings...' : 'Loading settings...'}
                        </p>
                    )}
                </div>
            </header>

            <div className="flex-1 w-full px-12 pb-12">
                <div className="mx-auto max-w-4xl">
                    <p className="text-slate-500 mb-8">{t('settings.desc')}</p>

                    {error && (
                        <div className="mb-6 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
                            Settings action failed: {error}
                        </div>
                    )}

                    {saveMessage && (
                        <div className="mb-6 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700">
                            {saveMessage}
                        </div>
                    )}

                    {/* Section 1 */}
                    <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-4">
                        <span className="material-symbols-outlined text-primary">storage</span>
                        {t('settings.dir_config')}
                    </h3>
                    <div className="space-y-4 mb-10">
                        {pathRows.map((item) => (
                            <div
                                key={item.key}
                                className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm hover:shadow-md transition-shadow"
                            >
                                <div className="flex items-center gap-4">
                                    <div className={`size-12 rounded-full flex items-center justify-center ${item.color}`}>
                                        <span className="material-symbols-outlined">{item.icon}</span>
                                    </div>
                                    <div>
                                        <p className="font-bold text-sm text-slate-700">{item.label}</p>
                                        <p className="text-xs text-slate-400 font-mono mt-0.5">
                                            {settings[item.key]}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => handleBrowsePath(item.key)}
                                    className="bg-gray-50 hover:bg-gray-100 px-5 py-2 rounded-full text-xs font-bold text-slate-600 transition-colors border border-gray-100"
                                >
                                    {t('settings.browse')}
                                </button>
                            </div>
                        ))}
                    </div>

                    {/* Section 2 */}
                    <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-4">
                        <span className="material-symbols-outlined text-purple-400">palette</span>
                        {t('settings.appearance')}
                    </h3>

                    {/* Language Switcher */}
                    <div className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm mb-4">
                        <div className="flex items-center gap-4">
                            <div className="size-12 rounded-full bg-blue-50 flex items-center justify-center text-blue-500">
                                <span className="material-symbols-outlined">translate</span>
                            </div>
                            <div>
                                <p className="font-bold text-sm text-slate-700">{t('settings.lang')}</p>
                                <p className="text-xs text-slate-400">{t('settings.lang_desc')}</p>
                            </div>
                        </div>
                        <div className="flex p-1 bg-gray-100 rounded-full">
                            <button
                                onClick={() => {
                                    setSaveMessage(null);
                                    setLanguage('en');
                                }}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${language === 'en' ? 'bg-white shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                English
                            </button>
                            <button
                                onClick={() => {
                                    setSaveMessage(null);
                                    setLanguage('zh');
                                }}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${language === 'zh' ? 'bg-white shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                中文
                            </button>
                        </div>
                    </div>

                    <div className="p-6 bg-white rounded-2xl border border-white shadow-sm mb-4">
                        <div className="flex justify-between items-center mb-4">
                            <div className="flex gap-4 items-center">
                                <div className="size-10 rounded-full bg-purple-50 flex items-center justify-center text-purple-500">
                                    <span className="material-symbols-outlined">aspect_ratio</span>
                                </div>
                                <div>
                                    <p className="font-bold text-sm text-slate-700">{t('settings.scaling')}</p>
                                    <p className="text-xs text-slate-400">{t('settings.scaling_desc')}</p>
                                </div>
                            </div>
                            <span className="text-sm font-bold text-purple-500">{settings.scale}%</span>
                        </div>
                        <input
                            min={80}
                            max={140}
                            step={5}
                            type="range"
                            value={settings.scale}
                            onChange={(event) => {
                                setSaveMessage(null);
                                setSettings((prev) => ({
                                    ...prev,
                                    scale: Number.parseInt(event.target.value, 10),
                                }));
                            }}
                            className="w-full accent-purple-500 h-2 bg-purple-100 rounded-lg appearance-none cursor-pointer"
                        />
                    </div>

                    <div className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm mb-8">
                        <div className="flex items-center gap-4">
                            <div className="size-12 rounded-full bg-orange-50 flex items-center justify-center text-orange-500">
                                <span className="material-symbols-outlined">dark_mode</span>
                            </div>
                            <div>
                                <p className="font-bold text-sm text-slate-700">{t('settings.theme')}</p>
                                <p className="text-xs text-slate-400">{t('settings.theme_desc')}</p>
                            </div>
                        </div>
                        <select
                            value={theme}
                            onChange={(event) => {
                                setSaveMessage(null);
                                setTheme(event.target.value as ThemeMode);
                            }}
                            className="bg-gray-50 border-none rounded-full text-xs font-bold px-4 py-2 text-slate-600 cursor-pointer focus:ring-0"
                        >
                            <option value="light">Light Cream</option>
                            <option value="dark">Dark Space</option>
                        </select>
                    </div>

                    <div className="flex justify-end">
                        <button
                            disabled={isSaving || isLoading}
                            onClick={() => {
                                void handleSaveSettings();
                            }}
                            className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-blue-600 shadow-lg shadow-primary/30 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isSaving ? 'Saving...' : 'Save Settings'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Settings;
