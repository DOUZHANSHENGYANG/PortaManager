# PortaManager JSON 协议规范 v0.1

- 版本：`1.0.0`
- 日期：`2026-02-07`
- 适用范围：UI ↔ Tauri IPC 边界（V1）

## 1. 设计目标
1. 请求/响应结构统一，可追踪（`request_id`）
2. 协议版本化（`schema_version`）
3. 可扩展错误码体系（模块化）
4. 兼容 `AUTH_MODE=OFF`，保留后续鉴权字段

## 2. 通用 Envelope
### 2.1 Request
```json
{
  "meta": {
    "request_id": "2c4fda4d-6585-4d19-a6f6-a86bf2df9475",
    "timestamp": "2026-02-07T08:00:00Z",
    "schema_version": "1.0.0",
    "auth_mode": "OFF"
  },
  "action": "report.run",
  "payload": {},
  "context": {
    "locale": "zh-CN",
    "timezone": "Asia/Shanghai"
  }
}
```

### 2.2 Response
```json
{
  "meta": {
    "request_id": "2c4fda4d-6585-4d19-a6f6-a86bf2df9475",
    "timestamp": "2026-02-07T08:00:01Z",
    "schema_version": "1.0.0"
  },
  "data": {},
  "error": null
}
```

### 2.3 错误响应
```json
{
  "meta": {
    "request_id": "2c4fda4d-6585-4d19-a6f6-a86bf2df9475",
    "timestamp": "2026-02-07T08:00:01Z",
    "schema_version": "1.0.0"
  },
  "data": null,
  "error": {
    "code": "PM-VALIDATION-001",
    "message": "missing required field: payload.report_id",
    "details": {
      "field": "payload.report_id"
    },
    "retryable": false
  }
}
```

## 3. Action 命名规则
- 格式：`<domain>.<verb>`
- 示例：
  - `report.create`
  - `report.run`
  - `ingest.import_csv`
  - `export.start`
  - `export.query`

## 4. 校验规则
### 4.1 L1 结构校验（JSON Schema）
- 必填字段：`meta.request_id`、`meta.timestamp`、`meta.schema_version`、`action`
- `schema_version` 当前固定 `1.0.0`
- `auth_mode` 允许值：`OFF | ON`（V1 实际仅 OFF）

### 4.2 L2 业务校验
- `report.run`：`payload.report_id` 必填
- 参数值与参数定义类型匹配
- 导出格式必须为 `CSV|XLSX|PDF`

### 4.3 L3 安全校验
- SQL 仅允许 `SELECT`
- 必须参数绑定，不允许拼接
- 默认最大返回行数：`10_000`
- 默认查询超时：`30s`

## 5. 数据接入协议
### ingest.import_csv
```json
{
  "action": "ingest.import_csv",
  "payload": {
    "source_path": "D:/datasets/sales.csv",
    "target_table": "stg_sales",
    "mapping": [
      { "source": "order_id", "target": "order_id", "type": "TEXT" },
      { "source": "amount", "target": "amount", "type": "REAL" }
    ],
    "options": {
      "delimiter": ",",
      "has_header": true
    }
  }
}
```

返回：导入成功行数、失败行数、错误明细采样。

## 6. 导出协议
### export.start
```json
{
  "action": "export.start",
  "payload": {
    "report_id": "rpt_sales_overview",
    "version_no": 3,
    "format": "XLSX",
    "params": {
      "start_date": "2026-01-01",
      "end_date": "2026-01-31"
    }
  }
}
```

返回：
```json
{
  "data": {
    "job_id": "job_01HZY...",
    "status": "PENDING"
  }
}
```

### export.query
返回状态：`PENDING | RUNNING | SUCCEEDED | FAILED`

## 7. 错误码定义（v0.1）

| 错误码 | 模块 | 含义 | Retryable |
|---|---|---|---|
| PM-CORE-001 | core | 未知内部错误 | false |
| PM-CORE-002 | core | action 不支持 | false |
| PM-VALIDATION-001 | validation | 请求结构缺失字段 | false |
| PM-VALIDATION-002 | validation | 参数类型不匹配 | false |
| PM-DB-001 | db | SQLite 连接失败 | true |
| PM-DB-002 | db | SQL 执行失败 | true |
| PM-DB-003 | db | migration 校验失败（checksum mismatch） | false |
| PM-REPORT-001 | report | 报表不存在 | false |
| PM-REPORT-002 | report | 报表版本不存在 | false |
| PM-EXPORT-001 | export | 导出任务不存在 | false |
| PM-EXPORT-002 | export | 导出失败 | true |
| PM-AUTH-001 | auth | 鉴权未启用（AUTH_MODE=OFF） | false |

## 8. 版本策略
- v0.1：稳定底座协议，向后兼容优先
- 破坏性变更：升主版本（如 2.0.0）
- 新增字段：仅追加，不删除既有字段

## 9. 实现映射
- Rust：`struct RequestEnvelope<T>` / `struct ResponseEnvelope<T>`
- Schema 文件：`ProjectDocs/protocols/schemas/`
- 错误码枚举：建议落地 `portamanager-desktop/src-tauri/src/protocol/error_code.rs`
