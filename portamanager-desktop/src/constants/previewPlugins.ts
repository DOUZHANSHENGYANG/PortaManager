import type { PreviewPluginInstallPayload } from '../services/desktopBridge';

export type PreviewPluginCategory = 'document' | 'media' | 'generic';

export interface PreviewPluginPreset extends PreviewPluginInstallPayload {
  category: PreviewPluginCategory;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
}

export const PREVIEW_PLUGIN_PRESETS: PreviewPluginPreset[] = [
  {
    category: 'document',
    pluginId: 'sumatrapdf',
    downloadUrl: 'https://www.sumatrapdfreader.org/dl/rel/3.5.2/SumatraPDF-3.5.2-64.zip',
    executableRelativePath: 'SumatraPDF.exe',
    archiveType: 'zip',
    titleZh: 'SumatraPDF',
    titleEn: 'SumatraPDF',
    subtitleZh: 'Document preview (PDF / EPUB / MOBI / XPS)',
    subtitleEn: 'Lightweight document preview (PDF / EPUB / MOBI / XPS)',
  },
  {
    category: 'media',
    pluginId: 'mpc-hc',
    downloadUrl: 'https://github.com/clsid2/mpc-hc/releases/download/2.6.1/MPC-HC.2.6.1.x64.zip',
    executableRelativePath: 'mpc-hc64.exe',
    archiveType: 'zip',
    titleZh: 'MPC-HC',
    titleEn: 'MPC-HC',
    subtitleZh: 'Media player for audio/video preview',
    subtitleEn: 'Media player for audio/video preview',
  },
  {
    category: 'generic',
    pluginId: 'notepadpp',
    downloadUrl:
      'https://github.com/notepad-plus-plus/notepad-plus-plus/releases/download/v8.9.1/npp.8.9.1.portable.x64.zip',
    executableRelativePath: 'notepad++.exe',
    archiveType: 'zip',
    titleZh: 'Notepad++ Portable',
    titleEn: 'Notepad++ Portable',
    subtitleZh: 'Fallback text/code viewer',
    subtitleEn: 'Fallback text/code viewer',
  },
];
