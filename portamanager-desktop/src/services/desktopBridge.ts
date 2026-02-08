import { convertFileSrc, invoke } from '@tauri-apps/api/core';

export async function pickDirectory(initialPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return pickDirectoryInBrowser(initialPath);
  }

  const selected = await invoke<string | null>('pick_directory', {
    initialPath: initialPath && initialPath.trim().length > 0 ? initialPath : null,
  });
  return selected;
}

export async function pickFiles(options?: {
  initialPath?: string;
  extensions?: string[];
  multiple?: boolean;
}): Promise<string[]> {
  if (!isTauriRuntime()) {
    return pickFilesInBrowser(options);
  }

  return invoke<string[]>('pick_files', {
    initialPath: options?.initialPath?.trim() || null,
    extensions: options?.extensions && options.extensions.length > 0 ? options.extensions : null,
    multiple: options?.multiple ?? true,
  });
}

export async function pickFile(options?: {
  initialPath?: string;
  extensions?: string[];
}): Promise<string | null> {
  const files = await pickFiles({
    initialPath: options?.initialPath,
    extensions: options?.extensions,
    multiple: false,
  });
  return files[0] ?? null;
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // fallback to legacy command
    }
  }

  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    try {
      const copied = document.execCommand('copy');
      if (copied) {
        return;
      }
    } finally {
      document.body.removeChild(textarea);
    }
  }

  throw new Error('Failed to copy text to clipboard.');
}

export interface CopyShelfBundlePayload {
  filePaths: string[];
  text?: string;
  textEntries?: Array<{
    name: string;
    content: string;
  }>;
  maxTextBytes?: number;
  saveAsZip?: boolean;
}

export interface CopyShelfBundleResult {
  mode: 'file' | 'zip' | 'text' | 'cancelled';
  copiedPath?: string;
  itemCount: number;
  bytes: number;
}

export async function copyShelfBundle(
  payload: CopyShelfBundlePayload,
): Promise<CopyShelfBundleResult | null> {
  if (!isTauriRuntime()) {
    if (payload.filePaths.length > 0) {
      throw new Error('File copy requires Tauri runtime.');
    }
    if (payload.text && payload.text.trim()) {
      await copyTextToClipboard(payload.text);
      return {
        mode: 'text',
        itemCount: 1,
        bytes: payload.text.length,
      };
    }
    return null;
  }

  try {
    return await invoke<CopyShelfBundleResult>('copy_shelf_bundle', { payload });
  } catch (error) {
    const isTextOnly =
      payload.filePaths.length === 0 &&
      (!payload.textEntries || payload.textEntries.length === 0) &&
      Boolean(payload.text?.trim());

    if (isTextOnly && payload.text) {
      await copyTextToClipboard(payload.text);
      return {
        mode: 'text',
        itemCount: 1,
        bytes: new TextEncoder().encode(payload.text).length,
      };
    }

    throw error;
  }
}

export async function openPathWithSystem(path: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }

  return invoke<boolean>('open_path_with_system', { path });
}

export async function launchExternalTool(executablePath: string, args: string[] = []): Promise<boolean> {
  const trimmed = executablePath.trim();
  if (!trimmed) {
    throw new Error('Executable path cannot be empty.');
  }

  if (!isTauriRuntime()) {
    return false;
  }

  return invoke<boolean>('launch_external_process', {
    executablePath: trimmed,
    args,
  });
}

export interface PreviewPluginInstallPayload {
  pluginId: string;
  downloadUrl: string;
  executableRelativePath: string;
  archiveType?: 'zip' | 'exe';
}

export interface PreviewPluginInstallResult {
  pluginId: string;
  installDir: string;
  executablePath: string;
  installed: boolean;
}

export interface PreviewPluginStatusResult {
  pluginId: string;
  installDir: string;
  executablePath: string;
  installed: boolean;
}

export async function installPreviewPlugin(
  payload: PreviewPluginInstallPayload,
): Promise<PreviewPluginInstallResult> {
  if (!isTauriRuntime()) {
    throw new Error('Preview plugin installation requires Tauri runtime.');
  }

  return invoke<PreviewPluginInstallResult>('install_preview_plugin', { payload });
}

export async function uninstallPreviewPlugin(pluginId: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    throw new Error('Preview plugin uninstallation requires Tauri runtime.');
  }

  return invoke<boolean>('uninstall_preview_plugin', { pluginId });
}

export async function getPreviewPluginStatus(input: {
  pluginId: string;
  executableRelativePath: string;
}): Promise<PreviewPluginStatusResult> {
  if (!isTauriRuntime()) {
    return {
      pluginId: input.pluginId,
      installDir: '',
      executablePath: '',
      installed: false,
    };
  }

  return invoke<PreviewPluginStatusResult>('get_preview_plugin_status', { input });
}

export function toPreviewSrc(path: string): string {
  if (!path) {
    return '';
  }

  if (isTauriRuntime()) {
    return convertFileSrc(path);
  }

  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }

  return '';
}

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const runtimeWindow = window as Window & {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };

  return Boolean(runtimeWindow.__TAURI_INTERNALS__ ?? runtimeWindow.__TAURI__);
}

async function pickDirectoryInBrowser(initialPath?: string): Promise<string | null> {
  if (!isDomAvailable()) {
    return initialPath?.trim() || null;
  }

  const files = await openFileDialogInBrowser({ directory: true, multiple: true });
  if (files.length === 0) {
    return null;
  }

  for (const file of files) {
    const withPath = file as File & { path?: string; webkitRelativePath?: string };
    const fullPath = withPath.path?.trim();
    if (fullPath) {
      const parent = getParentDirectory(fullPath);
      if (parent) {
        return parent;
      }
    }
    const relative = withPath.webkitRelativePath?.trim() ?? '';
    if (relative) {
      const folderName = relative.split('/').filter(Boolean)[0];
      if (folderName) {
        return folderName;
      }
    }
  }

  return initialPath?.trim() || null;
}

async function pickFilesInBrowser(options?: {
  initialPath?: string;
  extensions?: string[];
  multiple?: boolean;
}): Promise<string[]> {
  if (!isDomAvailable()) {
    return [];
  }

  const files = await openFileDialogInBrowser({
    multiple: options?.multiple ?? true,
    accept: options?.extensions,
  });

  return files
    .map((file) => {
      const withPath = file as File & { path?: string; webkitRelativePath?: string };
      return withPath.path?.trim() || withPath.webkitRelativePath?.trim() || file.name;
    })
    .filter((value) => value.length > 0);
}

function openFileDialogInBrowser(options: {
  multiple?: boolean;
  directory?: boolean;
  accept?: string[];
}): Promise<File[]> {
  return new Promise<File[]>((resolve) => {
    if (!isDomAvailable()) {
      resolve([]);
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = options.multiple ?? false;

    if (options.directory) {
      input.setAttribute('webkitdirectory', 'true');
      input.multiple = true;
    }

    const accept = (options.accept ?? [])
      .map((ext) => ext.trim().replace(/^\./, ''))
      .filter((ext) => ext.length > 0)
      .map((ext) => `.${ext}`)
      .join(',');
    if (accept) {
      input.accept = accept;
    }

    const cleanup = () => {
      input.remove();
      window.removeEventListener('focus', onWindowFocus, true);
    };

    let settled = false;
    const finish = (files: File[]) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(files);
    };

    const onWindowFocus = () => {
      window.setTimeout(() => {
        const list = Array.from(input.files ?? []);
        if (list.length === 0) {
          finish([]);
        }
      }, 350);
    };

    input.addEventListener(
      'change',
      () => {
        const list = Array.from(input.files ?? []);
        finish(list);
      },
      { once: true },
    );

    window.addEventListener('focus', onWindowFocus, true);
    document.body.appendChild(input);
    input.click();
  });
}

function isDomAvailable(): boolean {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

function getParentDirectory(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const index = normalized.lastIndexOf('/');
  if (index <= 0) {
    return '';
  }
  return normalized.slice(0, index);
}
