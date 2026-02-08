import { FileType, type AppItem, type FileItem, type ShelfItem } from '../../types';
import { MOCK_APPS, MOCK_FILES } from '../../constants';
import { createRequest, errorResponse, okResponse, unwrapData } from './base';
import type {
  AppListFilter,
  AppReorderInput,
  AppUpsertInput,
  ConfigGetInput,
  ConfigSetInput,
  FileDeleteInput,
  FileListFilter,
  FileListResult,
  FileReorderInput,
  FileTransferInput,
  FilePreviewResult,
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
    bytes: 1_257_000,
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

const FILE_ORDER_CONFIG_KEY = 'FILE_ORDER_MAP_JSON';

interface MockFileNode {
  path: string;
  parentPath: string;
  name: string;
  type: FileType;
  size?: string;
  dateCreated: string;
  dateModified: string;
  textPreview?: string;
}

interface MockState {
  apps: AppItem[];
  files: MockFileNode[];
  shelf: ShelfItem[];
  config: Record<string, string>;
}

const cloneApps = (): AppItem[] =>
  MOCK_APPS.map((item, index) => ({
    ...item,
    joinedAt: item.joinedAt ?? buildMockDateString(Date.now() - (index + 1) * 86_400_000),
    sortOrder: item.sortOrder ?? index + 1,
  }));

function createInitialState(): MockState {
  const config = defaultConfig();

  return {
    apps: cloneApps(),
    files: buildMockFileTree(config.PATH_FILES_ROOT),
    shelf: defaultShelfItems(),
    config,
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
      case 'app.reorder':
        return handleAppReorder(request, state, payload as AppReorderInput);
      case 'shelf.list':
        return handleShelfList(request, state, payload as ShelfListFilter);
      case 'shelf.upsert':
        return handleShelfUpsert(request, state, payload as ShelfUpsertInput);
      case 'shelf.delete':
        return handleShelfDelete(request, state, payload as { id?: string });
      case 'shelf.clear':
        return okResponse(request, { deleted: clearShelf(state) });
      case 'shelf.stats':
        return okResponse(request, buildShelfStats(state));
      case 'file.list':
        return handleFileList(request, state, payload as FileListFilter);
      case 'file.preview':
        return handleFilePreview(request, state, payload as { path?: string; maxBytes?: number });
      case 'file.reorder':
        return handleFileReorder(request, state, payload as FileReorderInput);
      case 'file.transfer':
        return handleFileTransfer(request, state, payload as FileTransferInput);
      case 'file.delete':
        return handleFileDelete(request, state, payload as FileDeleteInput);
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
      async reorder(input) {
        const response = await dispatch('app.reorder', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count: number }>(response);
        return data.updated_count;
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
      async stats() {
        const response = await dispatch('shelf.stats', {});
        const data = unwrapData<{
          total_items: number;
          file_items: number;
          total_file_bytes: number;
        }>(response);

        return {
          totalItems: data.total_items,
          fileItems: data.file_items,
          totalFileBytes: data.total_file_bytes,
        };
      },
    },
    file: {
      async list(filter = {}) {
        const response = await dispatch('file.list', filter as unknown as JsonValue);
        const data = unwrapData<{ root_path: string; current_path: string; items: FileItem[] }>(
          response,
        );
        return {
          rootPath: data.root_path,
          currentPath: data.current_path,
          items: data.items,
        } satisfies FileListResult;
      },
      async preview(path, maxBytes = 200_000) {
        const response = await dispatch('file.preview', { path, maxBytes });
        const data = unwrapData<FilePreviewResult>(response);
        return data;
      },
      async reorder(input) {
        const response = await dispatch('file.reorder', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count: number }>(response);
        return data.updated_count;
      },
      async transfer(input) {
        const response = await dispatch('file.transfer', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count: number }>(response);
        return data.updated_count;
      },
      async delete(input) {
        const response = await dispatch('file.delete', input as unknown as JsonValue);
        const data = unwrapData<{ updated_count: number }>(response);
        return data.updated_count;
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

        if (input.items.PATH_FILES_ROOT) {
          state.files = buildMockFileTree(input.items.PATH_FILES_ROOT);
        }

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
  const items = [...state.apps]
    .sort((left, right) => {
      const leftOrder = typeof left.sortOrder === 'number' ? left.sortOrder : Number.MAX_SAFE_INTEGER;
      const rightOrder =
        typeof right.sortOrder === 'number' ? right.sortOrder : Number.MAX_SAFE_INTEGER;
      return leftOrder - rightOrder || left.name.localeCompare(right.name);
    })
    .filter((item) => {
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
  const existing = state.apps.find((item) => item.id === id);
  const nextItem: AppItem = {
    id,
    name: input.name,
    version: input.version ?? 'v0.0.0',
    category: input.category ?? 'Utilities',
    status: input.status ?? 'Ready',
    joinedAt: existing?.joinedAt ?? buildMockDateString(Date.now()),
    sortOrder:
      typeof existing?.sortOrder === 'number'
        ? existing.sortOrder
        : state.apps.length + 1,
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

  state.apps = normalizeMockAppOrder(state.apps);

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
  state.apps = normalizeMockAppOrder(state.apps);
  return okResponse(request, { id: payload.id, deleted: state.apps.length < before });
}

function handleAppReorder(
  request: RequestEnvelope,
  state: MockState,
  payload: AppReorderInput,
): ResponseEnvelope<JsonValue> {
  const ids = Array.isArray(payload.ids)
    ? payload.ids.map((value) => value.trim()).filter((value) => value.length > 0)
    : [];
  if (ids.length === 0) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.ids cannot be empty', false);
  }

  const rank = new Map<string, number>();
  ids.forEach((id, index) => {
    if (!rank.has(id)) {
      rank.set(id, index + 1);
    }
  });

  state.apps = normalizeMockAppOrder(
    state.apps
      .map((item) => ({
        ...item,
        sortOrder: rank.get(item.id) ?? Number.MAX_SAFE_INTEGER,
      }))
      .sort((left, right) => {
        const leftOrder = left.sortOrder ?? Number.MAX_SAFE_INTEGER;
        const rightOrder = right.sortOrder ?? Number.MAX_SAFE_INTEGER;
        return leftOrder - rightOrder || left.name.localeCompare(right.name);
      }),
  );

  return okResponse(request, { updated_count: state.apps.length });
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
    bytes:
      typeof input.bytes === 'number' && Number.isFinite(input.bytes)
        ? Math.max(0, Math.floor(input.bytes))
        : undefined,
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

function buildShelfStats(state: MockState): {
  total_items: number;
  file_items: number;
  total_file_bytes: number;
} {
  const fileItems = state.shelf.filter((item) => item.type === 'file');
  const totalFileBytes = fileItems.reduce((sum, item) => {
    if (typeof item.bytes === 'number' && Number.isFinite(item.bytes)) {
      return sum + Math.max(0, item.bytes);
    }
    return sum;
  }, 0);

  return {
    total_items: state.shelf.length,
    file_items: fileItems.length,
    total_file_bytes: totalFileBytes,
  };
}

function handleFileList(
  request: RequestEnvelope,
  state: MockState,
  payload: FileListFilter,
): ResponseEnvelope<JsonValue> {
  const rootPath = normalizePath(state.config.PATH_FILES_ROOT);
  const requestedPath = normalizePath(payload.path ?? rootPath);

  if (!isPathWithinRoot(requestedPath, rootPath)) {
    return errorResponse(
      request,
      'PM-VALIDATION-001',
      'payload.path must stay within PATH_FILES_ROOT',
      false,
      { path: payload.path, rootPath },
    );
  }

  const query = (payload.query ?? '').trim().toLowerCase();
  const recursiveSearch = Boolean(payload.recursive && query.length > 0);
  const includeHidden = payload.includeHidden ?? false;
  const limit =
    typeof payload.limit === 'number' && Number.isFinite(payload.limit) && payload.limit > 0
      ? Math.floor(payload.limit)
      : Number.POSITIVE_INFINITY;

  const items = state.files
    .filter((item) => {
      if (recursiveSearch) {
        const normalizedPath = normalizePath(item.path);
        return normalizedPath !== requestedPath && isPathWithinRoot(normalizedPath, requestedPath);
      }
      return item.parentPath === requestedPath;
    })
    .filter((item) => includeHidden || !item.name.startsWith('.'))
    .filter((item) => (query ? item.name.toLowerCase().includes(query) : true))
    .map<FileItem>((item) => ({
      id: item.path,
      name: item.name,
      type: item.type,
      size: item.size,
      dateCreated: item.dateCreated,
      dateModified: item.dateModified,
      itemCount: item.type === FileType.Folder ? countChildren(state.files, item.path) : undefined,
      relativePath: recursiveSearch ? toRelativePath(item.path, requestedPath) : undefined,
    }));

  if (recursiveSearch) {
    items.sort(
      (left, right) =>
        left.name.localeCompare(right.name) ||
        (left.relativePath ?? left.id).localeCompare(right.relativePath ?? right.id),
    );
  } else if (!query) {
    const orderMap = readFileOrderMap(state.config[FILE_ORDER_CONFIG_KEY]);
    const customOrder = orderMap[requestedPath];
    if (Array.isArray(customOrder) && customOrder.length > 0) {
      applyFileOrder(items, customOrder);
    }
  } else {
    items.sort((left, right) => {
      if (left.type === FileType.Folder && right.type !== FileType.Folder) return -1;
      if (left.type !== FileType.Folder && right.type === FileType.Folder) return 1;
      return left.name.localeCompare(right.name);
    });
  }

  if (Number.isFinite(limit) && items.length > limit) {
    items.length = limit;
  }

  return okResponse(request, {
    root_path: rootPath,
    current_path: requestedPath,
    items,
  });
}

function handleFileReorder(
  request: RequestEnvelope,
  state: MockState,
  payload: FileReorderInput,
): ResponseEnvelope<JsonValue> {
  const rootPath = normalizePath(state.config.PATH_FILES_ROOT);
  const currentPath = normalizePath(payload.path ?? rootPath);
  if (!isPathWithinRoot(currentPath, rootPath)) {
    return errorResponse(
      request,
      'PM-VALIDATION-001',
      'payload.path must stay within PATH_FILES_ROOT',
      false,
      { path: payload.path, rootPath },
    );
  }

  const ids = Array.isArray(payload.ids)
    ? payload.ids.map((value) => normalizePath(value)).filter((value) => value.length > 0)
    : [];
  if (ids.length === 0) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.ids cannot be empty', false);
  }

  const existingItems = state.files
    .filter((item) => item.parentPath === currentPath)
    .map((item) => normalizePath(item.path));
  if (existingItems.length === 0) {
    return okResponse(request, { updated_count: 0 });
  }

  const existingSet = new Set(existingItems);
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (existingSet.has(id) && !seen.has(id)) {
      ordered.push(id);
      seen.add(id);
    }
  }
  for (const id of existingItems) {
    if (!seen.has(id)) {
      ordered.push(id);
    }
  }

  const nextMap = readFileOrderMap(state.config[FILE_ORDER_CONFIG_KEY]);
  nextMap[currentPath] = ordered;
  state.config[FILE_ORDER_CONFIG_KEY] = JSON.stringify(nextMap);
  return okResponse(request, { updated_count: ordered.length });
}

function handleFileTransfer(
  request: RequestEnvelope,
  state: MockState,
  payload: FileTransferInput,
): ResponseEnvelope<JsonValue> {
  const rootPath = normalizePath(state.config.PATH_FILES_ROOT);
  const targetPath = normalizePath(payload.targetPath ?? rootPath);
  if (!isPathWithinRoot(targetPath, rootPath)) {
    return errorResponse(
      request,
      'PM-VALIDATION-001',
      'payload.targetPath must stay within PATH_FILES_ROOT',
      false,
      { targetPath: payload.targetPath, rootPath },
    );
  }

  const mode = payload.mode === 'move' ? 'move' : 'copy';
  const normalizedSources = Array.isArray(payload.paths)
    ? payload.paths.map((value) => normalizePath(value)).filter((value) => value.length > 0)
    : [];
  if (normalizedSources.length === 0) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.paths cannot be empty', false);
  }

  const seen = new Set<string>();
  const sourceNodes = normalizedSources
    .filter((path) => {
      if (seen.has(path)) return false;
      seen.add(path);
      return true;
    })
    .map((path) => state.files.find((item) => item.path === path))
    .filter((item): item is MockFileNode => Boolean(item));

  if (sourceNodes.length === 0) {
    return okResponse(request, { updated_count: 0 });
  }

  let updatedCount = 0;
  const movedSourceRoots = new Set<string>();
  for (const sourceNode of sourceNodes) {
    if (!isPathWithinRoot(sourceNode.path, rootPath)) {
      return errorResponse(
        request,
        'PM-VALIDATION-001',
        'payload.paths must stay within PATH_FILES_ROOT',
        false,
        { path: sourceNode.path, rootPath },
      );
    }

    if (sourceNode.path === rootPath) {
      return errorResponse(request, 'PM-VALIDATION-001', 'cannot move PATH_FILES_ROOT itself', false);
    }

    if (sourceNode.type === FileType.Folder && isPathWithinRoot(targetPath, sourceNode.path)) {
      return errorResponse(
        request,
        'PM-VALIDATION-001',
        'targetPath cannot be inside a source directory',
        false,
        { sourcePath: sourceNode.path, targetPath },
      );
    }

    const destinationPath =
      mode === 'move' && normalizePath(sourceNode.parentPath) === targetPath
        ? sourceNode.path
        : buildMockUniquePath(state.files, targetPath, sourceNode.name);
    if (mode === 'move' && destinationPath === sourceNode.path) {
      continue;
    }
    if (mode === 'move') {
      moveMockNodeTree(state.files, sourceNode.path, destinationPath);
      movedSourceRoots.add(sourceNode.path);
    } else {
      copyMockNodeTree(state.files, sourceNode.path, destinationPath);
    }
    updatedCount += 1;
  }

  if (mode === 'move') {
    cleanupMockOrderAfterMove(state, [...movedSourceRoots], targetPath);
  }

  return okResponse(request, { updated_count: updatedCount });
}

function handleFileDelete(
  request: RequestEnvelope,
  state: MockState,
  payload: FileDeleteInput,
): ResponseEnvelope<JsonValue> {
  const rootPath = normalizePath(state.config.PATH_FILES_ROOT);
  const normalizedPaths = Array.isArray(payload.paths)
    ? payload.paths.map((value) => normalizePath(value)).filter((value) => value.length > 0)
    : [];
  if (normalizedPaths.length === 0) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.paths cannot be empty', false);
  }

  let deletedCount = 0;
  const deletedRoots: string[] = [];
  for (const path of [...new Set(normalizedPaths)]) {
    if (!isPathWithinRoot(path, rootPath)) {
      return errorResponse(
        request,
        'PM-VALIDATION-001',
        'payload.paths must stay within PATH_FILES_ROOT',
        false,
        { path, rootPath },
      );
    }
    if (path === rootPath) {
      return errorResponse(request, 'PM-VALIDATION-001', 'cannot delete PATH_FILES_ROOT itself', false);
    }

    const before = state.files.length;
    state.files = state.files.filter(
      (item) => item.path !== path && !item.path.startsWith(`${path}/`),
    );
    if (state.files.length < before) {
      deletedCount += 1;
      deletedRoots.push(path);
    }
  }

  if (deletedRoots.length > 0) {
    cleanupMockOrderAfterDelete(state, deletedRoots);
  }

  return okResponse(request, { updated_count: deletedCount });
}

function copyMockNodeTree(files: MockFileNode[], sourcePath: string, destinationPath: string) {
  const sourceRoot = normalizePath(sourcePath);
  const destinationRoot = normalizePath(destinationPath);
  const descendants = files.filter(
    (item) => item.path === sourceRoot || item.path.startsWith(`${sourceRoot}/`),
  );
  const clones = descendants.map((item) => {
    const suffix = item.path === sourceRoot ? '' : item.path.slice(sourceRoot.length + 1);
    const path = suffix ? joinPath(destinationRoot, suffix) : destinationRoot;
    const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    return {
      ...item,
      path,
      parentPath,
      name: path.slice(path.lastIndexOf('/') + 1),
      dateModified: buildMockDateString(Date.now()),
    };
  });

  files.push(...clones);
}

function moveMockNodeTree(files: MockFileNode[], sourcePath: string, destinationPath: string) {
  const sourceRoot = normalizePath(sourcePath);
  const destinationRoot = normalizePath(destinationPath);
  files.forEach((item, index) => {
    if (item.path !== sourceRoot && !item.path.startsWith(`${sourceRoot}/`)) {
      return;
    }

    const suffix = item.path === sourceRoot ? '' : item.path.slice(sourceRoot.length + 1);
    const path = suffix ? joinPath(destinationRoot, suffix) : destinationRoot;
    const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    files[index] = {
      ...item,
      path,
      parentPath,
      name: path.slice(path.lastIndexOf('/') + 1),
      dateModified: buildMockDateString(Date.now()),
    };
  });
}

function cleanupMockOrderAfterDelete(state: MockState, deletedRoots: string[]) {
  if (!state.config[FILE_ORDER_CONFIG_KEY]) return;

  const map = readFileOrderMap(state.config[FILE_ORDER_CONFIG_KEY]);
  const roots = deletedRoots.map((item) => normalizePath(item));
  Object.entries(map).forEach(([directory, ids]) => {
    const remaining = ids.filter(
      (id) =>
        !roots.some((root) => id === root || id.startsWith(`${root}/`)) &&
        state.files.some((item) => item.path === id),
    );
    if (remaining.length > 0) {
      map[directory] = remaining;
    } else {
      delete map[directory];
    }
  });
  state.config[FILE_ORDER_CONFIG_KEY] = JSON.stringify(map);
}

function cleanupMockOrderAfterMove(state: MockState, movedSourceRoots: string[], targetPath: string) {
  if (!state.config[FILE_ORDER_CONFIG_KEY]) return;

  const map = readFileOrderMap(state.config[FILE_ORDER_CONFIG_KEY]);
  const sourceRoots = movedSourceRoots.map((item) => normalizePath(item));
  const normalizedTarget = normalizePath(targetPath);
  Object.entries(map).forEach(([directory, ids]) => {
    const remaining = ids.filter(
      (id) =>
        !sourceRoots.some((root) => id === root || id.startsWith(`${root}/`)) &&
        state.files.some((item) => item.path === id),
    );
    if (remaining.length > 0) {
      map[directory] = remaining;
    } else {
      delete map[directory];
    }
  });
  if (!map[normalizedTarget]) {
    map[normalizedTarget] = state.files
      .filter((item) => item.parentPath === normalizedTarget)
      .map((item) => item.path);
  }
  state.config[FILE_ORDER_CONFIG_KEY] = JSON.stringify(map);
}

function buildMockUniquePath(files: MockFileNode[], targetPath: string, baseName: string): string {
  const normalizedTarget = normalizePath(targetPath);
  const candidate = joinPath(normalizedTarget, baseName);
  const existing = new Set(files.map((item) => normalizePath(item.path)));
  if (!existing.has(candidate)) {
    return candidate;
  }

  const stemIndex = baseName.lastIndexOf('.');
  const stem = stemIndex > 0 ? baseName.slice(0, stemIndex) : baseName;
  const ext = stemIndex > 0 ? baseName.slice(stemIndex) : '';
  let index = 1;
  while (index < 1000) {
    const suffix = index === 1 ? ' - Copy' : ` - Copy (${index})`;
    const nextName = `${stem}${suffix}${ext}`;
    const nextPath = joinPath(normalizedTarget, nextName);
    if (!existing.has(nextPath)) {
      return nextPath;
    }
    index += 1;
  }

  return joinPath(normalizedTarget, `${stem}-${Date.now()}${ext}`);
}

function handleFilePreview(
  request: RequestEnvelope,
  state: MockState,
  payload: { path?: string; maxBytes?: number },
): ResponseEnvelope<JsonValue> {
  const path = normalizePath(payload.path ?? '');
  if (!path) {
    return errorResponse(request, 'PM-VALIDATION-001', 'payload.path is required', false);
  }

  const node = state.files.find((file) => file.path === path);
  if (!node) {
    return okResponse(request, {
      kind: 'unsupported',
      path,
      reason: 'file not found',
    });
  }

  if (node.type === FileType.Folder) {
    return okResponse(request, {
      kind: 'unsupported',
      path,
      reason: 'folder preview is not supported',
    });
  }

  if (node.type === FileType.Text) {
    const maxBytes =
      typeof payload.maxBytes === 'number' && payload.maxBytes > 0
        ? Math.floor(payload.maxBytes)
        : 200_000;
    const text = (node.textPreview ?? 'Mock text preview').slice(0, maxBytes);
    return okResponse(request, {
      kind: 'text',
      path,
      text,
      truncated: text.length < (node.textPreview ?? '').length,
      mime: 'text/plain',
    });
  }

  if (node.type === FileType.Image) {
    return okResponse(request, {
      kind: 'image',
      path,
      mime: 'image/*',
    });
  }

  if (node.type === FileType.Pdf) {
    return okResponse(request, {
      kind: 'pdf',
      path,
      mime: 'application/pdf',
    });
  }

  return okResponse(request, {
    kind: 'unsupported',
    path,
    reason: `preview not available for ${node.type}`,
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

function buildMockFileTree(rootPath: string): MockFileNode[] {
  const normalizedRoot = normalizePath(rootPath || defaultConfig().PATH_FILES_ROOT);
  const nodes: MockFileNode[] = [];

  MOCK_FILES.forEach((item) => {
    const path = joinPath(normalizedRoot, item.name);
    const baseTime = Date.now() - nodes.length * 600_000;
    const created = item.dateCreated ?? buildMockDateString(baseTime - 120_000);
    const modified = item.dateModified ?? buildMockDateString(baseTime);
    const node: MockFileNode = {
      path,
      parentPath: normalizedRoot,
      name: item.name,
      type: item.type,
      size: item.size,
      dateCreated: created,
      dateModified: modified,
      textPreview:
        item.type === FileType.Text
          ? `Preview of ${item.name}\n\nThis is mock text content for local prototype mode.`
          : undefined,
    };

    nodes.push(node);

    if (item.type === FileType.Folder) {
      const children = createFolderChildren(path, item.name);
      nodes.push(...children);
    }
  });

  return nodes;
}

function createFolderChildren(folderPath: string, folderName: string): MockFileNode[] {
  const now = Date.now();
  const created = buildMockDateString(now - 30_000);
  const modified = buildMockDateString(now);
  return [
    {
      path: joinPath(folderPath, `${folderName}-README.txt`),
      parentPath: folderPath,
      name: `${folderName}-README.txt`,
      type: FileType.Text,
      size: '3.1 KB',
      dateCreated: created,
      dateModified: modified,
      textPreview: `This is ${folderName} mock README.\nUse Tauri mode to browse real filesystem files.`,
    },
    {
      path: joinPath(folderPath, `${folderName}-snapshot.png`),
      parentPath: folderPath,
      name: `${folderName}-snapshot.png`,
      type: FileType.Image,
      size: '1.1 MB',
      dateCreated: created,
      dateModified: modified,
    },
  ];
}

function normalizeMockAppOrder(items: AppItem[]): AppItem[] {
  return items.map((item, index) => ({
    ...item,
    sortOrder: index + 1,
  }));
}

function buildMockDateString(value: number): string {
  const date = new Date(value);
  const part = (num: number) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())} ${part(
    date.getHours(),
  )}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}

function readFileOrderMap(
  raw: string | undefined,
): Record<string, string[]> {
  if (!raw || !raw.trim()) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next: Record<string, string[]> = {};
    Object.entries(parsed).forEach(([key, value]) => {
      if (!Array.isArray(value)) return;
      const ids = value
        .map((entry) => (typeof entry === 'string' ? normalizePath(entry) : ''))
        .filter((entry) => entry.length > 0);
      if (ids.length > 0) {
        next[normalizePath(key)] = [...new Set(ids)];
      }
    });
    return next;
  } catch {
    return {};
  }
}

function applyFileOrder(items: FileItem[], order: string[]) {
  const rank = new Map<string, number>();
  order.forEach((id, index) => {
    if (!rank.has(id)) {
      rank.set(id, index + 1);
    }
  });

  items.sort((left, right) => {
    const leftRank = rank.get(normalizePath(left.id)) ?? Number.MAX_SAFE_INTEGER;
    const rightRank = rank.get(normalizePath(right.id)) ?? Number.MAX_SAFE_INTEGER;
    if (leftRank !== rightRank) {
      return leftRank - rightRank;
    }
    if (left.type === FileType.Folder && right.type !== FileType.Folder) return -1;
    if (left.type !== FileType.Folder && right.type === FileType.Folder) return 1;
    return left.name.localeCompare(right.name);
  });
}

function countChildren(files: MockFileNode[], path: string): number {
  return files.filter((item) => item.parentPath === path).length;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

function isPathWithinRoot(path: string, rootPath: string): boolean {
  if (!rootPath) return false;
  return path === rootPath || path.startsWith(`${rootPath}/`);
}

function toRelativePath(path: string, basePath: string): string {
  const normalizedPath = normalizePath(path);
  const normalizedBase = normalizePath(basePath);
  if (!normalizedBase) {
    return normalizedPath;
  }
  if (normalizedPath === normalizedBase) {
    return '';
  }
  if (normalizedPath.startsWith(`${normalizedBase}/`)) {
    return normalizedPath.slice(normalizedBase.length + 1);
  }
  return normalizedPath;
}

function joinPath(basePath: string, name: string): string {
  return `${normalizePath(basePath)}/${name}`;
}
