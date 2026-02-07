-- P0-T003: Toolbox 基线初始化（重置 0001）

CREATE TABLE IF NOT EXISTS app_category (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_registry (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT 'v0.0.0',
    category_id TEXT,
    status TEXT NOT NULL DEFAULT 'Ready' CHECK(status IN ('Ready', 'Update Available', 'Updating')),
    progress INTEGER CHECK(progress IS NULL OR (progress >= 0 AND progress <= 100)),
    icon TEXT NOT NULL,
    icon_color TEXT NOT NULL,
    exec_path TEXT,
    launch_args TEXT,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(category_id) REFERENCES app_category(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_app_registry_name
ON app_registry(name);

CREATE INDEX IF NOT EXISTS ix_app_registry_category_status
ON app_registry(category_id, status);

CREATE TABLE IF NOT EXISTS shelf_item (
    id TEXT PRIMARY KEY,
    item_type TEXT NOT NULL CHECK(item_type IN ('note', 'image', 'file')),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    timestamp_ms INTEGER NOT NULL,
    rotation REAL NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT 'white',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ix_shelf_item_timestamp_ms
ON shelf_item(timestamp_ms DESC);

CREATE TABLE IF NOT EXISTS system_config (
    config_key TEXT PRIMARY KEY,
    config_value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO app_category(id, name, sort_order) VALUES
  ('cat_design', 'Design', 10),
  ('cat_development', 'Development', 20),
  ('cat_productivity', 'Productivity', 30),
  ('cat_utilities', 'Utilities', 40)
ON CONFLICT(id) DO NOTHING;

INSERT INTO app_registry(
    id, name, version, category_id, status, progress, icon, icon_color, exec_path, launch_args, description
) VALUES
  ('a1', 'Photo Editor Pro', 'v4.5.2', 'cat_design', 'Ready', NULL, 'photo_camera', 'bg-pastel-blue', 'D:/PortableData/Apps/PhotoEditorPro/PhotoEditorPro.exe', '--portable', 'Creative image editor'),
  ('a2', 'Code Studio', 'v1.1.0', 'cat_development', 'Update Available', NULL, 'code', 'bg-pastel-lavender', 'D:/PortableData/Apps/CodeStudio/CodeStudio.exe', '--portable', 'Portable development IDE'),
  ('a3', 'Web Browser', 'v108.0', 'cat_productivity', 'Ready', NULL, 'public', 'bg-pastel-peach', 'D:/PortableData/Apps/WebBrowser/WebBrowser.exe', '--user-data-dir=./data', 'Daily productivity browser'),
  ('a4', 'Messenger', 'v2.2.0', 'cat_productivity', 'Updating', 64, 'chat', 'bg-pastel-mint', 'D:/PortableData/Apps/Messenger/Messenger.exe', '--portable', 'Communication app'),
  ('a5', 'Vector Studio', 'v3.2.0', 'cat_design', 'Ready', NULL, 'palette', 'bg-pastel-rose', 'D:/PortableData/Apps/VectorStudio/VectorStudio.exe', '--portable', 'Vector design tool'),
  ('a6', 'Cloud Explorer', 'v0.9.8', 'cat_utilities', 'Ready', NULL, 'cloud', 'bg-pastel-blue', 'D:/PortableData/Apps/CloudExplorer/CloudExplorer.exe', '--portable', 'Cloud file utility')
ON CONFLICT(id) DO NOTHING;

INSERT INTO shelf_item(id, item_type, title, content, timestamp_ms, rotation, color) VALUES
  ('s1', 'file', 'User Guide', 'Guide.pdf', (strftime('%s', 'now') * 1000) - 10000000, -3, 'rose'),
  ('s2', 'image', 'Summer Memory', 'https://picsum.photos/200/200', (strftime('%s', 'now') * 1000) - 5000000, 4, 'white'),
  ('s3', 'note', 'To-Do Note', 'Remember to backup the database before migration.', (strftime('%s', 'now') * 1000) - 200000, 2, 'yellow')
ON CONFLICT(id) DO NOTHING;

INSERT INTO system_config(config_key, config_value) VALUES
  ('AUTH_MODE', 'OFF'),
  ('DATA_MODE', 'mock'),
  ('UI_LANGUAGE', 'zh'),
  ('UI_THEME', 'light'),
  ('UI_SCALE', '100'),
  ('PATH_FILES_ROOT', 'D:/PortableData/Files'),
  ('PATH_APPS_ROOT', 'D:/PortableData/Apps'),
  ('PATH_SHELF_ROOT', 'D:/PortableData/Shelf')
ON CONFLICT(config_key) DO NOTHING;
