import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { GatewayError, toolboxGateway } from '../services/ipc';
import { pickDirectory, pickFile } from '../services/desktopBridge';
import { APP_NAME, APP_VERSION } from '../constants/appMeta';

type UiLanguage = 'en' | 'zh';
type ThemeMode = 'light' | 'dark';

interface SettingsState {
  filesPath: string;
  appsPath: string;
  shelfPath: string;
  docPreviewToolPath: string;
  mediaPreviewToolPath: string;
  genericPreviewToolPath: string;
  scale: number;
}

type PathSettingKey = keyof Pick<SettingsState, 'filesPath' | 'appsPath' | 'shelfPath'>;
type ToolSettingKey = keyof Pick<
  SettingsState,
  'docPreviewToolPath' | 'mediaPreviewToolPath' | 'genericPreviewToolPath'
>;

const PATH_CONFIG_KEY_MAP: Record<PathSettingKey, 'PATH_FILES_ROOT' | 'PATH_APPS_ROOT' | 'PATH_SHELF_ROOT'> = {
  filesPath: 'PATH_FILES_ROOT',
  appsPath: 'PATH_APPS_ROOT',
  shelfPath: 'PATH_SHELF_ROOT',
};

const TOOL_CONFIG_KEY_MAP: Record<
  ToolSettingKey,
  'PREVIEW_TOOL_DOC_PATH' | 'PREVIEW_TOOL_MEDIA_PATH' | 'PREVIEW_TOOL_GENERIC_PATH'
> = {
  docPreviewToolPath: 'PREVIEW_TOOL_DOC_PATH',
  mediaPreviewToolPath: 'PREVIEW_TOOL_MEDIA_PATH',
  genericPreviewToolPath: 'PREVIEW_TOOL_GENERIC_PATH',
};

const DEFAULT_SETTINGS: SettingsState = {
  filesPath: 'D:/PortableData/Files',
  appsPath: 'D:/PortableData/Apps',
  shelfPath: 'D:/PortableData/Shelf',
  docPreviewToolPath: '',
  mediaPreviewToolPath: '',
  genericPreviewToolPath: '',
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

  const formatErrorMessage = useCallback(
    (value: unknown): string => {
      if (value instanceof GatewayError) {
        return `${value.code}: ${value.message}`;
      }

      if (value instanceof Error) {
        return value.message;
      }

      return t('common.unknown_error');
    },
    [t],
  );

  const loadConfig = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const items = await toolboxGateway.config.get({
        keys: [
          'PATH_FILES_ROOT',
          'PATH_APPS_ROOT',
          'PATH_SHELF_ROOT',
          'PREVIEW_TOOL_DOC_PATH',
          'PREVIEW_TOOL_MEDIA_PATH',
          'PREVIEW_TOOL_GENERIC_PATH',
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
        docPreviewToolPath: items.PREVIEW_TOOL_DOC_PATH ?? DEFAULT_SETTINGS.docPreviewToolPath,
        mediaPreviewToolPath: items.PREVIEW_TOOL_MEDIA_PATH ?? DEFAULT_SETTINGS.mediaPreviewToolPath,
        genericPreviewToolPath:
          items.PREVIEW_TOOL_GENERIC_PATH ?? DEFAULT_SETTINGS.genericPreviewToolPath,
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
    // 仅在页面初次挂载时加载配置，避免语言切换时被旧配置覆盖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const toolRows = useMemo(
    () => [
      {
        key: 'docPreviewToolPath' as const,
        label: language === 'zh' ? '文档预览器（可选）' : 'Document Viewer (Optional)',
        hint:
          language === 'zh'
            ? '推荐 SumatraPDF / Notepad++：用于 Office、Markdown、文本等'
            : 'Suggested: SumatraPDF / Notepad++ for Office, Markdown and text files',
        icon: 'article',
        color: 'bg-blue-50 text-blue-500',
      },
      {
        key: 'mediaPreviewToolPath' as const,
        label: language === 'zh' ? '媒体预览器（可选）' : 'Media Viewer (Optional)',
        hint:
          language === 'zh'
            ? '推荐 VLC / MPV：用于视频、音频文件'
            : 'Suggested: VLC / MPV for audio and video files',
        icon: 'movie',
        color: 'bg-purple-50 text-purple-500',
      },
      {
        key: 'genericPreviewToolPath' as const,
        label: language === 'zh' ? '通用预览器（兜底）' : 'Generic Viewer (Fallback)',
        hint:
          language === 'zh'
            ? '未匹配到专用预览器时，将优先使用此程序打开'
            : 'Used when no specific document/media viewer is matched',
        icon: 'open_in_new',
        color: 'bg-emerald-50 text-emerald-500',
      },
    ],
    [language],
  );

  const handleBrowsePath = useCallback(
    async (key: PathSettingKey) => {
      const current = settings[key];
      try {
        const selected = await pickDirectory(current);
        if (!selected || selected === current) return;

        const configKey = PATH_CONFIG_KEY_MAP[key];
        setIsSaving(true);
        setError(null);
        setSaveMessage(null);

        await toolboxGateway.config.set({
          items: {
            [configKey]: selected,
          },
        });

        setSettings((prev) => ({
          ...prev,
          [key]: selected,
        }));
        window.dispatchEvent(new Event('pm:settings-updated'));
        setSaveMessage(t('settings.saved'));
      } catch (browseError) {
        setError(formatErrorMessage(browseError));
      } finally {
        setIsSaving(false);
      }
    },
    [formatErrorMessage, settings, t],
  );

  const handleBrowseToolPath = useCallback(
    async (key: ToolSettingKey) => {
      const current = settings[key];
      try {
        const selected = await pickFile({
          initialPath: current,
          extensions: ['exe', 'com', 'bat', 'cmd', 'ps1'],
        });
        if (!selected || selected === current) return;

        const configKey = TOOL_CONFIG_KEY_MAP[key];
        setIsSaving(true);
        setError(null);
        setSaveMessage(null);

        await toolboxGateway.config.set({
          items: {
            [configKey]: selected,
          },
        });

        setSettings((prev) => ({
          ...prev,
          [key]: selected,
        }));
        window.dispatchEvent(new Event('pm:settings-updated'));
        setSaveMessage(t('settings.saved'));
      } catch (browseError) {
        setError(formatErrorMessage(browseError));
      } finally {
        setIsSaving(false);
      }
    },
    [formatErrorMessage, settings, t],
  );

  const handleClearToolPath = useCallback(
    async (key: ToolSettingKey) => {
      try {
        const configKey = TOOL_CONFIG_KEY_MAP[key];
        setIsSaving(true);
        setError(null);
        setSaveMessage(null);

        await toolboxGateway.config.set({
          items: {
            [configKey]: '',
          },
        });

        setSettings((prev) => ({
          ...prev,
          [key]: '',
        }));
        window.dispatchEvent(new Event('pm:settings-updated'));
        setSaveMessage(t('settings.saved'));
      } catch (clearError) {
        setError(formatErrorMessage(clearError));
      } finally {
        setIsSaving(false);
      }
    },
    [formatErrorMessage, t],
  );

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
          PREVIEW_TOOL_DOC_PATH: settings.docPreviewToolPath,
          PREVIEW_TOOL_MEDIA_PATH: settings.mediaPreviewToolPath,
          PREVIEW_TOOL_GENERIC_PATH: settings.genericPreviewToolPath,
          UI_SCALE: String(settings.scale),
          UI_LANGUAGE: language,
          UI_THEME: theme,
        },
      });
      window.dispatchEvent(new Event('pm:settings-updated'));
      setSaveMessage(t('settings.saved'));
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
        {(isLoading || isSaving) && (
          <p className="text-xs font-bold text-slate-400 animate-pulse mt-1">
            {isSaving ? t('settings.saving') : t('settings.loading')}
          </p>
        )}
      </header>

      <div className="flex-1 w-full px-12 pb-12">
        <div className="mx-auto max-w-4xl">
          <p className="text-slate-500 mb-8">{t('settings.desc')}</p>

          {error && (
            <div className="mb-6 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
              {t('settings.error.action_failed', { message: error })}
            </div>
          )}

          {saveMessage && (
            <div className="mb-6 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700">
              {saveMessage}
            </div>
          )}

          <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-4">
            <span className="material-symbols-outlined text-primary">storage</span>
            {t('settings.dir_config')}
          </h3>
          <div className="space-y-4 mb-10">
            {pathRows.map((item) => (
              <div
                key={item.key}
                onClick={() => {
                  if (!isLoading && !isSaving) {
                    void handleBrowsePath(item.key);
                  }
                }}
                className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm hover:shadow-md transition-shadow cursor-pointer"
              >
                <div className="flex items-center gap-4">
                  <div className={`size-12 rounded-full flex items-center justify-center ${item.color}`}>
                    <span className="material-symbols-outlined">{item.icon}</span>
                  </div>
                  <div>
                    <p className="font-bold text-sm text-slate-700">{item.label}</p>
                    <p className="text-xs text-slate-400 font-mono mt-0.5">{settings[item.key]}</p>
                  </div>
                </div>
                <button
                  disabled={isLoading || isSaving}
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleBrowsePath(item.key);
                  }}
                  className="bg-gray-50 hover:bg-gray-100 px-5 py-2 rounded-full text-xs font-bold text-slate-600 transition-colors border border-gray-100 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {t('settings.browse')}
                </button>
              </div>
            ))}
          </div>

          <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-4">
            <span className="material-symbols-outlined text-sky-500">preview</span>
            {language === 'zh' ? '外部预览工具（可选）' : 'External Preview Tools (Optional)'}
          </h3>
          <div className="space-y-3 mb-10">
            {toolRows.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`size-12 rounded-full flex items-center justify-center ${item.color}`}>
                    <span className="material-symbols-outlined">{item.icon}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-700">{item.label}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{item.hint}</p>
                    <p className="text-xs text-slate-500 font-mono mt-1 truncate">
                      {settings[item.key] || (language === 'zh' ? '未配置' : 'Not configured')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-4">
                  <button
                    disabled={isLoading || isSaving}
                    onClick={() => {
                      void handleBrowseToolPath(item.key);
                    }}
                    className="bg-gray-50 hover:bg-gray-100 px-4 py-2 rounded-full text-xs font-bold text-slate-600 transition-colors border border-gray-100 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {t('settings.browse')}
                  </button>
                  <button
                    disabled={isLoading || isSaving || !settings[item.key]}
                    onClick={() => {
                      void handleClearToolPath(item.key);
                    }}
                    className="bg-red-50 hover:bg-red-100 px-4 py-2 rounded-full text-xs font-bold text-red-500 transition-colors border border-red-100 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {language === 'zh' ? '清空' : 'Clear'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-4">
            <span className="material-symbols-outlined text-purple-400">palette</span>
            {t('settings.appearance')}
          </h3>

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
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                  language === 'en'
                    ? 'bg-white shadow-sm text-primary'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {t('settings.language.en')}
              </button>
              <button
                onClick={() => {
                  setSaveMessage(null);
                  setLanguage('zh');
                }}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                  language === 'zh'
                    ? 'bg-white shadow-sm text-primary'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {t('settings.language.zh')}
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
              <option value="light">{t('settings.theme.light')}</option>
              <option value="dark">{t('settings.theme.dark')}</option>
            </select>
          </div>

          <div className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm mb-8">
            <div className="flex items-center gap-4">
              <div className="size-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                <span className="material-symbols-outlined">info</span>
              </div>
              <div>
                <p className="font-bold text-sm text-slate-700">{t('settings.version')}</p>
                <p className="text-xs text-slate-400">{t('settings.version_desc')}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-slate-700">{APP_NAME}</p>
              <p className="text-xs font-mono text-slate-400">v{APP_VERSION}</p>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              disabled={isSaving || isLoading}
              onClick={() => {
                void handleSaveSettings();
              }}
              className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-blue-600 shadow-lg shadow-primary/30 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? t('settings.save_busy') : t('settings.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Settings;
