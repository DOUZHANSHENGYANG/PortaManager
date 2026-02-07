import React, { createContext, ReactNode, useContext, useMemo, useState } from 'react';

type Language = 'en' | 'zh';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const translations: Record<Language, Record<string, string>> = {
  en: {
    'common.loading': 'Loading...',
    'common.open_with_system': 'Open with System',
    'common.close': 'Close',
    'common.browse': 'Browse',
    'common.unknown_error': 'Unknown error',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.delete': 'Delete',

    'nav.explorer': 'File Explorer',
    'nav.apps': 'App Manager',
    'nav.shelf': 'Shelf',
    'nav.settings': 'Settings',

    'sidebar.shelf_summary': 'Shelf Files',
    'sidebar.shelf_summary_detail': '{total} items / {files} files / {size}',

    'explorer.root': 'Root',
    'explorer.home': 'Home',
    'explorer.current_relative': 'Current',
    'explorer.search': 'Search files...',
    'explorer.search_nested_hint': 'Searching file names recursively in the current directory.',
    'explorer.name': 'Name',
    'explorer.size': 'Size',
    'explorer.created_at': 'Created',
    'explorer.updated_at': 'Updated',
    'explorer.items': 'Items',
    'explorer.selected': 'Selected',
    'explorer.go_up': 'Up',
    'explorer.open': 'Open',
    'explorer.select_folder': 'Select Folder',
    'explorer.loading': 'Loading...',
    'explorer.opening': 'Opening...',
    'explorer.input_path': 'Input folder path',
    'explorer.copy_path': 'Copy path',
    'explorer.error.load_failed': 'Load failed: {message}',
    'explorer.error.open_failed': 'Open failed: {message}',
    'explorer.error.system_open_failed': 'System open failed: {message}',
    'explorer.error.folder_select_failed': 'Folder select failed: {message}',
    'explorer.preview.image_runtime': 'Image inline preview is available in Tauri runtime.',
    'explorer.preview.pdf_runtime': 'PDF inline preview is available in Tauri runtime.',
    'explorer.preview.doc_runtime': 'This file is not previewable inline here.',
    'explorer.preview.fallback': 'Please use "Open with System".',

    'ctx.open': 'Open',
    'ctx.open_with_system': 'Open with System',

    'apps.title': 'Portable Apps',
    'apps.joined_at': 'Joined',
    'apps.add': 'Add App',
    'apps.cat.all': 'All Apps',
    'apps.install': 'Install New App',
    'apps.drag': 'Drag executable or package here',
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
    'apps.storage_dir': 'Storage Folder',
    'apps.portable_layout_hint': 'Recommended: one app per subfolder under {root}.',
    'apps.launch_args': 'Launch Arguments',
    'apps.save': 'Save Configuration',
    'apps.delete_confirm': 'Uninstall "{name}"?',
    'apps.delete_cat_confirm': 'Delete category "{name}"?',
    'apps.error.app_name_required': 'App name is required.',
    'apps.error.load_failed': 'Failed to load apps: {message}',
    'apps.error.action_failed': 'Action failed: {message}',
    'apps.syncing': 'Syncing changes...',
    'apps.loading': 'Loading apps...',
    'apps.check_updates': 'Check for Updates',
    'apps.move_up': 'Move Up',
    'apps.move_down': 'Move Down',
    'apps.drag_reorder': 'Drag to Reorder',
    'apps.uninstall': 'Uninstall',
    'apps.drag_exec_title': 'Drag & Drop Executable',
    'apps.drag_exec_hint': 'Supports .exe, .zip, .paf',
    'apps.form.app_name': 'App Name',
    'apps.form.version': 'Version',
    'apps.form.category': 'Category',
    'apps.form.app_name_placeholder': 'e.g. VLC Media Player',
    'apps.form.version_placeholder': 'v1.0.0',
    'apps.form.launch_args_placeholder': '--portable',
    'apps.form.launch_args_example': 'Example: --fullscreen --user-data-dir=./data',
    'apps.pick_exec': 'Pick File',
    'apps.saving': 'Saving...',

    'shelf.title': 'Shelf',
    'shelf.subtitle':
      'Paste text (Ctrl+V), drag files, or add files from dialog. Click to preview, Ctrl+click text files to copy.',
    'shelf.copy': 'Copy All',
    'shelf.clear': 'Clear',
    'shelf.drop': 'Drop Files',
    'shelf.list_title': 'Shelf Items',
    'shelf.sort_time': 'Time',
    'shelf.sort_type': 'Type',
    'shelf.empty': 'Shelf is empty',
    'shelf.confirm_clear': 'Clear all shelf items?',
    'shelf.error.action_failed': 'Shelf action failed: {message}',
    'shelf.loading': 'Loading shelf...',
    'shelf.syncing': 'Syncing shelf...',
    'shelf.item_note': 'Note',
    'shelf.item_file': 'File',
    'shelf.add_files': 'Add Files',
    'shelf.copy_success_file': 'Copied file to clipboard.',
    'shelf.copy_success_zip': 'Copied zip package to clipboard.',
    'shelf.copy_success_zip_saved': 'Zip package exported successfully.',
    'shelf.copy_success_text': 'Copied text to clipboard.',
    'shelf.copy_error_empty': 'Shelf has no copyable content.',
    'shelf.copy_error_mix': 'Mixed item types are not supported for one-click copy.',
    'shelf.copy_error_large': 'Text is too large to copy directly.',
    'shelf.copy_error_failed': 'Copy failed: {message}',
    'shelf.add_files_error': 'Add files failed: {message}',
    'shelf.add_files_success': 'Added {count} files to shelf.',
    'shelf.preview_error': 'Preview failed: {message}',
    'shelf.preview_unsupported': 'Preview is not available for this item. Please open it with the system.',

    'settings.title': 'Settings',
    'settings.desc': 'Configure root directories and portable environment preferences.',
    'settings.dir_config': 'Directory Configuration',
    'settings.appearance': 'Appearance',
    'settings.scaling': 'UI Scaling',
    'settings.scaling_desc': 'Adjust interface size',
    'settings.theme': 'Theme Mode',
    'settings.theme_desc': 'Switch between light and dark themes',
    'settings.lang': 'Language',
    'settings.lang_desc': 'Switch interface language',
    'settings.browse': 'Browse',
    'settings.file_path': 'File Storage Directory',
    'settings.app_path': 'App Storage Directory',
    'settings.shelf_path': 'Shelf Storage Directory',
    'settings.saved': 'Settings saved.',
    'settings.saving': 'Saving settings...',
    'settings.loading': 'Loading settings...',
    'settings.error.action_failed': 'Settings action failed: {message}',
    'settings.theme.light': 'Light Cream',
    'settings.theme.dark': 'Dark Space',
    'settings.save': 'Save Settings',
    'settings.save_busy': 'Saving...',
    'settings.language.en': 'English',
    'settings.language.zh': '中文',

    'theme.switch_to_dark': 'Switch to Dark Mode',
    'theme.switch_to_light': 'Switch to Light Mode',
  },
  zh: {
    'common.loading': '加载中...',
    'common.open_with_system': '系统打开',
    'common.close': '关闭',
    'common.browse': '浏览',
    'common.unknown_error': '未知错误',
    'common.cancel': '取消',
    'common.save': '保存',
    'common.delete': '删除',

    'nav.explorer': '文件资源管理器',
    'nav.apps': '应用管理',
    'nav.shelf': '暂存架',
    'nav.settings': '设置',

    'sidebar.shelf_summary': '暂存文件统计',
    'sidebar.shelf_summary_detail': '共 {total} 项 / 文件 {files} 项 / {size}',

    'explorer.root': '根目录',
    'explorer.home': '首页',
    'explorer.current_relative': '当前位置',
    'explorer.search': '搜索文件...',
    'explorer.search_nested_hint': '正在当前目录下递归按文件名搜索。',
    'explorer.name': '名称',
    'explorer.size': '大小',
    'explorer.created_at': '创建时间',
    'explorer.updated_at': '更新时间',
    'explorer.items': '项',
    'explorer.selected': '已选',
    'explorer.go_up': '返回上级',
    'explorer.open': '打开',
    'explorer.select_folder': '选择目录',
    'explorer.loading': '正在加载...',
    'explorer.opening': '正在打开...',
    'explorer.input_path': '输入目录路径',
    'explorer.copy_path': '复制路径',
    'explorer.error.load_failed': '加载失败：{message}',
    'explorer.error.open_failed': '打开失败：{message}',
    'explorer.error.system_open_failed': '系统打开失败：{message}',
    'explorer.error.folder_select_failed': '选择目录失败：{message}',
    'explorer.preview.image_runtime': '图片内联预览仅在 Tauri 运行时可用。',
    'explorer.preview.pdf_runtime': 'PDF 内联预览仅在 Tauri 运行时可用。',
    'explorer.preview.doc_runtime': '当前无法在此处内联预览该文件。',
    'explorer.preview.fallback': '请使用“系统打开”。',

    'ctx.open': '打开',
    'ctx.open_with_system': '系统打开',

    'apps.title': '便携应用',
    'apps.joined_at': '加入时间',
    'apps.add': '添加应用',
    'apps.cat.all': '全部应用',
    'apps.install': '安装新应用',
    'apps.drag': '拖放可执行文件或安装包到此处',
    'apps.launch': '启动',
    'apps.waiting': '等待中...',
    'apps.update': '可用更新',
    'apps.updating': '更新中',
    'apps.ready': '就绪',
    'apps.manage_cats': '管理分类',
    'apps.add_cat': '新增分类',
    'apps.configure': '配置',
    'apps.settings': '应用配置',
    'apps.exec_path': '可执行路径',
    'apps.storage_dir': '存储目录',
    'apps.portable_layout_hint': '建议：每个绿色软件在 {root} 下使用独立子目录。',
    'apps.launch_args': '启动参数',
    'apps.save': '保存配置',
    'apps.delete_confirm': '确认卸载 “{name}”？',
    'apps.delete_cat_confirm': '确认删除分类 “{name}”？',
    'apps.error.app_name_required': '应用名称不能为空。',
    'apps.error.load_failed': '加载应用失败：{message}',
    'apps.error.action_failed': '操作失败：{message}',
    'apps.syncing': '正在同步变更...',
    'apps.loading': '正在加载应用...',
    'apps.check_updates': '检查更新',
    'apps.move_up': '上移',
    'apps.move_down': '下移',
    'apps.drag_reorder': '拖动排序',
    'apps.uninstall': '卸载',
    'apps.drag_exec_title': '拖放可执行文件',
    'apps.drag_exec_hint': '支持 .exe、.zip、.paf',
    'apps.form.app_name': '应用名称',
    'apps.form.version': '版本',
    'apps.form.category': '分类',
    'apps.form.app_name_placeholder': '例如：VLC 媒体播放器',
    'apps.form.version_placeholder': 'v1.0.0',
    'apps.form.launch_args_placeholder': '--portable',
    'apps.form.launch_args_example': '示例：--fullscreen --user-data-dir=./data',
    'apps.pick_exec': '选择文件',
    'apps.saving': '保存中...',

    'shelf.title': '暂存架',
    'shelf.subtitle': '支持粘贴文本（Ctrl+V）、拖放文件，或从对话框添加文件。点击可预览，Ctrl+点击文本文件可复制内容。',
    'shelf.copy': '复制全部',
    'shelf.clear': '清空',
    'shelf.drop': '拖放文件',
    'shelf.list_title': '暂存列表',
    'shelf.sort_time': '时间',
    'shelf.sort_type': '类型',
    'shelf.empty': '暂存架为空',
    'shelf.confirm_clear': '确认清空暂存架？',
    'shelf.error.action_failed': '暂存架操作失败：{message}',
    'shelf.loading': '正在加载暂存架...',
    'shelf.syncing': '正在同步暂存架...',
    'shelf.item_note': '文本',
    'shelf.item_file': '文件',
    'shelf.add_files': '添加文件',
    'shelf.copy_success_file': '已将文件复制到剪贴板。',
    'shelf.copy_success_zip': '已将压缩包复制到剪贴板。',
    'shelf.copy_success_zip_saved': '压缩包已保存。',
    'shelf.copy_success_text': '已将文本复制到剪贴板。',
    'shelf.copy_error_empty': '暂存架中没有可复制内容。',
    'shelf.copy_error_mix': '混合类型暂不支持一键复制。',
    'shelf.copy_error_large': '文本超过限制，无法直接复制。',
    'shelf.copy_error_failed': '复制失败：{message}',
    'shelf.add_files_error': '添加文件失败：{message}',
    'shelf.add_files_success': '已添加 {count} 个文件到暂存架。',
    'shelf.preview_error': '预览失败：{message}',
    'shelf.preview_unsupported': '当前项目暂不支持内置预览，请使用系统打开。',

    'settings.title': '设置',
    'settings.desc': '配置根目录及便携环境偏好。',
    'settings.dir_config': '目录配置',
    'settings.appearance': '外观',
    'settings.scaling': '界面缩放',
    'settings.scaling_desc': '调整界面显示大小',
    'settings.theme': '主题模式',
    'settings.theme_desc': '切换浅色或深色主题',
    'settings.lang': '界面语言',
    'settings.lang_desc': '切换界面显示语言',
    'settings.browse': '浏览',
    'settings.file_path': '文件存储目录',
    'settings.app_path': '应用存储目录',
    'settings.shelf_path': '暂存架存储目录',
    'settings.saved': '设置已保存。',
    'settings.saving': '正在保存设置...',
    'settings.loading': '正在加载设置...',
    'settings.error.action_failed': '设置操作失败：{message}',
    'settings.theme.light': '浅色奶油',
    'settings.theme.dark': '深色夜空',
    'settings.save': '保存设置',
    'settings.save_busy': '保存中...',
    'settings.language.en': 'English',
    'settings.language.zh': '中文',

    'theme.switch_to_dark': '切换到深色模式',
    'theme.switch_to_light': '切换到浅色模式',
  },
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);
const LANGUAGE_STORAGE_KEY = 'pm.ui.language';

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    if (typeof window === 'undefined') {
      return 'zh';
    }
    const cached = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return cached === 'en' || cached === 'zh' ? cached : 'zh';
  });

  const setLanguage = useMemo(
    () => (next: Language) => {
      setLanguageState(next);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
      }
    },
    [],
  );

  const t = (key: string, params?: Record<string, string | number>) => {
    let text = translations[language][key] || translations.en[key] || key;
    if (params) {
      Object.entries(params).forEach(([paramKey, value]) => {
        text = text.replace(`{${paramKey}}`, String(value));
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
