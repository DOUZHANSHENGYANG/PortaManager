import type { AppItem, FileItem, ShelfItem } from '../../types';

export type DataMode = 'mock' | 'tauri' | 'auto';
export type ActiveMode = Exclude<DataMode, 'auto'>;

export type JsonValue = unknown;
export type JsonObject = Record<string, unknown>;

export interface EnvelopeMeta {
  request_id: string;
  timestamp: string;
  schema_version: string;
  auth_mode?: 'OFF' | 'ON';
}

export interface RequestEnvelope {
  meta: EnvelopeMeta;
  action: string;
  payload: JsonValue;
  context?: JsonValue;
}

export interface ResponseMeta {
  request_id: string;
  timestamp: string;
  schema_version: string;
}

export interface ErrorBody {
  code: string;
  message: string;
  details?: JsonValue;
  retryable: boolean;
}

export interface ResponseEnvelope<TData = JsonValue> {
  meta: ResponseMeta;
  data: TData | null;
  error: ErrorBody | null;
}

export interface AppListFilter {
  category?: string;
  status?: AppItem['status'];
}

export interface AppUpsertInput {
  id?: string;
  name: string;
  version?: string;
  category?: string;
  status?: AppItem['status'];
  progress?: number;
  icon: string;
  iconColor?: string;
  execPath?: string;
  launchArgs?: string;
  description?: string;
}

export interface AppReorderInput {
  ids: string[];
}

export interface ShelfListFilter {
  sortBy?: 'time' | 'type';
}

export interface FileListFilter {
  path?: string;
  query?: string;
  recursive?: boolean;
  includeHidden?: boolean;
  limit?: number;
}

export interface FileReorderInput {
  path?: string;
  ids: string[];
}

export interface FileTransferInput {
  mode: 'copy' | 'move';
  paths: string[];
  targetPath?: string;
}

export interface FileDeleteInput {
  paths: string[];
}

export interface FileListResult {
  rootPath: string;
  currentPath: string;
  items: FileItem[];
}

export interface FilePreviewResult {
  kind: 'text' | 'image' | 'pdf' | 'media' | 'unsupported';
  path: string;
  text?: string;
  mime?: string;
  truncated?: boolean;
  reason?: string;
}

export interface ShelfUpsertInput {
  id?: string;
  type: ShelfItem['type'];
  title: string;
  content: string;
  timestamp?: number;
  rotation?: number;
  color?: string;
  bytes?: number;
}

export interface ConfigGetInput {
  keys?: string[];
}

export interface ConfigSetInput {
  items: Record<string, string>;
}

export interface ShelfStatsResult {
  totalItems: number;
  fileItems: number;
  totalFileBytes: number;
}

export interface ToolboxGateway {
  readonly mode: ActiveMode;
  dispatch(action: string, payload?: JsonValue): Promise<ResponseEnvelope<JsonValue>>;
  app: {
    list(filter?: AppListFilter): Promise<AppItem[]>;
    upsert(input: AppUpsertInput): Promise<AppItem>;
    delete(id: string): Promise<boolean>;
    reorder(input: AppReorderInput): Promise<number>;
  };
  shelf: {
    list(filter?: ShelfListFilter): Promise<ShelfItem[]>;
    upsert(input: ShelfUpsertInput): Promise<ShelfItem>;
    delete(id: string): Promise<boolean>;
    clear(): Promise<number>;
    stats(): Promise<ShelfStatsResult>;
  };
  file: {
    list(filter?: FileListFilter): Promise<FileListResult>;
    preview(path: string, maxBytes?: number): Promise<FilePreviewResult>;
    reorder(input: FileReorderInput): Promise<number>;
    transfer(input: FileTransferInput): Promise<number>;
    delete(input: FileDeleteInput): Promise<number>;
  };
  config: {
    get(input?: ConfigGetInput): Promise<Record<string, string>>;
    set(input: ConfigSetInput): Promise<number>;
  };
}
