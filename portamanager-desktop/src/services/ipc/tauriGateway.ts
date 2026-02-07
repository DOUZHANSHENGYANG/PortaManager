import { invoke } from '@tauri-apps/api/core';
import { FileType, type AppItem, type FileItem, type ShelfItem } from '../../types';
import { createRequest, unwrapData } from './base';
import type {
  AppListFilter,
  AppUpsertInput,
  ConfigGetInput,
  ConfigSetInput,
  FileListFilter,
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
    },
    file: {
      async list(filter: FileListFilter = {}) {
        const response = await dispatch('file.list', filter as unknown as JsonValue);
        const data = unwrapData<{ items: unknown[] }>(response);
        return data.items.map(mapFileItem);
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
  };
}

function mapFileItem(raw: unknown): FileItem {
  const row = (raw ?? {}) as Record<string, unknown>;

  return {
    id: asString(row.id, `file_${Date.now()}`),
    name: asString(row.name, 'Unnamed'),
    type: normalizeFileType(row.type),
    size: asOptionalString(row.size),
    dateModified: asString(row.date_modified ?? row.dateModified, '-'),
    itemCount: asOptionalNumber(row.item_count ?? row.itemCount),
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
