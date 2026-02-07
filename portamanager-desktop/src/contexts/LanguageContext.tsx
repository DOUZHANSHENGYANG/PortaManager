import React, { createContext, useState, useContext, ReactNode } from 'react';

type Language = 'en' | 'zh';

interface LanguageContextType {
    language: Language;
    setLanguage: (lang: Language) => void;
    t: (key: string, params?: Record<string, string | number>) => string;
}

const translations: Record<Language, Record<string, string>> = {
    en: {
        'nav.explorer': 'File Explorer',
        'nav.apps': 'App Manager',
        'nav.shelf': 'Creamy Shelf',
        'nav.settings': 'Settings',
        'storage.label': 'Data Usage',
        'storage.detail': '{used} of {total} used',
        'user.pro': 'Pro User',
        
        'explorer.home': 'Home',
        'explorer.docs': 'Documents',
        'explorer.projects': 'Projects',
        'explorer.search': 'Search files...',
        'explorer.title': 'Projects Directory',
        'explorer.items': 'Items',
        'explorer.selected': 'Selected',
        'explorer.ready': 'Ready',
        'explorer.col.name': 'Name',
        'explorer.col.date': 'Date Modified',
        'explorer.col.size': 'Size',
        
        'ctx.open': 'Open',
        'ctx.rename': 'Rename',
        'ctx.copy': 'Copy',
        'ctx.cut': 'Cut',
        'ctx.shelf': 'Add to Shelf',
        'ctx.delete': 'Delete',
        'ctx.props': 'Properties',
        'ctx.newFolder': 'New Folder',
        'ctx.newFile': 'New Text File',
        'ctx.refresh': 'Refresh',

        'apps.title': 'Portable Apps',
        'apps.add': 'Add New App',
        'apps.cat.all': 'All Apps',
        'apps.install': 'Install New App',
        'apps.drag': 'Drag .exe or folder here',
        'apps.launch': 'Launch',
        'apps.waiting': 'Waiting...',
        'apps.update': 'Update Available',
        'apps.updating': 'Updating',
        'apps.ready': 'Ready',
        'apps.manage_cats': 'Manage Categories',
        'apps.add_cat': 'Add Category',
        'apps.configure': 'Configure',
        'apps.settings': 'App Configuration',
        'apps.exec_path': 'Executable Path',
        'apps.launch_args': 'Launch Arguments',
        'apps.save': 'Save Configuration',
        
        'shelf.title': 'Creamy Shelf',
        'shelf.subtitle': 'Paste text (Ctrl+V) or drop files',
        'shelf.copy': 'Copy All',
        'shelf.zip': 'Zip',
        'shelf.clear': 'Clear',
        'shelf.drop': 'Drop Here',
        'shelf.path': 'Shelf Path',
        'shelf.sync': 'Cloud Sync',
        'shelf.sync_now': 'Sync Now',
        'shelf.manage': 'Manage',
        'shelf.list_title': 'Shelf Items',
        'shelf.sort_time': 'Time',
        'shelf.sort_type': 'Type',
        'shelf.paste_detected': 'Text pasted from clipboard',
        'shelf.item_note': 'Text Note',
        'shelf.item_image': 'Image',

        'settings.title': 'Settings',
        'settings.desc': 'Configure your root directories and portable environment preferences.',
        'settings.dir_config': 'Directory Configuration',
        'settings.appearance': 'Appearance',
        'settings.scaling': 'UI Scaling',
        'settings.scaling_desc': 'Adjust interface size',
        'settings.theme': 'Theme Mode',
        'settings.theme_desc': 'Switch between light and dark themes',
        'settings.lang': 'Language',
        'settings.lang_desc': 'Switch interface language',
        'settings.browse': 'Browse',
        'settings.file_path': 'File Manager Path',
        'settings.app_path': 'App Manager Path',
        'settings.shelf_path': 'Creamy Shelf Path',
    },
    zh: {
        'nav.explorer': '文件资源管理器',
        'nav.apps': '应用管理',
        'nav.shelf': '暂存架',
        'nav.settings': '设置',
        'storage.label': '数据占用',
        'storage.detail': '已用 {used} / {total}',
        'user.pro': '专业版用户',

        'explorer.home': '首页',
        'explorer.docs': '文档',
        'explorer.projects': '项目',
        'explorer.search': '搜索文件...',
        'explorer.title': '项目目录',
        'explorer.items': '项',
        'explorer.selected': '已选',
        'explorer.ready': '就绪',
        'explorer.col.name': '名称',
        'explorer.col.date': '修改日期',
        'explorer.col.size': '大小',

        'ctx.open': '打开',
        'ctx.rename': '重命名',
        'ctx.copy': '复制',
        'ctx.cut': '剪切',
        'ctx.shelf': '添加到暂存架',
        'ctx.delete': '删除',
        'ctx.props': '属性',
        'ctx.newFolder': '新建文件夹',
        'ctx.newFile': '新建文本文档',
        'ctx.refresh': '刷新',

        'apps.title': '便携应用',
        'apps.add': '添加应用',
        'apps.cat.all': '全部',
        'apps.install': '安装新应用',
        'apps.drag': '拖放 .exe 或文件夹到此处',
        'apps.launch': '启动',
        'apps.waiting': '等待中...',
        'apps.update': '可用更新',
        'apps.updating': '更新中',
        'apps.ready': '就绪',
        'apps.manage_cats': '管理分类',
        'apps.add_cat': '新建分类',
        'apps.configure': '配置',
        'apps.settings': '应用配置',
        'apps.exec_path': '执行路径',
        'apps.launch_args': '启动参数',
        'apps.save': '保存配置',

        'shelf.title': '暂存架',
        'shelf.subtitle': '支持粘贴文本 (Ctrl+V) 或拖拽文件',
        'shelf.copy': '复制全部',
        'shelf.zip': '打包压缩',
        'shelf.clear': '清空',
        'shelf.drop': '拖放到此处',
        'shelf.path': '暂存路径',
        'shelf.sync': '云同步',
        'shelf.sync_now': '立即同步',
        'shelf.manage': '管理',
        'shelf.list_title': '暂存列表',
        'shelf.sort_time': '时间',
        'shelf.sort_type': '类型',
        'shelf.paste_detected': '已从剪贴板创建文本文件',
        'shelf.item_note': '文本笔记',
        'shelf.item_image': '图片',

        'settings.title': '设置',
        'settings.desc': '配置根目录及便携环境偏好。',
        'settings.dir_config': '目录配置',
        'settings.appearance': '外观',
        'settings.scaling': '界面缩放',
        'settings.scaling_desc': '调整界面显示大小',
        'settings.theme': '主题模式',
        'settings.theme_desc': '切换深色或浅色主题',
        'settings.lang': '界面语言',
        'settings.lang_desc': '切换界面显示语言',
        'settings.browse': '浏览',
        'settings.file_path': '文件管理路径',
        'settings.app_path': '应用管理路径',
        'settings.shelf_path': '暂存架路径',
    }
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [language, setLanguage] = useState<Language>('zh');

    const t = (key: string, params?: Record<string, string | number>) => {
        let text = translations[language][key] || key;
        if (params) {
            Object.entries(params).forEach(([k, v]) => {
                text = text.replace(`{${k}}`, String(v));
            });
        }
        return text;
    };

    return (
        <LanguageContext.Provider value={{ language, setLanguage, t }}>
            {children}
        </LanguageContext.Provider>
    );
};

export const useLanguage = () => {
    const context = useContext(LanguageContext);
    if (!context) {
        throw new Error('useLanguage must be used within a LanguageProvider');
    }
    return context;
};