import React, { useEffect, useState } from 'react';
import Sidebar from './components/Sidebar';
import FileExplorer from './components/FileExplorer';
import AppManager from './components/AppManager';
import CreamyShelf from './components/CreamyShelf';
import Settings from './components/Settings';
import { NavPage } from './types';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { UiFeedbackProvider } from './contexts/UiFeedbackContext';
import { toolboxGateway } from './services/ipc';

const PreferencesBootstrap: React.FC = () => {
  const { setLanguage } = useLanguage();
  const { setTheme } = useTheme();

  useEffect(() => {
    let isMounted = true;
    const loadPreferences = async () => {
      try {
        const cachedLanguage =
          typeof window !== 'undefined' ? window.localStorage.getItem('pm.ui.language') : null;
        const cachedTheme =
          typeof window !== 'undefined' ? window.localStorage.getItem('pm.ui.theme') : null;
        const hasCachedLanguage = cachedLanguage === 'en' || cachedLanguage === 'zh';
        const hasCachedTheme = cachedTheme === 'light' || cachedTheme === 'dark';

        const items = await toolboxGateway.config.get({
          keys: ['UI_LANGUAGE', 'UI_THEME'],
        });
        if (!isMounted) return;
        const language = items.UI_LANGUAGE;
        const theme = items.UI_THEME;
        if (!hasCachedLanguage && (language === 'en' || language === 'zh')) {
          setLanguage(language);
        }
        if (!hasCachedTheme && (theme === 'light' || theme === 'dark')) {
          setTheme(theme);
        }
      } catch {
        // Ignore bootstrap config failures and keep local defaults.
      }
    };

    void loadPreferences();
    return () => {
      isMounted = false;
    };
  }, [setLanguage, setTheme]);

  return null;
};

const AppContent: React.FC = () => {
  const [currentPage, setCurrentPage] = useState<NavPage>(NavPage.FileExplorer);
  const { theme } = useTheme();

  const renderPage = () => {
    switch (currentPage) {
      case NavPage.FileExplorer:
        return <FileExplorer />;
      case NavPage.AppManager:
        return <AppManager />;
      case NavPage.CreamyShelf:
        return <CreamyShelf />;
      case NavPage.Settings:
        return <Settings />;
      default:
        return <FileExplorer />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden rounded-xl transition-all duration-500 relative z-0">
      {/* Sidebar */}
      <Sidebar currentPage={currentPage} onNavigate={setCurrentPage} />
      
      {/* Main Content Area */}
      <main className="flex-1 flex flex-col relative overflow-hidden transition-all duration-300 z-10">
        {renderPage()}
      </main>
      
      {/* Rich Background Decor */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
          {/* Main Blobs */}
          <div className={`absolute -top-[10%] -right-[10%] size-[600px] rounded-full blur-[120px] transition-colors duration-700 opacity-60 mix-blend-multiply dark:mix-blend-screen ${theme === 'light' ? 'bg-pastel-peach' : 'bg-purple-900/30'}`}></div>
          <div className={`absolute top-[20%] -left-[10%] size-[500px] rounded-full blur-[100px] transition-colors duration-700 opacity-60 mix-blend-multiply dark:mix-blend-screen ${theme === 'light' ? 'bg-pastel-mint' : 'bg-blue-900/30'}`}></div>
          <div className={`absolute -bottom-[20%] right-[20%] size-[600px] rounded-full blur-[120px] transition-colors duration-700 opacity-60 mix-blend-multiply dark:mix-blend-screen ${theme === 'light' ? 'bg-pastel-lavender' : 'bg-indigo-900/30'}`}></div>
          
          {/* Accent Blobs */}
          <div className={`absolute top-[40%] right-[30%] size-[200px] rounded-full blur-[60px] transition-colors duration-700 opacity-40 ${theme === 'light' ? 'bg-pastel-rose' : 'bg-pink-900/20'}`}></div>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <UiFeedbackProvider>
          <PreferencesBootstrap />
          <AppContent />
        </UiFeedbackProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
};

export default App;
