import { convertFileSrc, invoke } from '@tauri-apps/api/core';

export async function pickDirectory(initialPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    const fallback = window.prompt('Set path', initialPath ?? '');
    const trimmed = fallback?.trim() ?? '';
    return trimmed.length > 0 ? trimmed : null;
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
    const fallback = window.prompt('Set file path', options?.initialPath ?? '');
    const trimmed = fallback?.trim() ?? '';
    return trimmed ? [trimmed] : [];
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
      await navigator.clipboard.writeText(payload.text);
      return {
        mode: 'text',
        itemCount: 1,
        bytes: payload.text.length,
      };
    }
    return null;
  }

  return invoke<CopyShelfBundleResult>('copy_shelf_bundle', { payload });
}

export async function openPathWithSystem(path: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }

  return invoke<boolean>('open_path_with_system', { path });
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
