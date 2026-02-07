# PortaManager JSON 协议规范 v0.1（Toolbox）

- 版本：`1.0.0`
- 日期：`2026-02-07`
- 适用范围：`UI ↔ Tauri IPC`（`dispatch_envelope`）

## 1. 目标
1. 统一 Envelope（可追踪 request_id）
2. 统一错误码与失败语义
3. 支持前端双通道（mock/tauri）
4. 与工具箱域动作对齐（app/shelf/config/file）

## 2. 通用 Envelope
### 2.1 Request
```json
{
  "meta": {
    "request_id": "req-20260207-001",
    "timestamp": "2026-02-07T10:00:00Z",
    "schema_version": "1.0.0",
    "auth_mode": "OFF"
  },
  "action": "app.list",
  "payload": {},
  "context": {
    "locale": "zh-CN"
  }
}
```

### 2.2 Response
```json
{
  "meta": {
    "request_id": "req-20260207-001",
    "timestamp": "2026-02-07T10:00:01Z",
    "schema_version": "1.0.0"
  },
  "data": {
    "items": []
  },
  "error": null
}
```

### 2.3 Error Response
```json
{
  "meta": {
    "request_id": "req-20260207-001",
    "timestamp": "2026-02-07T10:00:01Z",
    "schema_version": "1.0.0"
  },
  "data": null,
  "error": {
    "code": "PM-CORE-002",
    "message": "unsupported action: toolbox.unknown",
    "details": {
      "action": "toolbox.unknown"
    },
    "retryable": false
  }
}
```

## 3. Action 列表（P0~P1）
- `app.list`
- `app.upsert`
- `app.delete`
- `app.reorder`
- `shelf.list`
- `shelf.upsert`
- `shelf.delete`
- `shelf.clear`
- `shelf.stats`
- `file.list`
- `file.preview`
- `config.get`
- `config.set`

## 4. Payload 示例
### 4.1 app.list
```json
{
  "action": "app.list",
  "payload": {
    "category": "Development",
    "status": "Ready"
  }
}
```

### 4.2 app.upsert
```json
{
  "action": "app.upsert",
  "payload": {
    "id": "a7",
    "name": "DB Browser",
    "version": "v1.0.0",
    "category": "Utilities",
    "status": "Ready",
    "icon": "database",
    "iconColor": "bg-pastel-blue",
    "execPath": "D:/PortableData/Apps/DBBrowser/DBBrowser.exe",
    "launchArgs": "--portable"
  }
}
```

### 4.3 shelf.upsert
```json
{
  "action": "shelf.upsert",
  "payload": {
    "type": "note",
    "title": "临时笔记",
    "content": "这是一条工具箱便签",
    "rotation": 1.2,
    "color": "yellow"
  }
}
```

### 4.4 config.set
```json
{
  "action": "config.set",
  "payload": {
    "items": {
      "UI_THEME": "dark",
      "DATA_MODE": "tauri"
    }
  }
}
```

### 4.5 file.list
```json
{
  "action": "file.list",
  "payload": {
    "path": "D:/PortableData/Files",
    "query": "guide",
    "includeHidden": false,
    "limit": 200
  }
}
```

### 4.6 app.reorder
```json
{
  "action": "app.reorder",
  "payload": {
    "ids": ["app-001", "app-003", "app-002"]
  }
}
```

### 4.7 shelf.stats
```json
{
  "action": "shelf.stats",
  "payload": {}
}
```

### 4.8 file.preview
```json
{
  "action": "file.preview",
  "payload": {
    "path": "D:/PortableData/Files/readme.txt",
    "maxBytes": 131072
  }
}
```

## 5. 校验与安全
- 结构校验：`meta.request_id` / `meta.schema_version` / `action` 必填
- 业务校验：
  - `app.status ∈ {Ready, Update Available, Updating}`
  - `progress ∈ [0,100]`
  - `shelf.type ∈ {note,image,file}`
  - `file.path`（可选）若传入必须为目录路径
  - `file.preview.path` 必须存在且为文件路径
- 数据库安全：
  - 仅参数化 SQL
  - 所有写操作经过 action handler

## 6. 错误码（当前实现）
| 错误码 | 含义 | Retryable |
|---|---|---|
| PM-CORE-001 | 核心内部错误（如路径解析失败） | false |
| PM-CORE-002 | action 不支持 | false |
| PM-VALIDATION-001 | payload 校验失败 | false |
| PM-DB-001 | SQLite 连接/初始化失败 | true |
| PM-DB-002 | SQL 执行失败 | true |
| PM-IO-001 | 文件系统读取失败 | false |

## 7. Rust 映射
- `src-tauri/src/protocol.rs`：Envelope + Error 结构
- `src-tauri/src/dispatch.rs`：工具箱动作路由
- `src-tauri/src/lib.rs`：`dispatch_envelope` tauri command
