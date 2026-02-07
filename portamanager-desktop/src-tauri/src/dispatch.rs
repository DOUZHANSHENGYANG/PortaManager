use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use chrono::{DateTime, Local};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};

use crate::protocol::{failure, success, RequestEnvelope, ResponseEnvelope};

pub fn handle_request<P: AsRef<Path>>(
    request: &RequestEnvelope,
    db_path: P,
) -> ResponseEnvelope<Value> {
    let conn = match Connection::open(db_path.as_ref()) {
        Ok(conn) => conn,
        Err(err) => {
            return failure(
                request,
                "PM-DB-001",
                format!("failed to open sqlite: {err}"),
                None,
                true,
            )
        }
    };

    if let Err(err) = conn.execute_batch("PRAGMA foreign_keys = ON;") {
        return failure(
            request,
            "PM-DB-001",
            format!("failed to enable sqlite foreign_keys: {err}"),
            None,
            true,
        );
    }

    match route_action(request, &conn) {
        Ok(data) => success(request, data),
        Err(err) => failure(request, err.code, err.message, err.details, err.retryable),
    }
}

fn route_action(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    match request.action.as_str() {
        "app.list" => action_app_list(request, conn),
        "app.upsert" => action_app_upsert(request, conn),
        "app.delete" => action_app_delete(request, conn),
        "shelf.list" => action_shelf_list(request, conn),
        "shelf.upsert" => action_shelf_upsert(request, conn),
        "shelf.delete" => action_shelf_delete(request, conn),
        "shelf.clear" => action_shelf_clear(conn),
        "file.list" => action_file_list(request, conn),
        "config.get" => action_config_get(request, conn),
        "config.set" => action_config_set(request, conn),
        _ => Err(ActionError::unsupported_action(&request.action)),
    }
}

type ActionResult = Result<Value, ActionError>;

#[derive(Debug)]
struct ActionError {
    code: &'static str,
    message: String,
    details: Option<Value>,
    retryable: bool,
}

impl ActionError {
    fn validation(message: impl Into<String>, details: Option<Value>) -> Self {
        Self {
            code: "PM-VALIDATION-001",
            message: message.into(),
            details,
            retryable: false,
        }
    }

    fn unsupported_action(action: &str) -> Self {
        Self {
            code: "PM-CORE-002",
            message: format!("unsupported action: {action}"),
            details: Some(json!({ "action": action })),
            retryable: false,
        }
    }

    fn db(message: impl Into<String>) -> Self {
        Self {
            code: "PM-DB-002",
            message: message.into(),
            details: None,
            retryable: true,
        }
    }

    fn io(message: impl Into<String>, details: Option<Value>) -> Self {
        Self {
            code: "PM-IO-001",
            message: message.into(),
            details,
            retryable: false,
        }
    }
}

fn parse_payload<T: DeserializeOwned>(request: &RequestEnvelope) -> Result<T, ActionError> {
    let payload = if request.payload.is_null() {
        json!({})
    } else {
        request.payload.clone()
    };

    serde_json::from_value(payload).map_err(|err| {
        ActionError::validation(
            format!("invalid payload for action {}: {err}", request.action),
            Some(json!({ "action": request.action })),
        )
    })
}

#[derive(Debug, Serialize)]
struct AppView {
    id: String,
    name: String,
    version: String,
    category_id: Option<String>,
    category: Option<String>,
    status: String,
    progress: Option<i64>,
    icon: String,
    icon_color: String,
    exec_path: Option<String>,
    launch_args: Option<String>,
    description: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AppListPayload {
    category: Option<String>,
    status: Option<String>,
}

fn action_app_list(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: AppListPayload = parse_payload(request)?;
    let apps = query_apps(conn, payload.category.as_deref(), payload.status.as_deref())
        .map_err(|err| ActionError::db(format!("query app list failed: {err}")))?;

    Ok(json!({ "items": apps }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppUpsertPayload {
    id: Option<String>,
    name: String,
    version: Option<String>,
    category_id: Option<String>,
    category: Option<String>,
    status: Option<String>,
    progress: Option<i64>,
    icon: String,
    icon_color: Option<String>,
    exec_path: Option<String>,
    launch_args: Option<String>,
    description: Option<String>,
}

fn action_app_upsert(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: AppUpsertPayload = parse_payload(request)?;

    if payload.name.trim().is_empty() {
        return Err(ActionError::validation(
            "payload.name cannot be empty",
            None,
        ));
    }

    let status = payload.status.unwrap_or_else(|| "Ready".to_string());
    if !matches!(status.as_str(), "Ready" | "Update Available" | "Updating") {
        return Err(ActionError::validation(
            "payload.status must be one of Ready/Update Available/Updating",
            Some(json!({ "status": status })),
        ));
    }

    if let Some(progress) = payload.progress {
        if !(0..=100).contains(&progress) {
            return Err(ActionError::validation(
                "payload.progress must be between 0 and 100",
                Some(json!({ "progress": progress })),
            ));
        }
    }

    let app_id = payload.id.unwrap_or_else(|| next_id("app"));
    let category_id = resolve_category_id(conn, payload.category_id, payload.category)?;
    let icon_color = payload
        .icon_color
        .unwrap_or_else(|| "bg-pastel-blue".to_string());

    conn.execute(
        "
        INSERT INTO app_registry(
            id, name, version, category_id, status, progress, icon, icon_color, exec_path, launch_args, description
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            version = excluded.version,
            category_id = excluded.category_id,
            status = excluded.status,
            progress = excluded.progress,
            icon = excluded.icon,
            icon_color = excluded.icon_color,
            exec_path = excluded.exec_path,
            launch_args = excluded.launch_args,
            description = excluded.description,
            updated_at = datetime('now')
        ",
        params![
            app_id,
            payload.name.trim(),
            payload.version.unwrap_or_else(|| "v0.0.0".to_string()),
            category_id,
            status,
            payload.progress,
            payload.icon,
            icon_color,
            payload.exec_path,
            payload.launch_args,
            payload.description,
        ],
    )
    .map_err(|err| ActionError::db(format!("upsert app failed: {err}")))?;

    let item = query_app_by_id(conn, &app_id)
        .map_err(|err| ActionError::db(format!("query app by id failed: {err}")))?
        .ok_or_else(|| ActionError::db("upsert app succeeded but no row returned"))?;

    Ok(json!({ "item": item }))
}

#[derive(Debug, Deserialize)]
struct IdPayload {
    id: String,
}

fn action_app_delete(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: IdPayload = parse_payload(request)?;

    if payload.id.trim().is_empty() {
        return Err(ActionError::validation("payload.id cannot be empty", None));
    }

    let deleted = conn
        .execute(
            "DELETE FROM app_registry WHERE id = ?1",
            [payload.id.as_str()],
        )
        .map_err(|err| ActionError::db(format!("delete app failed: {err}")))?;

    Ok(json!({ "id": payload.id, "deleted": deleted > 0 }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ShelfListPayload {
    sort_by: Option<String>,
}

#[derive(Debug, Serialize)]
struct ShelfView {
    id: String,
    #[serde(rename = "type")]
    item_type: String,
    title: String,
    content: String,
    timestamp: i64,
    rotation: f64,
    color: String,
}

fn action_shelf_list(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: ShelfListPayload = parse_payload(request)?;

    let order_by = match payload.sort_by.as_deref() {
        Some("type") => "item_type ASC, timestamp_ms DESC",
        _ => "timestamp_ms DESC",
    };

    let sql = format!(
        "
        SELECT id, item_type, title, content, timestamp_ms, rotation, color
        FROM shelf_item
        ORDER BY {order_by}
        "
    );

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| ActionError::db(format!("prepare shelf list failed: {err}")))?;

    let rows = stmt
        .query_map([], |row| {
            Ok(ShelfView {
                id: row.get(0)?,
                item_type: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                timestamp: row.get(4)?,
                rotation: row.get(5)?,
                color: row.get(6)?,
            })
        })
        .map_err(|err| ActionError::db(format!("query shelf list failed: {err}")))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| ActionError::db(format!("read shelf row failed: {err}")))?);
    }

    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShelfUpsertPayload {
    id: Option<String>,
    #[serde(rename = "type")]
    item_type: String,
    title: String,
    content: String,
    timestamp: Option<i64>,
    rotation: Option<f64>,
    color: Option<String>,
}

fn action_shelf_upsert(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: ShelfUpsertPayload = parse_payload(request)?;

    if !matches!(payload.item_type.as_str(), "note" | "image" | "file") {
        return Err(ActionError::validation(
            "payload.type must be one of note/image/file",
            Some(json!({ "type": payload.item_type })),
        ));
    }

    let item_id = payload.id.unwrap_or_else(|| next_id("shelf"));
    let timestamp = payload.timestamp.unwrap_or_else(now_millis);

    conn.execute(
        "
        INSERT INTO shelf_item(id, item_type, title, content, timestamp_ms, rotation, color)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(id) DO UPDATE SET
            item_type = excluded.item_type,
            title = excluded.title,
            content = excluded.content,
            timestamp_ms = excluded.timestamp_ms,
            rotation = excluded.rotation,
            color = excluded.color,
            updated_at = datetime('now')
        ",
        params![
            item_id,
            payload.item_type,
            payload.title,
            payload.content,
            timestamp,
            payload.rotation.unwrap_or(0.0),
            payload.color.unwrap_or_else(|| "white".to_string()),
        ],
    )
    .map_err(|err| ActionError::db(format!("upsert shelf item failed: {err}")))?;

    let item = query_shelf_item_by_id(conn, &item_id)
        .map_err(|err| ActionError::db(format!("query shelf item by id failed: {err}")))?
        .ok_or_else(|| ActionError::db("upsert shelf item succeeded but no row returned"))?;

    Ok(json!({ "item": item }))
}

fn action_shelf_delete(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: IdPayload = parse_payload(request)?;

    let deleted = conn
        .execute(
            "DELETE FROM shelf_item WHERE id = ?1",
            [payload.id.as_str()],
        )
        .map_err(|err| ActionError::db(format!("delete shelf item failed: {err}")))?;

    Ok(json!({ "id": payload.id, "deleted": deleted > 0 }))
}

fn action_shelf_clear(conn: &Connection) -> ActionResult {
    let deleted = conn
        .execute("DELETE FROM shelf_item", [])
        .map_err(|err| ActionError::db(format!("clear shelf failed: {err}")))?;

    Ok(json!({ "deleted": deleted }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FileListPayload {
    path: Option<String>,
    query: Option<String>,
    include_hidden: Option<bool>,
    limit: Option<usize>,
}

#[derive(Debug, Serialize)]
struct FileView {
    id: String,
    name: String,
    #[serde(rename = "type")]
    item_type: String,
    size: Option<String>,
    date_modified: String,
    item_count: Option<i64>,
}

fn action_file_list(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: FileListPayload = parse_payload(request)?;
    let root_path = resolve_file_root(payload.path, conn)?;

    if !root_path.exists() {
        return Ok(json!({
            "root_path": root_path.to_string_lossy(),
            "items": []
        }));
    }

    if !root_path.is_dir() {
        return Err(ActionError::validation(
            "payload.path must be a directory",
            Some(json!({
                "path": root_path.to_string_lossy()
            })),
        ));
    }

    let include_hidden = payload.include_hidden.unwrap_or(false);
    let limit = payload.limit.unwrap_or(500).max(1);
    let query = payload.query.map(|value| value.trim().to_lowercase());

    let mut items = Vec::new();
    let entries = fs::read_dir(&root_path).map_err(|err| {
        ActionError::io(
            format!("failed to read directory: {err}"),
            Some(json!({ "path": root_path.to_string_lossy() })),
        )
    })?;

    for entry in entries {
        let entry = entry.map_err(|err| {
            ActionError::io(
                format!("failed to read directory entry: {err}"),
                Some(json!({ "path": root_path.to_string_lossy() })),
            )
        })?;

        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if !include_hidden && name.starts_with('.') {
            continue;
        }

        if let Some(query) = &query {
            if !query.is_empty() && !name.to_lowercase().contains(query) {
                continue;
            }
        }

        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };

        let is_dir = metadata.is_dir();
        let file_type = if is_dir {
            "folder".to_string()
        } else {
            infer_file_type(&path).to_string()
        };

        let size = if is_dir {
            None
        } else {
            Some(format_bytes(metadata.len()))
        };

        let item_count = if is_dir {
            Some(count_dir_items(&path))
        } else {
            None
        };

        let date_modified = metadata
            .modified()
            .ok()
            .map(format_system_time)
            .unwrap_or_else(|| "-".to_string());

        items.push(FileView {
            id: path.to_string_lossy().to_string(),
            name,
            item_type: file_type,
            size,
            date_modified,
            item_count,
        });
    }

    items.sort_by(|left, right| {
        let left_is_folder = left.item_type == "folder";
        let right_is_folder = right.item_type == "folder";

        right_is_folder
            .cmp(&left_is_folder)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });

    if items.len() > limit {
        items.truncate(limit);
    }

    Ok(json!({
        "root_path": root_path.to_string_lossy(),
        "items": items
    }))
}

fn resolve_file_root(path: Option<String>, conn: &Connection) -> Result<PathBuf, ActionError> {
    if let Some(path) = path {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err(ActionError::validation(
                "payload.path cannot be empty",
                Some(json!({ "path": path })),
            ));
        }
        return Ok(PathBuf::from(trimmed));
    }

    let configured: Option<String> = conn
        .query_row(
            "SELECT config_value FROM system_config WHERE config_key = 'PATH_FILES_ROOT'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| ActionError::db(format!("query PATH_FILES_ROOT failed: {err}")))?;

    if let Some(path) = configured {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }

    std::env::current_dir()
        .map_err(|err| ActionError::io(format!("resolve current dir failed: {err}"), None))
}

fn infer_file_type(path: &Path) -> &'static str {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase());

    match extension.as_deref() {
        Some("png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" | "svg") => "image",
        Some("zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz") => "archive",
        Some("pdf") => "pdf",
        _ => "text",
    }
}

fn count_dir_items(path: &Path) -> i64 {
    fs::read_dir(path)
        .map(|iter| iter.filter_map(Result::ok).count() as i64)
        .unwrap_or(0)
}

fn format_bytes(bytes: u64) -> String {
    const KIB: f64 = 1024.0;
    const MIB: f64 = KIB * 1024.0;
    const GIB: f64 = MIB * 1024.0;

    let size = bytes as f64;
    if size >= GIB {
        format!("{:.1} GB", size / GIB)
    } else if size >= MIB {
        format!("{:.1} MB", size / MIB)
    } else if size >= KIB {
        format!("{:.1} KB", size / KIB)
    } else {
        format!("{bytes} B")
    }
}

fn format_system_time(value: SystemTime) -> String {
    let datetime: DateTime<Local> = DateTime::<Local>::from(value);
    datetime.format("%Y-%m-%d %H:%M").to_string()
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ConfigGetPayload {
    keys: Option<Vec<String>>,
}

fn action_config_get(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: ConfigGetPayload = parse_payload(request)?;
    let filters = payload
        .keys
        .map(|keys| keys.into_iter().collect::<HashSet<String>>());

    let mut stmt = conn
        .prepare("SELECT config_key, config_value FROM system_config ORDER BY config_key")
        .map_err(|err| ActionError::db(format!("prepare config.get failed: {err}")))?;

    let rows = stmt
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|err| ActionError::db(format!("query config.get failed: {err}")))?;

    let mut items = serde_json::Map::new();
    for row in rows {
        let (key, value) =
            row.map_err(|err| ActionError::db(format!("read config row failed: {err}")))?;
        if let Some(filters) = &filters {
            if !filters.contains(&key) {
                continue;
            }
        }
        items.insert(key, Value::String(value));
    }

    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
struct ConfigSetPayload {
    items: HashMap<String, String>,
}

fn action_config_set(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: ConfigSetPayload = parse_payload(request)?;

    if payload.items.is_empty() {
        return Err(ActionError::validation(
            "payload.items cannot be empty",
            None,
        ));
    }

    let mut updated = 0usize;
    for (key, value) in payload.items {
        conn.execute(
            "
            INSERT INTO system_config(config_key, config_value, updated_at)
            VALUES (?1, ?2, datetime('now'))
            ON CONFLICT(config_key) DO UPDATE SET
                config_value = excluded.config_value,
                updated_at = datetime('now')
            ",
            params![key, value],
        )
        .map_err(|err| ActionError::db(format!("config.set failed: {err}")))?;
        updated += 1;
    }

    Ok(json!({ "updated_count": updated }))
}

fn query_apps(
    conn: &Connection,
    category_filter: Option<&str>,
    status_filter: Option<&str>,
) -> Result<Vec<AppView>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "
        SELECT
            a.id,
            a.name,
            a.version,
            a.category_id,
            c.name AS category_name,
            a.status,
            a.progress,
            a.icon,
            a.icon_color,
            a.exec_path,
            a.launch_args,
            a.description
        FROM app_registry a
        LEFT JOIN app_category c ON c.id = a.category_id
        WHERE (?1 IS NULL OR a.category_id = ?1 OR c.name = ?1)
          AND (?2 IS NULL OR a.status = ?2)
        ORDER BY a.name ASC
        ",
    )?;

    let rows = stmt.query_map(params![category_filter, status_filter], |row| {
        Ok(AppView {
            id: row.get(0)?,
            name: row.get(1)?,
            version: row.get(2)?,
            category_id: row.get(3)?,
            category: row.get(4)?,
            status: row.get(5)?,
            progress: row.get(6)?,
            icon: row.get(7)?,
            icon_color: row.get(8)?,
            exec_path: row.get(9)?,
            launch_args: row.get(10)?,
            description: row.get(11)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

fn query_app_by_id(conn: &Connection, app_id: &str) -> Result<Option<AppView>, rusqlite::Error> {
    conn.query_row(
        "
        SELECT
            a.id,
            a.name,
            a.version,
            a.category_id,
            c.name AS category_name,
            a.status,
            a.progress,
            a.icon,
            a.icon_color,
            a.exec_path,
            a.launch_args,
            a.description
        FROM app_registry a
        LEFT JOIN app_category c ON c.id = a.category_id
        WHERE a.id = ?1
        ",
        [app_id],
        |row| {
            Ok(AppView {
                id: row.get(0)?,
                name: row.get(1)?,
                version: row.get(2)?,
                category_id: row.get(3)?,
                category: row.get(4)?,
                status: row.get(5)?,
                progress: row.get(6)?,
                icon: row.get(7)?,
                icon_color: row.get(8)?,
                exec_path: row.get(9)?,
                launch_args: row.get(10)?,
                description: row.get(11)?,
            })
        },
    )
    .optional()
}

fn query_shelf_item_by_id(
    conn: &Connection,
    item_id: &str,
) -> Result<Option<ShelfView>, rusqlite::Error> {
    conn.query_row(
        "
        SELECT id, item_type, title, content, timestamp_ms, rotation, color
        FROM shelf_item
        WHERE id = ?1
        ",
        [item_id],
        |row| {
            Ok(ShelfView {
                id: row.get(0)?,
                item_type: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                timestamp: row.get(4)?,
                rotation: row.get(5)?,
                color: row.get(6)?,
            })
        },
    )
    .optional()
}

fn resolve_category_id(
    conn: &Connection,
    category_id: Option<String>,
    category_name: Option<String>,
) -> Result<Option<String>, ActionError> {
    if let Some(id) = category_id {
        return Ok(Some(id));
    }

    if let Some(name) = category_name {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }

        if let Some(existing) = conn
            .query_row(
                "SELECT id FROM app_category WHERE name = ?1",
                [trimmed],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|err| ActionError::db(format!("query category failed: {err}")))?
        {
            return Ok(Some(existing));
        }

        let slug = slugify(trimmed);
        let category_id = if slug.is_empty() {
            format!("cat_{}", now_millis())
        } else {
            format!("cat_{slug}")
        };
        let next_sort: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(sort_order), 0) + 10 FROM app_category",
                [],
                |row| row.get(0),
            )
            .map_err(|err| ActionError::db(format!("query category sort failed: {err}")))?;

        conn.execute(
            "
            INSERT INTO app_category(id, name, sort_order)
            VALUES (?1, ?2, ?3)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                updated_at = datetime('now')
            ",
            params![category_id, trimmed, next_sort],
        )
        .map_err(|err| ActionError::db(format!("upsert category failed: {err}")))?;

        return Ok(Some(category_id));
    }

    Ok(None)
}

fn slugify(value: &str) -> String {
    let mut normalized = String::new();
    for ch in value.chars() {
        if ch.is_ascii_alphanumeric() {
            normalized.push(ch.to_ascii_lowercase());
        } else if (ch.is_whitespace() || ch == '-' || ch == '_') && !normalized.ends_with('_') {
            normalized.push('_');
        }
    }

    normalized.trim_matches('_').to_string()
}

fn next_id(prefix: &str) -> String {
    format!("{prefix}_{}", now_millis())
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock before unix epoch")
        .as_millis() as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    use crate::{migration, protocol::EnvelopeMeta};

    #[test]
    fn dispatch_app_list_returns_seed_data() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let request = make_request("app.list", json!({}));
        let response = handle_request(&request, &db_path);

        assert!(response.error.is_none());
        let data = response.data.expect("response data");
        let items = data
            .get("items")
            .and_then(Value::as_array)
            .expect("items array");
        assert!(items.len() >= 6);
    }

    #[test]
    fn dispatch_config_set_then_get() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let set_request = make_request(
            "config.set",
            json!({
                "items": {
                    "UI_THEME": "dark"
                }
            }),
        );
        let set_response = handle_request(&set_request, &db_path);
        assert!(set_response.error.is_none());

        let get_request = make_request(
            "config.get",
            json!({
                "keys": ["UI_THEME"]
            }),
        );
        let get_response = handle_request(&get_request, &db_path);
        assert!(get_response.error.is_none());
        let data = get_response.data.expect("response data");
        let theme = data
            .get("items")
            .and_then(Value::as_object)
            .and_then(|items| items.get("UI_THEME"))
            .and_then(Value::as_str)
            .expect("UI_THEME config value");
        assert_eq!(theme, "dark");
    }

    #[test]
    fn dispatch_unknown_action_returns_error_code() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let request = make_request("toolbox.unknown", json!({}));
        let response = handle_request(&request, &db_path);

        let error = response.error.expect("expected error");
        assert_eq!(error.code, "PM-CORE-002");
    }

    #[test]
    fn dispatch_file_list_reads_directory_entries() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let files_root = workspace.path().join("files-root");
        fs::create_dir_all(files_root.join("DesignDocs")).expect("create folder");
        fs::write(files_root.join("readme.txt"), "hello").expect("create text file");
        fs::write(files_root.join("archive.zip"), [0_u8, 1_u8]).expect("create archive file");

        let request = make_request(
            "file.list",
            json!({
                "path": files_root.to_string_lossy()
            }),
        );

        let response = handle_request(&request, &db_path);
        assert!(response.error.is_none(), "response error: {:?}", response.error);
        let data = response.data.expect("response data");
        let items = data
            .get("items")
            .and_then(Value::as_array)
            .expect("items array");

        assert!(items.len() >= 3, "expected at least 3 entries");
        assert!(
            items.iter().any(|item| item
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|name| name == "readme.txt")),
            "readme.txt should exist in listed items"
        );
    }

    fn make_request(action: &str, payload: Value) -> RequestEnvelope {
        RequestEnvelope {
            meta: EnvelopeMeta {
                request_id: "req-test-001".to_string(),
                timestamp: "2026-02-07T00:00:00Z".to_string(),
                schema_version: "1.0.0".to_string(),
                auth_mode: Some("OFF".to_string()),
            },
            action: action.to_string(),
            payload,
            context: None,
        }
    }
}
