import { MOCK_APPS, MOCK_FILES } from '../../constants';
import type { AppItem, FileItem, ShelfItem } from '../../types';
import { createRequest, errorResponse, okResponse, unwrapData } from './base';
import type {
  AppListFilter,
  AppUpsertInput,
  ConfigGetInput,
  ConfigSetInput,
  FileListFilter,
  JsonValue,
  RequestEnvelope,
  ResponseEnvelope,
  ShelfListFilter,
  ShelfUpsertInput,
  ToolboxGateway,
} from './types';

const defaultShelfItems = (): ShelfItem[] => [
  {
    id: 's1',
    type: 'file',
    content: 'Guide.pdf',
    title: 'User Guide',
    timestamp: Date.now() - 10_000_000,
    rotation: -3,
    color: 'rose',
  },
  {
    id: 's2',
    type: 'image',
    content: 'https://picsum.photos/200/200',
    title: 'Summer Memory',
    timestamp: Date.now() - 5_000_000,
    rotation: 4,
    color: 'white',
  },
  {
    id: 's3',
    type: 'note',
    content: 'Remember to backup the database before migration.',
    title: 'To-Do Note',
    timestamp: Date.now() - 200_000,
    rotation: 2,
    color: 'yellow',
  },
];

const defaultConfig = (): Record<string, string> => ({
  AUTH_MODE: 'OFF',
  DATA_MODE: 'mock',
  UI_LANGUAGE: 'zh',
  UI_THEME: 'light',
  UI_SCALE: '100',
  PATH_FILES_ROOT: 'D:/PortableData/Files',
  PATH_APPS_ROOT: 'D:/PortableData/Apps',
  PATH_SHELF_ROOT: 'D:/PortableData/Shelf',
});

interface MockState {
  apps: AppItem[];
  files: FileItem[];
  shelf: ShelfItem[];
  config: Record<string, string>;
}

const cloneApps = (): AppItem[] => MOCK_APPS.map((item) => ({ ...item }));
const cloneFiles = (): FileItem[] => MOCK_FILES.map((item) => ({ ...item }));

function createInitialState(): MockState {
  return {
    apps: cloneApps(),
    files: cloneFiles(),
    shelf: defaultShelfItems(),
    config: defaultConfig(),
  };
}

export function createMockGateway(): ToolboxGateway {
  const state = createInitialState();

  const dispatch = async (
    action: string,
    payload: JsonValue = {},
  ): Promise<ResponseEnvelope<JsonValue>> => {
    const request = createRequest(action, payload);

    switch (action) {
      case 'app.list':
        return handleAppList(request, state, payload as Partial<AppListFilter>);
      case 'app.upsert':
        return handleAppUpsert(request, state, payload as AppUpsertInput);
      case 'app.delete':
        return handleAppDelete(request, state, payload as { id?: string });
      case 'shelf.list':
        return handleShelfList(request, state, payload as ShelfListFilter);
      case 'shelf.upsert':
        return handleShelfUpsert(request, state, payload as ShelfUpsertInput);
      case 'shelf.delete':
        return handleShelfDelete(request, state, payload as { id?: string });
      case 'shelf.clear':
        return okResponse(request, { deleted: clearShelf(state) });
      case 'file.list':
        return handleFileList(request, state, payload as FileListFilter);
      case 'config.get':
        return handleConfigGet(request, state, payload as ConfigGetInput);
      case 'config.set':
        return handleConfigSet(request, state, payload as ConfigSetInput);
      default:
        return errorResponse(
          request,
          'PM-CORE-002',
          `unsupported action: ${action}`,
          false,
          { action },
        );
    }
  };

  return {
    mode: 'mock',
    dispatch,
    app: {
      async list(filter = {}) {
        const response = await dispatch('app.list', filter as unknown as JsonValue);
        const data = unwrapData<{ items: AppItem[] }>(response);
        return data.items;
      },
      async upsert(input) {
        const response = await dispatch('app.upsert', input as unknown as JsonValue);
        const data = unwrapData<{ item: AppItem }>(response);
        return data.item;
      },
      async delete(id) {
        const response = await dispatch('app.delete', { id });
        const data = unwrapData<{ deleted: boolean }>(response);
        return data.deleted;
      },
    },
    shelf: {
      async list(filter = {}) {
        const response = await dispatch('shelf.list', filter as unknown as JsonValue);
        const data = unwrapData<{ items: ShelfItem[] }>(response);
        return data.items;
      },
      async upsert(input) {
        const response = await dispatch('shelf.upsert', input as unknown as JsonValue);
        const data = unwrapData<{ item: ShelfItem }>(response);
        return data.item;
      },
      async delete(id) {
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
      async list(filter = {}) {
        const response = await dispatch('file.list', filter as unknown as JsonValue);
        const data = unwrapData<{ items: FileItem[] }>(response);
        return data.items;
      },
    },
    config: {
      async get(input = {}) {
        const response = await dispatch('config.get', input as unknown as JsonValue);
        const data = unwrapData<{ items: Record<string, string> }>(response);
        return data.items;
      },
      async set(input) {
        const response = await dispatch('config.set', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count: number }>(response);
        return data.updated_count;
      },
    },
  };
}

function handleAppList(
  request: RequestEnvelope,
  state: MockState,
  filter: Partial<AppListFilter>,
): ResponseEnvelope<JsonValue> {
  const items = state.apps.filter((item) => {
    const categoryMatched = !filter.category || item.category === filter.category;
    const statusMatched = !filter.status || item.status === filter.status;
    return categoryMatched && statusMatched;
  });

  return okResponse(request, { items });
}

function handleAppUpsert(
  request: RequestEnvelope,
  state: MockState,
  input: AppUpsertInput,
): ResponseEnvelope<JsonValue> {
  if (!input.name || !input.icon) {
    return errorResponse(
      request,
      'PM-VALIDATION-001',
      'payload.name and payload.icon are required',
      false,
    );
  }

  const id = input.id ?? `app_${Date.now()}`;
  const nextItem: AppItem = {
    id,
    name: input.name,
    version: input.version ?? 'v0.0.0',
    category: input.category ?? 'Utilities',
    status: input.status ?? 'Ready',
    progress: input.progress,
    icon: input.icon,
    iconColor: input.iconColor ?? 'bg-pastel-blue',
    execPath: input.execPath,
    launchArgs: input.launchArgs,
    description: input.description,
  };

  const idx = state.apps.findIndex((item) => item.id === id);
  if (idx >= 0) {
    state.apps[idx] = nextItem;
  } else {
    state.apps.push(nextItem);
  }

  return okResponse(request, { item: nextItem });
}

function handleAppDelete(
  request: RequestEnvelope,
  state: MockState,
  payload: { id?: string },
): ResponseEnvelope<JsonValue> {
  if (!payload.id) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.id is required', false);
  }

  const before = state.apps.length;
  state.apps = state.apps.filter((item) => item.id !== payload.id);
  return okResponse(request, { id: payload.id, deleted: state.apps.length < before });
}

function handleShelfList(
  request: RequestEnvelope,
  state: MockState,
  payload: ShelfListFilter,
): ResponseEnvelope<JsonValue> {
  const items = [...state.shelf];
  if (payload.sortBy === 'type') {
    items.sort((a, b) => a.type.localeCompare(b.type) || b.timestamp - a.timestamp);
  } else {
    items.sort((a, b) => b.timestamp - a.timestamp);
  }
  return okResponse(request, { items });
}

function handleShelfUpsert(
  request: RequestEnvelope,
  state: MockState,
  input: ShelfUpsertInput,
): ResponseEnvelope<JsonValue> {
  if (!input.title || !input.content) {
    return errorResponse(
      request,
      'PM-VALIDATION-001',
      'payload.title and payload.content are required',
      false,
    );
  }

  const id = input.id ?? `shelf_${Date.now()}`;
  const item: ShelfItem = {
    id,
    type: input.type,
    title: input.title,
    content: input.content,
    timestamp: input.timestamp ?? Date.now(),
    rotation: input.rotation ?? 0,
    color: input.color ?? 'white',
  };

  const idx = state.shelf.findIndex((row) => row.id === id);
  if (idx >= 0) {
    state.shelf[idx] = item;
  } else {
    state.shelf.unshift(item);
  }

  return okResponse(request, { item });
}

function handleShelfDelete(
  request: RequestEnvelope,
  state: MockState,
  payload: { id?: string },
): ResponseEnvelope<JsonValue> {
  if (!payload.id) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.id is required', false);
  }

  const before = state.shelf.length;
  state.shelf = state.shelf.filter((row) => row.id !== payload.id);
  return okResponse(request, { id: payload.id, deleted: state.shelf.length < before });
}

function clearShelf(state: MockState): number {
  const deleted = state.shelf.length;
  state.shelf = [];
  return deleted;
}

function handleFileList(
  request: RequestEnvelope,
  state: MockState,
  payload: FileListFilter,
): ResponseEnvelope<JsonValue> {
  const query = (payload.query ?? '').trim().toLowerCase();
  const includeHidden = payload.includeHidden ?? false;
  const limit =
    typeof payload.limit === 'number' && Number.isFinite(payload.limit) && payload.limit > 0
      ? Math.floor(payload.limit)
      : Number.POSITIVE_INFINITY;

  const items = state.files
    .filter((item) => includeHidden || !item.name.startsWith('.'))
    .filter((item) => (query ? item.name.toLowerCase().includes(query) : true))
    .slice(0, limit);

  return okResponse(request, {
    root_path: payload.path ?? state.config.PATH_FILES_ROOT,
    items,
  });
}

function handleConfigGet(
  request: RequestEnvelope,
  state: MockState,
  payload: ConfigGetInput,
): ResponseEnvelope<JsonValue> {
  const keys = payload.keys;

  if (!keys || keys.length === 0) {
    return okResponse(request, { items: state.config });
  }

  const items = keys.reduce<Record<string, string>>((acc, key) => {
    if (key in state.config) {
      acc[key] = state.config[key];
    }
    return acc;
  }, {});

  return okResponse(request, { items });
}

function handleConfigSet(
  request: RequestEnvelope,
  state: MockState,
  payload: ConfigSetInput,
): ResponseEnvelope<JsonValue> {
  if (!payload.items || Object.keys(payload.items).length === 0) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.items cannot be empty', false);
  }

  Object.entries(payload.items).forEach(([key, value]) => {
    state.config[key] = value;
  });

  return okResponse(request, { updated_count: Object.keys(payload.items).length });
}
