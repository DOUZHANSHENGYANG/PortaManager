-- P0-T001: SQLite 元数据初始化

CREATE TABLE IF NOT EXISTS report_def (
    id TEXT PRIMARY KEY,
    report_code TEXT NOT NULL UNIQUE,
    report_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS report_ver (
    id TEXT PRIMARY KEY,
    report_id TEXT NOT NULL,
    version_no INTEGER NOT NULL,
    schema_json TEXT NOT NULL,
    query_json TEXT NOT NULL,
    layout_json TEXT NOT NULL,
    is_published INTEGER NOT NULL DEFAULT 0 CHECK(is_published IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(report_id) REFERENCES report_def(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_report_ver_report_version
ON report_ver(report_id, version_no);

CREATE TABLE IF NOT EXISTS export_job (
    id TEXT PRIMARY KEY,
    report_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED')),
    export_format TEXT NOT NULL CHECK(export_format IN ('CSV', 'XLSX', 'PDF')),
    file_path TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(report_id) REFERENCES report_def(id)
);

CREATE TABLE IF NOT EXISTS system_config (
    config_key TEXT PRIMARY KEY,
    config_value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO system_config(config_key, config_value)
VALUES ('AUTH_MODE', 'OFF')
ON CONFLICT(config_key) DO NOTHING;
