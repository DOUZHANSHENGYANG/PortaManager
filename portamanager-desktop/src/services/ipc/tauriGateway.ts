import { invoke } from '@tauri-apps/api/core';
import { FileType, type AppItem, type FileItem, type ShelfItem } from '../../types';
import { createRequest, unwrapData } from './base';
import type {
  AppListFilter,
  AppReorderInput,
  AppUpsertInput,
  ConfigGetInput,
  ConfigSetInput,
  FileDeleteInput,
  FileListFilter,
  FileListResult,
  FilePreviewResult,
  FileTransferInput,
  JsonValue,
  ResponseEnvelope,
  ShelfListFilter,
  ShelfUpsertInput,
  ToolboxGateway,
} from './types';

export function createTauriGateway(): ToolboxGateway {
  const dispatch = async (
    action: string,
    payload: JsonValue = {},
  ): Promise<ResponseEnvelope<JsonValue>> => {
    const request = createRequest(action, payload);
    const response = await invoke<ResponseEnvelope<JsonValue>>('dispatch_envelope', {
      request,
    });
    return response;
  };

  return {
    mode: 'tauri',
    dispatch,
    app: {
      async list(filter: AppListFilter = {}) {
        const response = await dispatch('app.list', filter as unknown as JsonValue);
        const data = unwrapData<{ items: unknown[] }>(response);
        return data.items.map(mapAppItem);
      },
      async upsert(input: AppUpsertInput) {
        const response = await dispatch('app.upsert', input as unknown as JsonValue);
        const data = unwrapData<{ item: unknown }>(response);
        return mapAppItem(data.item);
      },
      async delete(id: string) {
        const response = await dispatch('app.delete', { id });
        const data = unwrapData<{ deleted: boolean }>(response);
        return data.deleted;
      },
      async reorder(input: AppReorderInput) {
        const response = await dispatch('app.reorder', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count?: number; updatedCount?: number }>(response);
        return asNumber(data.updated_count ?? data.updatedCount, 0);
      },
    },
    shelf: {
      async list(filter: ShelfListFilter = {}) {
        const response = await dispatch('shelf.list', {
          sortBy: filter.sortBy,
        });
        const data = unwrapData<{ items: unknown[] }>(response);
        return data.items.map(mapShelfItem);
      },
      async upsert(input: ShelfUpsertInput) {
        const response = await dispatch('shelf.upsert', input as unknown as JsonValue);
        const data = unwrapData<{ item: unknown }>(response);
        return mapShelfItem(data.item);
      },
      async delete(id: string) {
        const response = await dispatch('shelf.delete', { id });
        const data = unwrapData<{ deleted: boolean }>(response);
        return data.deleted;
      },
      async clear() {
        const response = await dispatch('shelf.clear', {});
        const data = unwrapData<{ deleted: number }>(response);
        return data.deleted;
      },
      async stats() {
        const response = await dispatch('shelf.stats', {});
        const data = unwrapData<{
          total_items?: number;
          totalItems?: number;
          file_items?: number;
          fileItems?: number;
          total_file_bytes?: number;
          totalFileBytes?: number;
        }>(response);
        return {
          totalItems: asNumber(data.total_items ?? data.totalItems, 0),
          fileItems: asNumber(data.file_items ?? data.fileItems, 0),
          totalFileBytes: asNumber(data.total_file_bytes ?? data.totalFileBytes, 0),
        };
      },
    },
    file: {
      async list(filter: FileListFilter = {}) {
        const response = await dispatch('file.list', filter as unknown as JsonValue);
        const data = unwrapData<{
          root_path?: string;
          rootPath?: string;
          current_path?: string;
          currentPath?: string;
          items: unknown[];
        }>(response);
        const rootPath = asString(data.root_path ?? data.rootPath, filter.path ?? '');
        const currentPath = asString(data.current_path ?? data.currentPath, rootPath);

        return {
          rootPath,
          currentPath,
          items: data.items.map(mapFileItem),
        } satisfies FileListResult;
      },
      async preview(path: string, maxBytes = 200_000) {
        const response = await dispatch('file.preview', {
          path,
          maxBytes,
        });
        const data = unwrapData<Record<string, unknown>>(response);
        return mapFilePreview(data);
      },
      async reorder(input) {
        const response = await dispatch('file.reorder', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count?: number; updatedCount?: number }>(response);
        return asNumber(data.updated_count ?? data.updatedCount, 0);
      },
      async transfer(input: FileTransferInput) {
        const response = await dispatch('file.transfer', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count?: number; updatedCount?: number }>(response);
        return asNumber(data.updated_count ?? data.updatedCount, 0);
      },
      async delete(input: FileDeleteInput) {
        const response = await dispatch('file.delete', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count?: number; updatedCount?: number }>(response);
        return asNumber(data.updated_count ?? data.updatedCount, 0);
      },
    },
    config: {
      async get(input: ConfigGetInput = {}) {
        const response = await dispatch('config.get', input as unknown as JsonValue);
        const data = unwrapData<{ items: Record<string, string> }>(response);
        return data.items;
      },
      async set(input: ConfigSetInput) {
        const response = await dispatch('config.set', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count: number }>(response);
        return data.updated_count;
      },
    },
  };
}

function mapAppItem(raw: unknown): AppItem {
  const row = (raw ?? {}) as Record<string, unknown>;
  const status = normalizeStatus(row.status);

  return {
    id: asString(row.id, `app_${Date.now()}`),
    name: asString(row.name, 'Unnamed App'),
    version: asString(row.version, 'v0.0.0'),
    category: asString(row.category, 'Utilities'),
    status,
    joinedAt: asOptionalString(row.created_at ?? row.createdAt),
    sortOrder: asOptionalNumber(row.sort_order ?? row.sortOrder),
    progress: asOptionalNumber(row.progress),
    icon: asString(row.icon, 'widgets'),
    iconColor: asString(row.icon_color ?? row.iconColor, 'bg-pastel-blue'),
    execPath: asOptionalString(row.exec_path ?? row.execPath),
    launchArgs: asOptionalString(row.launch_args ?? row.launchArgs),
    description: asOptionalString(row.description),
  };
}

function mapShelfItem(raw: unknown): ShelfItem {
  const row = (raw ?? {}) as Record<string, unknown>;

  return {
    id: asString(row.id, `shelf_${Date.now()}`),
    type: normalizeShelfType(row.type),
    title: asString(row.title, 'Untitled'),
    content: asString(row.content, ''),
    timestamp: asNumber(row.timestamp, Date.now()),
    rotation: asNumber(row.rotation, 0),
    color: asString(row.color, 'white'),
    bytes: asOptionalNumber(row.bytes),
  };
}

function mapFileItem(raw: unknown): FileItem {
  const row = (raw ?? {}) as Record<string, unknown>;

  return {
    id: asString(row.id, `file_${Date.now()}`),
    name: asString(row.name, 'Unnamed'),
    type: normalizeFileType(row.type),
    size: asOptionalString(row.size),
    dateCreated: asOptionalString(row.date_created ?? row.dateCreated),
    dateModified: asString(row.date_modified ?? row.dateModified, '-'),
    itemCount: asOptionalNumber(row.item_count ?? row.itemCount),
    relativePath: asOptionalString(row.relative_path ?? row.relativePath),
  };
}

function mapFilePreview(raw: Record<string, unknown>): FilePreviewResult {
  const kind = normalizePreviewKind(raw.kind);
  return {
    kind,
    path: asString(raw.path, ''),
    text: asOptionalString(raw.text),
    mime: asOptionalString(raw.mime),
    truncated: typeof raw.truncated === 'boolean' ? raw.truncated : undefined,
    reason: asOptionalString(raw.reason),
  };
}

function normalizeStatus(raw: unknown): AppItem['status'] {
  const value = asString(raw, 'Ready');
  if (value === 'Update Available') return 'Update Available';
  if (value === 'Updating') return 'Updating';
  return 'Ready';
}

function normalizeShelfType(raw: unknown): ShelfItem['type'] {
  const value = asString(raw, 'note');
  if (value === 'image') return 'image';
  if (value === 'file') return 'file';
  return 'note';
}

function normalizeFileType(raw: unknown): FileType {
  const value = asString(raw, FileType.Text);
  if (value === FileType.Folder) return FileType.Folder;
  if (value === FileType.Image) return FileType.Image;
  if (value === FileType.Archive) return FileType.Archive;
  if (value === FileType.Pdf) return FileType.Pdf;
  return FileType.Text;
}

function normalizePreviewKind(raw: unknown): FilePreviewResult['kind'] {
  const value = asString(raw, 'unsupported');
  if (value === 'text' || value === 'image' || value === 'pdf') {
    return value;
  }
  return 'unsupported';
}

function asString(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && raw.length > 0 ? raw : fallback;
}

function asOptionalString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

function asOptionalNumber(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

function asNumber(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}
