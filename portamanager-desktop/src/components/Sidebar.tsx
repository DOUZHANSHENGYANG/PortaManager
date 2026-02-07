import React from 'react';
import { NavPage } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';

interface SidebarProps {
    currentPage: NavPage;
    onNavigate: (page: NavPage) => void;
}

const Sidebar: React.FC<SidebarProps> = ({ currentPage, onNavigate }) => {
    const { t } = useLanguage();
    const { theme, toggleTheme } = useTheme();

    const navItems = [
        { id: NavPage.FileExplorer, label: t('nav.explorer'), icon: 'folder_open' },
        { id: NavPage.AppManager, label: t('nav.apps'), icon: 'grid_view' },
        { id: NavPage.CreamyShelf, label: t('nav.shelf'), icon: 'shelves' },
    ];

    return (
        <aside 
            className="w-64 flex-shrink-0 backdrop-blur-xl border-r border-white/20 flex flex-col justify-between p-4 z-20 transition-colors duration-300 shadow-xl"
            style={{ backgroundColor: 'var(--bg-surface-glass)' }}
        >
            <div className="flex flex-col gap-6">
                {/* Brand */}
                <div className="flex items-center gap-3 px-2 py-4">
                    <div className="size-10 rounded-xl bg-gradient-to-br from-primary to-orange-300 flex items-center justify-center text-primary-fg shadow-lg shadow-primary/30">
                        <span className="material-symbols-outlined">rocket_launch</span>
                    </div>
                    <div>
                        <h1 className="font-bold text-lg tracking-tight text-slate-800">PortaManager</h1>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest opacity-70">v2.3.0</p>
                    </div>
                </div>

                {/* Navigation */}
                <nav className="flex flex-col gap-2">
                    {navItems.map((item) => (
                        <button
                            key={item.id}
                            onClick={() => onNavigate(item.id)}
                            className={`flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-200 group relative overflow-hidden ${
                                currentPage === item.id
                                    ? 'bg-primary/10 text-primary font-bold shadow-sm'
                                    : 'text-slate-500 hover:bg-white/40 hover:text-slate-700'
                            }`}
                        >
                             {currentPage === item.id && (
                                <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary rounded-r-full"></div>
                             )}
                            <span className={`material-symbols-outlined ${currentPage === item.id ? 'material-symbols-fill' : ''}`}>
                                {item.icon}
                            </span>
                            <span>{item.label}</span>
                        </button>
                    ))}
                </nav>
            </div>

            {/* Bottom Section */}
            <div className="flex flex-col gap-4 mt-auto">
                {/* Storage Widget */}
                <div className="p-4 bg-white/30 dark:bg-black/20 rounded-2xl border border-white/20 shadow-sm backdrop-blur-md group hover:bg-white/40 transition-colors">
                    <div className="flex justify-between items-center mb-2">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest group-hover:text-slate-600 transition-colors">{t('storage.label')}</p>
                        <span className="material-symbols-outlined text-primary text-xs">database</span>
                    </div>
                    <div className="w-full bg-slate-200/50 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-primary h-full rounded-full w-[65%] shadow-[0_0_10px_rgba(var(--color-primary),0.5)]"></div>
                    </div>
                    <p className="text-[10px] mt-2 text-slate-500 font-medium">{t('storage.detail', { used: '12.4 GB', total: '32 GB' })}</p>
                </div>

                {/* Controls */}
                <div className="grid grid-cols-5 gap-2">
                    <button 
                        onClick={() => onNavigate(NavPage.Settings)}
                        className={`col-span-3 flex items-center justify-center gap-2 px-2 py-3 rounded-2xl transition-all duration-300 border border-transparent ${
                            currentPage === NavPage.Settings 
                            ? 'bg-primary text-primary-fg shadow-lg shadow-primary/25' 
                            : 'bg-white/30 dark:bg-white/5 hover:bg-white/50 text-slate-600 hover:text-slate-800 border-white/20'
                        }`}
                    >
                        <span className={`material-symbols-outlined text-[20px] ${currentPage === NavPage.Settings ? 'material-symbols-fill' : ''}`}>settings</span>
                        <span className="text-xs font-bold uppercase tracking-wider">{t('settings.title')}</span>
                    </button>
                    
                    <button 
                        onClick={toggleTheme}
                        className="col-span-2 flex items-center justify-center rounded-2xl transition-all duration-300 bg-white/30 dark:bg-white/5 hover:bg-white/50 text-slate-600 hover:text-primary border border-white/20 group"
                        title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
                    >
                        <span className="material-symbols-outlined transition-transform duration-500 group-hover:rotate-180 group-active:scale-90">
                            {theme === 'light' ? 'light_mode' : 'dark_mode'}
                        </span>
                    </button>
                </div>
            </div>
        </aside>
    );
};

export default Sidebar;