import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';

const Settings: React.FC = () => {
    const { language, setLanguage, t } = useLanguage();
    const { theme, setTheme } = useTheme();

    return (
        <div className="flex flex-col h-full w-full overflow-y-auto">
             <header className="h-20 px-12 flex items-center bg-bg-light/80 backdrop-blur-md sticky top-0 z-10 transition-colors duration-300">
                <h1 className="text-3xl font-bold text-slate-800">{t('settings.title')}</h1>
            </header>
            
            <div className="flex-1 w-full px-12 pb-12">
                <div className="mx-auto max-w-4xl">
                    <p className="text-slate-500 mb-8">{t('settings.desc')}</p>

                    {/* Section 1 */}
                    <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-4">
                        <span className="material-symbols-outlined text-primary">storage</span>
                        {t('settings.dir_config')}
                    </h3>
                    <div className="space-y-4 mb-10">
                        {[
                            { label: t('settings.file_path'), path: 'D:/PortableData/Files', icon: 'folder_open', color: 'bg-pastel-rose text-rose-500' },
                            { label: t('settings.app_path'), path: 'D:/PortableData/Apps', icon: 'grid_view', color: 'bg-pastel-mint text-emerald-500' },
                            { label: t('settings.shelf_path'), path: 'D:/PortableData/Shelf', icon: 'shelves', color: 'bg-pastel-lavender text-purple-500' },
                        ].map((item, i) => (
                            <div key={i} className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm hover:shadow-md transition-shadow">
                                <div className="flex items-center gap-4">
                                    <div className={`size-12 rounded-full flex items-center justify-center ${item.color}`}>
                                        <span className="material-symbols-outlined">{item.icon}</span>
                                    </div>
                                    <div>
                                        <p className="font-bold text-sm text-slate-700">{item.label}</p>
                                        <p className="text-xs text-slate-400 font-mono mt-0.5">{item.path}</p>
                                    </div>
                                </div>
                                <button className="bg-gray-50 hover:bg-gray-100 px-5 py-2 rounded-full text-xs font-bold text-slate-600 transition-colors border border-gray-100">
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
                                onClick={() => setLanguage('en')}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${language === 'en' ? 'bg-white shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                English
                            </button>
                            <button 
                                onClick={() => setLanguage('zh')}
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
                            <span className="text-sm font-bold text-purple-500">100%</span>
                        </div>
                        <input type="range" className="w-full accent-purple-500 h-2 bg-purple-100 rounded-lg appearance-none cursor-pointer" />
                    </div>

                     <div className="flex items-center justify-between p-5 bg-white rounded-2xl border border-white shadow-sm">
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
                            onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}
                            className="bg-gray-50 border-none rounded-full text-xs font-bold px-4 py-2 text-slate-600 cursor-pointer focus:ring-0"
                        >
                            <option value="light">Light Cream</option>
                            <option value="dark">Dark Space</option>
                        </select>
                    </div>

                </div>
            </div>
        </div>
    );
};

export default Settings;