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

    if let Err(err) = ensure_storage_directory_defaults(&conn) {
        return failure(request, err.code, err.message, err.details, err.retryable);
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
        "app.reorder" => action_app_reorder(request, conn),
        "shelf.list" => action_shelf_list(request, conn),
        "shelf.upsert" => action_shelf_upsert(request, conn),
        "shelf.delete" => action_shelf_delete(request, conn),
        "shelf.clear" => action_shelf_clear(conn),
        "shelf.stats" => action_shelf_stats(conn),
        "file.list" => action_file_list(request, conn),
        "file.preview" => action_file_preview(request),
        "file.reorder" => action_file_reorder(request, conn),
        "file.transfer" => action_file_transfer(request, conn),
        "file.delete" => action_file_delete(request, conn),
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
    sort_order: Option<i64>,
    created_at: String,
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
    let mut apps = query_apps(conn, payload.category.as_deref(), payload.status.as_deref())
        .map_err(|err| ActionError::db(format!("query app list failed: {err}")))?;
    let apps_root_key = resolve_configured_apps_root_key(conn)?;
    let order_ids = read_app_order_ids_for_root(conn, &apps_root_key)
        .map_err(|err| ActionError::db(format!("query app order failed: {err}")))?;
    apply_app_order(&mut apps, &order_ids);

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

    let apps_root_key = resolve_configured_apps_root_key(conn)?;
    ensure_app_order_contains(conn, &apps_root_key, &app_id)
        .map_err(|err| ActionError::db(format!("sync app order after upsert failed: {err}")))?;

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

    if deleted > 0 {
        remove_app_from_order(conn, &payload.id)
            .map_err(|err| ActionError::db(format!("sync app order after delete failed: {err}")))?;
    }

    Ok(json!({ "id": payload.id, "deleted": deleted > 0 }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AppReorderPayload {
    ids: Vec<String>,
}

fn action_app_reorder(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: AppReorderPayload = parse_payload(request)?;
    if payload.ids.is_empty() {
        return Err(ActionError::validation("payload.ids cannot be empty", None));
    }

    let mut sanitized = Vec::new();
    let mut seen = HashSet::new();
    for id in payload.ids {
        let trimmed = id.trim();
        if trimmed.is_empty() {
            continue;
        }
        if seen.insert(trimmed.to_string()) {
            sanitized.push(trimmed.to_string());
        }
    }

    if sanitized.is_empty() {
        return Err(ActionError::validation("payload.ids cannot be empty", None));
    }

    let mut all_ids_stmt = conn
        .prepare("SELECT id FROM app_registry ORDER BY name ASC")
        .map_err(|err| ActionError::db(format!("prepare app ids failed: {err}")))?;
    let all_ids_rows = all_ids_stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|err| ActionError::db(format!("query app ids failed: {err}")))?;

    let mut all_ids = Vec::new();
    for row in all_ids_rows {
        all_ids.push(row.map_err(|err| ActionError::db(format!("read app id row failed: {err}")))?);
    }

    if all_ids.is_empty() {
        return Ok(json!({ "updated_count": 0 }));
    }

    let all_id_set: HashSet<String> = all_ids.iter().cloned().collect();
    let mut final_order: Vec<String> = sanitized
        .into_iter()
        .filter(|id| all_id_set.contains(id))
        .collect();
    let known: HashSet<String> = final_order.iter().cloned().collect();
    for id in all_ids {
        if !known.contains(&id) {
            final_order.push(id);
        }
    }

    let apps_root_key = resolve_configured_apps_root_key(conn)?;
    write_app_order_ids_for_root(conn, &apps_root_key, &final_order)
        .map_err(|err| ActionError::db(format!("persist app order failed: {err}")))?;

    Ok(json!({ "updated_count": final_order.len() }))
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
    #[serde(skip_serializing_if = "Option::is_none")]
    bytes: Option<i64>,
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
            let mut view = ShelfView {
                id: row.get(0)?,
                item_type: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                timestamp: row.get(4)?,
                rotation: row.get(5)?,
                color: row.get(6)?,
                bytes: None,
            };
            view.bytes = resolve_shelf_item_size_bytes(&view);
            Ok(view)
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

fn action_shelf_stats(conn: &Connection) -> ActionResult {
    let total_items: i64 = conn
        .query_row("SELECT COUNT(1) FROM shelf_item", [], |row| row.get(0))
        .map_err(|err| ActionError::db(format!("query shelf total count failed: {err}")))?;

    let mut stmt = conn
        .prepare("SELECT content FROM shelf_item WHERE item_type = 'file'")
        .map_err(|err| ActionError::db(format!("prepare shelf file stats failed: {err}")))?;

    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|err| ActionError::db(format!("query shelf file stats failed: {err}")))?;

    let mut file_items = 0_i64;
    let mut total_file_bytes = 0_i64;
    for row in rows {
        let path =
            row.map_err(|err| ActionError::db(format!("read shelf file stat row failed: {err}")))?;
        file_items += 1;
        if let Ok(metadata) = fs::metadata(path.trim()) {
            let bytes = metadata.len();
            if bytes > i64::MAX as u64 {
                total_file_bytes = i64::MAX;
            } else {
                total_file_bytes = total_file_bytes.saturating_add(bytes as i64);
            }
        }
    }

    Ok(json!({
        "total_items": total_items,
        "file_items": file_items,
        "total_file_bytes": total_file_bytes
    }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FileListPayload {
    path: Option<String>,
    query: Option<String>,
    recursive: Option<bool>,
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
    date_created: String,
    date_modified: String,
    item_count: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    relative_path: Option<String>,
}

fn action_file_list(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: FileListPayload = parse_payload(request)?;
    let files_root = resolve_configured_files_root(conn)?;
    let current_path = resolve_file_current_path(payload.path, &files_root)?;

    if !current_path.exists() {
        return Ok(json!({
            "root_path": files_root.to_string_lossy(),
            "current_path": current_path.to_string_lossy(),
            "items": []
        }));
    }

    if !current_path.is_dir() {
        return Err(ActionError::validation(
            "payload.path must be a directory",
            Some(json!({
                "path": current_path.to_string_lossy()
            })),
        ));
    }

    let include_hidden = payload.include_hidden.unwrap_or(false);
    let limit = payload.limit.unwrap_or(500).max(1);
    let query = payload.query.and_then(|value| {
        let trimmed = value.trim().to_lowercase();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    });
    let recursive_search = payload.recursive.unwrap_or(false) && query.is_some();

    let mut items = if recursive_search {
        collect_file_items_recursive(&current_path, include_hidden, query.as_deref(), limit)?
    } else {
        collect_file_items_direct(&current_path, include_hidden, query.as_deref())?
    };

    if recursive_search {
        items.sort_by(|left, right| {
            left.name
                .to_lowercase()
                .cmp(&right.name.to_lowercase())
                .then_with(|| {
                    left.relative_path
                        .as_deref()
                        .unwrap_or_default()
                        .cmp(right.relative_path.as_deref().unwrap_or_default())
                })
        });
    } else if query.is_none() {
        let current_path_key = normalize_path_key(&current_path);
        let file_order_ids = read_file_order_ids_for_path(conn, &current_path_key)
            .map_err(|err| ActionError::db(format!("query file order failed: {err}")))?;

        if file_order_ids.is_empty() {
            items.sort_by(|left, right| {
                let left_is_folder = left.item_type == "folder";
                let right_is_folder = right.item_type == "folder";

                right_is_folder
                    .cmp(&left_is_folder)
                    .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
            });
        } else {
            apply_file_order(&mut items, &file_order_ids);
        }
    } else {
        items.sort_by(|left, right| {
            let left_is_folder = left.item_type == "folder";
            let right_is_folder = right.item_type == "folder";

            right_is_folder
                .cmp(&left_is_folder)
                .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
        });
    }

    if items.len() > limit {
        items.truncate(limit);
    }

    Ok(json!({
        "root_path": files_root.to_string_lossy(),
        "current_path": current_path.to_string_lossy(),
        "items": items
    }))
}

fn collect_file_items_direct(
    current_path: &Path,
    include_hidden: bool,
    query: Option<&str>,
) -> Result<Vec<FileView>, ActionError> {
    let mut items = Vec::new();
    let entries = fs::read_dir(current_path).map_err(|err| {
        ActionError::io(
            format!("failed to read directory: {err}"),
            Some(json!({ "path": current_path.to_string_lossy() })),
        )
    })?;

    for entry in entries {
        let entry = entry.map_err(|err| {
            ActionError::io(
                format!("failed to read directory entry: {err}"),
                Some(json!({ "path": current_path.to_string_lossy() })),
            )
        })?;

        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if !include_hidden && name.starts_with('.') {
            continue;
        }

        if let Some(query) = query {
            if !name.to_lowercase().contains(query) {
                continue;
            }
        }

        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };

        items.push(create_file_view(path, name, metadata, None));
    }

    Ok(items)
}

fn collect_file_items_recursive(
    current_path: &Path,
    include_hidden: bool,
    query: Option<&str>,
    limit: usize,
) -> Result<Vec<FileView>, ActionError> {
    let mut items = Vec::new();
    let mut pending = vec![current_path.to_path_buf()];

    while let Some(dir) = pending.pop() {
        let entries = fs::read_dir(&dir).map_err(|err| {
            ActionError::io(
                format!("failed to read directory: {err}"),
                Some(json!({ "path": dir.to_string_lossy() })),
            )
        })?;

        for entry in entries {
            let entry = entry.map_err(|err| {
                ActionError::io(
                    format!("failed to read directory entry: {err}"),
                    Some(json!({ "path": dir.to_string_lossy() })),
                )
            })?;

            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();

            if !include_hidden && name.starts_with('.') {
                continue;
            }

            let metadata = match entry.metadata() {
                Ok(metadata) => metadata,
                Err(_) => continue,
            };

            if metadata.is_dir() {
                pending.push(path.clone());
            }

            if let Some(query) = query {
                if !name.to_lowercase().contains(query) {
                    continue;
                }
            }

            let relative_path = relative_path_from_base(&path, current_path);
            items.push(create_file_view(path, name, metadata, relative_path));

            if items.len() >= limit {
                return Ok(items);
            }
        }
    }

    Ok(items)
}

fn create_file_view(
    path: PathBuf,
    name: String,
    metadata: fs::Metadata,
    relative_path: Option<String>,
) -> FileView {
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
    let date_created = metadata
        .created()
        .ok()
        .map(format_system_time)
        .unwrap_or_else(|| date_modified.clone());

    FileView {
        id: path.to_string_lossy().to_string(),
        name,
        item_type: file_type,
        size,
        date_created,
        date_modified,
        item_count,
        relative_path,
    }
}

fn relative_path_from_base(path: &Path, base: &Path) -> Option<String> {
    let relative = path.strip_prefix(base).ok()?;
    let text = relative.to_string_lossy().replace('\\', "/");
    if text.is_empty() {
        return None;
    }
    Some(text)
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FilePreviewPayload {
    path: Option<String>,
    max_bytes: Option<usize>,
}

fn action_file_preview(request: &RequestEnvelope) -> ActionResult {
    let payload: FilePreviewPayload = parse_payload(request)?;
    let raw_path = payload.path.unwrap_or_default();
    let path_text = raw_path.trim();

    if path_text.is_empty() {
        return Err(ActionError::validation(
            "payload.path is required",
            Some(json!({ "path": raw_path })),
        ));
    }

    let path = PathBuf::from(path_text);
    let path_display = path.to_string_lossy().to_string();

    if !path.exists() {
        return Ok(json!({
            "kind": "unsupported",
            "path": path_display,
            "reason": "file not found"
        }));
    }

    if path.is_dir() {
        return Ok(json!({
            "kind": "unsupported",
            "path": path_display,
            "reason": "folder preview is not supported"
        }));
    }

    let inferred_type = infer_file_type(&path);
    match inferred_type {
        "image" => Ok(json!({
            "kind": "image",
            "path": path_display,
            "mime": infer_mime_type(&path).unwrap_or("image/*")
        })),
        "pdf" => Ok(json!({
            "kind": "pdf",
            "path": path_display,
            "mime": "application/pdf"
        })),
        "media" => Ok(json!({
            "kind": "media",
            "path": path_display,
            "mime": infer_mime_type(&path).unwrap_or("application/octet-stream")
        })),
        "archive" => Ok(json!({
            "kind": "unsupported",
            "path": path_display,
            "reason": "archive preview is not supported"
        })),
        _ => {
            let bytes = fs::read(&path).map_err(|err| {
                ActionError::io(
                    format!("failed to read file preview: {err}"),
                    Some(json!({ "path": path_display })),
                )
            })?;

            if !is_probably_text(&bytes) {
                return Ok(json!({
                    "kind": "unsupported",
                    "path": path_display,
                    "reason": "binary file preview is not supported"
                }));
            }

            let max_bytes = payload.max_bytes.unwrap_or(200_000).clamp(1, 1_000_000);
            let preview_end = bytes.len().min(max_bytes);
            let preview_text = String::from_utf8_lossy(&bytes[..preview_end]).to_string();
            let truncated = preview_end < bytes.len();

            Ok(json!({
                "kind": "text",
                "path": path_display,
                "mime": infer_mime_type(&path).unwrap_or("text/plain"),
                "text": preview_text,
                "truncated": truncated
            }))
        }
    }
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FileReorderPayload {
    path: Option<String>,
    ids: Vec<String>,
}

fn action_file_reorder(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: FileReorderPayload = parse_payload(request)?;
    if payload.ids.is_empty() {
        return Err(ActionError::validation("payload.ids cannot be empty", None));
    }

    let files_root = resolve_configured_files_root(conn)?;
    let current_path = resolve_file_current_path(payload.path, &files_root)?;
    if !current_path.exists() || !current_path.is_dir() {
        return Err(ActionError::validation(
            "payload.path must be an existing directory",
            Some(json!({
                "path": current_path.to_string_lossy()
            })),
        ));
    }

    let mut entries: Vec<(String, String, bool)> = Vec::new();
    let mut entry_paths = HashSet::new();
    for entry in fs::read_dir(&current_path).map_err(|err| {
        ActionError::io(
            format!("failed to read directory for reorder: {err}"),
            Some(json!({ "path": current_path.to_string_lossy() })),
        )
    })? {
        let entry = entry.map_err(|err| {
            ActionError::io(
                format!("failed to read directory entry for reorder: {err}"),
                Some(json!({ "path": current_path.to_string_lossy() })),
            )
        })?;
        let path = entry.path();
        let path_text = path.to_string_lossy().to_string();
        let file_name = entry.file_name().to_string_lossy().to_string();
        let is_dir = entry
            .metadata()
            .map(|metadata| metadata.is_dir())
            .unwrap_or(false);
        entry_paths.insert(path_text.clone());
        entries.push((path_text, file_name, is_dir));
    }

    if entries.is_empty() {
        return Ok(json!({ "updated_count": 0 }));
    }

    let mut sanitized = Vec::new();
    let mut seen = HashSet::new();
    for id in payload.ids {
        let trimmed = id.trim();
        if trimmed.is_empty() {
            continue;
        }
        if entry_paths.contains(trimmed) && seen.insert(trimmed.to_string()) {
            sanitized.push(trimmed.to_string());
        }
    }

    entries.sort_by(|left, right| {
        right
            .2
            .cmp(&left.2)
            .then_with(|| left.1.to_lowercase().cmp(&right.1.to_lowercase()))
    });

    for (path_text, _, _) in entries {
        if seen.insert(path_text.clone()) {
            sanitized.push(path_text);
        }
    }

    let current_path_key = normalize_path_key(&current_path);
    write_file_order_ids_for_path(conn, &current_path_key, &sanitized)
        .map_err(|err| ActionError::db(format!("persist file order failed: {err}")))?;

    Ok(json!({ "updated_count": sanitized.len() }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FileTransferPayload {
    mode: Option<String>,
    paths: Vec<String>,
    target_path: Option<String>,
}

fn action_file_transfer(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: FileTransferPayload = parse_payload(request)?;
    let files_root = resolve_configured_files_root(conn)?;
    let target_path = resolve_file_current_path(payload.target_path, &files_root)?;

    if !target_path.exists() {
        fs::create_dir_all(&target_path).map_err(|err| {
            ActionError::io(
                format!("failed to create payload.targetPath: {err}"),
                Some(json!({ "targetPath": target_path.to_string_lossy() })),
            )
        })?;
    }

    if !target_path.is_dir() {
        return Err(ActionError::validation(
            "payload.targetPath must be a directory",
            Some(json!({ "targetPath": target_path.to_string_lossy() })),
        ));
    }

    let mode = payload
        .mode
        .unwrap_or_else(|| "copy".to_string())
        .to_lowercase();
    if mode != "copy" && mode != "move" {
        return Err(ActionError::validation(
            "payload.mode must be copy or move",
            Some(json!({ "mode": mode })),
        ));
    }

    let source_paths = sanitize_file_paths(payload.paths, &files_root)?;
    let mut updated_count = 0usize;

    for source_path in source_paths {
        if !source_path.exists() {
            continue;
        }

        if normalize_path_for_scope(&source_path) == normalize_path_for_scope(&files_root) {
            return Err(ActionError::validation(
                "cannot transfer PATH_FILES_ROOT itself",
                Some(json!({ "path": source_path.to_string_lossy() })),
            ));
        }

        if source_path.is_dir() && is_path_within_root(&target_path, &source_path) {
            return Err(ActionError::validation(
                "payload.targetPath cannot be inside source directory",
                Some(json!({
                    "path": source_path.to_string_lossy(),
                    "targetPath": target_path.to_string_lossy()
                })),
            ));
        }

        let parent = source_path.parent().map(normalize_path_key);
        let source_name = source_path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| "item".to_string());

        let destination_path = if mode == "move" {
            let source_parent = source_path.parent().map(normalize_path_for_scope);
            if source_parent == Some(normalize_path_for_scope(&target_path)) {
                source_path.clone()
            } else {
                build_unique_destination_path(&target_path, &source_name)
            }
        } else {
            build_unique_destination_path(&target_path, &source_name)
        };

        if mode == "move" && destination_path == source_path {
            continue;
        }

        if mode == "move" {
            move_path_with_fallback(&source_path, &destination_path)?;
        } else {
            copy_path_recursive(&source_path, &destination_path)?;
        }

        if let Some(parent_key) = parent.as_deref() {
            remove_path_from_file_order(conn, parent_key, &source_path).map_err(|err| {
                ActionError::db(format!("update source file order failed: {err}"))
            })?;
        }

        let target_key = normalize_path_key(&target_path);
        append_path_to_file_order(conn, &target_key, &destination_path)
            .map_err(|err| ActionError::db(format!("update target file order failed: {err}")))?;

        updated_count = updated_count.saturating_add(1);
    }

    Ok(json!({ "updated_count": updated_count }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FileDeletePayload {
    paths: Vec<String>,
}

fn action_file_delete(request: &RequestEnvelope, conn: &Connection) -> ActionResult {
    let payload: FileDeletePayload = parse_payload(request)?;
    let files_root = resolve_configured_files_root(conn)?;
    let paths = sanitize_file_paths(payload.paths, &files_root)?;
    let mut updated_count = 0usize;

    for path in paths {
        if !path.exists() {
            continue;
        }

        if normalize_path_for_scope(&path) == normalize_path_for_scope(&files_root) {
            return Err(ActionError::validation(
                "cannot delete PATH_FILES_ROOT itself",
                Some(json!({ "path": path.to_string_lossy() })),
            ));
        }

        delete_path(&path).map_err(|err| {
            ActionError::io(
                format!("failed to delete path: {err}"),
                Some(json!({ "path": path.to_string_lossy() })),
            )
        })?;

        if let Some(parent) = path.parent() {
            let parent_key = normalize_path_key(parent);
            remove_path_from_file_order(conn, &parent_key, &path)
                .map_err(|err| ActionError::db(format!("update file order failed: {err}")))?;
        }

        updated_count = updated_count.saturating_add(1);
    }

    Ok(json!({ "updated_count": updated_count }))
}

fn resolve_configured_files_root(conn: &Connection) -> Result<PathBuf, ActionError> {
    if let Some(path) = read_config_value(conn, "PATH_FILES_ROOT")
        .map_err(|err| ActionError::db(format!("query PATH_FILES_ROOT failed: {err}")))?
    {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            let candidate = PathBuf::from(trimmed);
            if candidate.is_dir() {
                return Ok(candidate);
            }
            if !candidate.exists() && fs::create_dir_all(&candidate).is_ok() {
                return Ok(candidate);
            }
        }
    }

    let fallback = resolve_portable_base_dir()
        .map_err(|err| ActionError::io(format!("resolve portable base dir failed: {err}"), None))?
        .join("PortableData")
        .join("Files");
    fs::create_dir_all(&fallback).map_err(|err| {
        ActionError::io(
            format!("create fallback PATH_FILES_ROOT failed: {err}"),
            Some(json!({ "path": fallback.to_string_lossy() })),
        )
    })?;
    Ok(fallback)
}

fn resolve_file_current_path(
    requested_path: Option<String>,
    files_root: &Path,
) -> Result<PathBuf, ActionError> {
    let current = match requested_path {
        Some(path) => {
            let trimmed = path.trim();
            if trimmed.is_empty() {
                return Err(ActionError::validation(
                    "payload.path cannot be empty",
                    Some(json!({ "path": path })),
                ));
            }
            PathBuf::from(trimmed)
        }
        None => files_root.to_path_buf(),
    };

    if !is_path_within_root(&current, files_root) {
        return Err(ActionError::validation(
            "payload.path must stay within PATH_FILES_ROOT",
            Some(json!({
                "path": current.to_string_lossy(),
                "rootPath": files_root.to_string_lossy()
            })),
        ));
    }

    Ok(current)
}

fn sanitize_file_paths(paths: Vec<String>, files_root: &Path) -> Result<Vec<PathBuf>, ActionError> {
    let mut sanitized = Vec::new();
    let mut seen = HashSet::new();

    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }

        let candidate = PathBuf::from(trimmed);
        if !is_path_within_root(&candidate, files_root) {
            return Err(ActionError::validation(
                "payload.paths must stay within PATH_FILES_ROOT",
                Some(json!({
                    "path": candidate.to_string_lossy(),
                    "rootPath": files_root.to_string_lossy()
                })),
            ));
        }

        let normalized_key = normalize_path_key(&candidate);
        if seen.insert(normalized_key) {
            sanitized.push(candidate);
        }
    }

    if sanitized.is_empty() {
        return Err(ActionError::validation(
            "payload.paths cannot be empty",
            None,
        ));
    }

    Ok(sanitized)
}

fn build_unique_destination_path(target_dir: &Path, source_name: &str) -> PathBuf {
    let base = target_dir.join(source_name);
    if !base.exists() {
        return base;
    }

    let source_path = Path::new(source_name);
    let stem = source_path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| source_name.to_string());
    let extension = source_path
        .extension()
        .map(|value| value.to_string_lossy().to_string());

    let mut index = 1usize;
    loop {
        let suffix = if index == 1 {
            " - Copy".to_string()
        } else {
            format!(" - Copy ({index})")
        };
        let file_name = match extension.as_deref() {
            Some(ext) if !ext.is_empty() => format!("{stem}{suffix}.{ext}"),
            _ => format!("{stem}{suffix}"),
        };
        let candidate = target_dir.join(file_name);
        if !candidate.exists() {
            return candidate;
        }
        index = index.saturating_add(1);
    }
}

fn copy_path_recursive(source: &Path, destination: &Path) -> Result<(), ActionError> {
    if source.is_dir() {
        fs::create_dir_all(destination).map_err(|err| {
            ActionError::io(
                format!("failed to create directory while copying: {err}"),
                Some(json!({
                    "source": source.to_string_lossy(),
                    "destination": destination.to_string_lossy()
                })),
            )
        })?;

        for entry in fs::read_dir(source).map_err(|err| {
            ActionError::io(
                format!("failed to read source directory while copying: {err}"),
                Some(json!({ "path": source.to_string_lossy() })),
            )
        })? {
            let entry = entry.map_err(|err| {
                ActionError::io(
                    format!("failed to read source entry while copying: {err}"),
                    Some(json!({ "path": source.to_string_lossy() })),
                )
            })?;
            let child_source = entry.path();
            let child_destination = destination.join(entry.file_name());
            copy_path_recursive(&child_source, &child_destination)?;
        }
        Ok(())
    } else {
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent).map_err(|err| {
                ActionError::io(
                    format!("failed to create destination parent: {err}"),
                    Some(json!({ "path": parent.to_string_lossy() })),
                )
            })?;
        }
        fs::copy(source, destination).map_err(|err| {
            ActionError::io(
                format!("failed to copy file: {err}"),
                Some(json!({
                    "source": source.to_string_lossy(),
                    "destination": destination.to_string_lossy()
                })),
            )
        })?;
        Ok(())
    }
}

fn delete_path(path: &Path) -> Result<(), std::io::Error> {
    if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

fn move_path_with_fallback(source: &Path, destination: &Path) -> Result<(), ActionError> {
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|err| {
            ActionError::io(
                format!("failed to create destination parent: {err}"),
                Some(json!({ "path": parent.to_string_lossy() })),
            )
        })?;
    }

    match fs::rename(source, destination) {
        Ok(()) => Ok(()),
        Err(_) => {
            copy_path_recursive(source, destination)?;
            delete_path(source).map_err(|err| {
                ActionError::io(
                    format!("failed to remove source after transfer: {err}"),
                    Some(json!({ "path": source.to_string_lossy() })),
                )
            })
        }
    }
}

fn is_path_within_root(path: &Path, root: &Path) -> bool {
    let normalized_root = normalize_path_for_scope(root);
    let normalized_path = normalize_path_for_scope(path);
    normalized_path.starts_with(&normalized_root)
}

fn normalize_path_for_scope(path: &Path) -> PathBuf {
    let candidate = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    normalize_lexically(candidate)
}

fn normalize_lexically(path: PathBuf) -> PathBuf {
    use std::path::Component;

    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                let _ = normalized.pop();
            }
            other => normalized.push(other.as_os_str()),
        }
    }
    normalized
}

fn resolve_shelf_item_size_bytes(item: &ShelfView) -> Option<i64> {
    if item.item_type != "file" {
        return None;
    }

    let trimmed = item.content.trim();
    if trimmed.is_empty() {
        return None;
    }

    let metadata = fs::metadata(trimmed).ok()?;
    let bytes = metadata.len();
    if bytes > i64::MAX as u64 {
        return Some(i64::MAX);
    }
    Some(bytes as i64)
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
        Some(
            "mp4"
            | "mkv"
            | "avi"
            | "mov"
            | "wmv"
            | "webm"
            | "flv"
            | "mp3"
            | "wav"
            | "flac"
            | "ogg"
            | "aac"
            | "m4a",
        ) => "media",
        _ => "text",
    }
}

fn infer_mime_type(path: &Path) -> Option<&'static str> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase());

    match extension.as_deref() {
        Some("txt" | "md" | "json" | "log" | "csv" | "toml" | "yaml" | "yml") => Some("text/plain"),
        Some("rs") => Some("text/rust"),
        Some("ts") => Some("text/typescript"),
        Some("tsx") => Some("text/tsx"),
        Some("js") => Some("text/javascript"),
        Some("jsx") => Some("text/jsx"),
        Some("html") => Some("text/html"),
        Some("css") => Some("text/css"),
        Some("png") => Some("image/png"),
        Some("jpg" | "jpeg") => Some("image/jpeg"),
        Some("gif") => Some("image/gif"),
        Some("bmp") => Some("image/bmp"),
        Some("webp") => Some("image/webp"),
        Some("svg") => Some("image/svg+xml"),
        Some("pdf") => Some("application/pdf"),
        Some("mp4") => Some("video/mp4"),
        Some("mkv") => Some("video/x-matroska"),
        Some("avi") => Some("video/x-msvideo"),
        Some("mov") => Some("video/quicktime"),
        Some("wmv") => Some("video/x-ms-wmv"),
        Some("webm") => Some("video/webm"),
        Some("flv") => Some("video/x-flv"),
        Some("mp3") => Some("audio/mpeg"),
        Some("wav") => Some("audio/wav"),
        Some("flac") => Some("audio/flac"),
        Some("ogg") => Some("audio/ogg"),
        Some("aac") => Some("audio/aac"),
        Some("m4a") => Some("audio/mp4"),
        _ => None,
    }
}

fn is_probably_text(bytes: &[u8]) -> bool {
    !bytes.iter().take(1024).any(|value| *value == 0)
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
    datetime.format("%Y-%m-%d %H:%M:%S").to_string()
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
        if matches!(
            key.as_str(),
            "PATH_FILES_ROOT" | "PATH_APPS_ROOT" | "PATH_SHELF_ROOT"
        ) {
            ensure_directory_config_value(&key, &value)?;
        }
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

const LEGACY_APP_ORDER_CONFIG_KEY: &str = "APP_ORDER_IDS";
const APP_ORDER_MAP_CONFIG_KEY: &str = "APP_ORDER_MAP_JSON";
const FILE_ORDER_MAP_CONFIG_KEY: &str = "FILE_ORDER_MAP_JSON";
const LEGACY_DEFAULT_FILES_ROOT: &str = "D:/PortableData/Files";
const LEGACY_DEFAULT_APPS_ROOT: &str = "D:/PortableData/Apps";
const LEGACY_DEFAULT_SHELF_ROOT: &str = "D:/PortableData/Shelf";

fn ensure_storage_directory_defaults(conn: &Connection) -> Result<(), ActionError> {
    let base_dir = resolve_portable_base_dir().map_err(|err| {
        ActionError::io(
            format!("resolve portable base dir failed: {err}"),
            None,
        )
    })?;

    let default_files_root = base_dir.join("PortableData").join("Files");
    let default_apps_root = base_dir.join("PortableData").join("Apps");
    let default_shelf_root = base_dir.join("PortableData").join("Shelf");

    apply_storage_default(conn, "PATH_FILES_ROOT", &default_files_root, LEGACY_DEFAULT_FILES_ROOT)?;
    apply_storage_default(conn, "PATH_APPS_ROOT", &default_apps_root, LEGACY_DEFAULT_APPS_ROOT)?;
    apply_storage_default(conn, "PATH_SHELF_ROOT", &default_shelf_root, LEGACY_DEFAULT_SHELF_ROOT)?;
    Ok(())
}

fn apply_storage_default(
    conn: &Connection,
    key: &str,
    fallback_path: &Path,
    legacy_default: &str,
) -> Result<(), ActionError> {
    let existing =
        read_config_value(conn, key).map_err(|err| ActionError::db(format!("query {key} failed: {err}")))?;

    let mut chosen = existing
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| fallback_path.to_path_buf());

    let chosen_normalized = normalize_path_text(chosen.to_string_lossy().as_ref());
    let legacy_normalized = normalize_path_text(legacy_default);
    if chosen_normalized == legacy_normalized {
        chosen = fallback_path.to_path_buf();
    }

    fs::create_dir_all(&chosen).map_err(|err| {
        ActionError::io(
            format!("failed to create storage directory for {key}: {err}"),
            Some(json!({
                "key": key,
                "path": chosen.to_string_lossy()
            })),
        )
    })?;

    let desired = normalize_path_text(chosen.to_string_lossy().as_ref());
    if existing
        .as_deref()
        .map(normalize_path_text)
        .unwrap_or_default()
        != desired
    {
        write_config_value(conn, key, &desired)
            .map_err(|err| ActionError::db(format!("write {key} failed: {err}")))?;
    }

    Ok(())
}

fn resolve_portable_base_dir() -> Result<PathBuf, std::io::Error> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            return Ok(parent.to_path_buf());
        }
    }
    std::env::current_dir()
}

fn ensure_directory_config_value(key: &str, value: &str) -> Result<(), ActionError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(ActionError::validation(
            format!("{key} cannot be empty"),
            Some(json!({ "key": key })),
        ));
    }

    fs::create_dir_all(trimmed).map_err(|err| {
        ActionError::io(
            format!("failed to create directory for {key}: {err}"),
            Some(json!({
                "key": key,
                "path": trimmed
            })),
        )
    })?;

    Ok(())
}

fn read_config_value(conn: &Connection, key: &str) -> Result<Option<String>, rusqlite::Error> {
    conn.query_row(
        "SELECT config_value FROM system_config WHERE config_key = ?1",
        [key],
        |row| row.get(0),
    )
    .optional()
}

fn write_config_value(conn: &Connection, key: &str, value: &str) -> Result<usize, rusqlite::Error> {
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
}

fn normalize_path_key(path: &Path) -> String {
    normalize_path_text(path.to_string_lossy().as_ref())
}

fn normalize_path_text(path: &str) -> String {
    let normalized = path.replace('\\', "/");
    let trimmed = normalized.trim();
    let without_trailing = trimmed.trim_end_matches('/');
    if without_trailing.is_empty() {
        "/".to_string()
    } else {
        without_trailing.to_string()
    }
}

fn resolve_configured_apps_root_key(conn: &Connection) -> Result<String, ActionError> {
    if let Some(path) = read_config_value(conn, "PATH_APPS_ROOT")
        .map_err(|err| ActionError::db(format!("query PATH_APPS_ROOT failed: {err}")))?
    {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            return Ok(normalize_path_text(trimmed));
        }
    }

    let fallback = resolve_portable_base_dir()
        .map_err(|err| ActionError::io(format!("resolve portable base dir failed: {err}"), None))?
        .join("PortableData")
        .join("Apps");
    fs::create_dir_all(&fallback).map_err(|err| {
        ActionError::io(
            format!("create fallback PATH_APPS_ROOT failed: {err}"),
            Some(json!({ "path": fallback.to_string_lossy() })),
        )
    })?;
    Ok(normalize_path_key(&fallback))
}

fn sanitize_ids<I, S>(ids: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut deduped = Vec::new();
    let mut seen = HashSet::new();
    for id in ids {
        let trimmed = id.as_ref().trim();
        if trimmed.is_empty() {
            continue;
        }
        if seen.insert(trimmed.to_string()) {
            deduped.push(trimmed.to_string());
        }
    }
    deduped
}

fn read_order_map(
    conn: &Connection,
    config_key: &str,
) -> Result<HashMap<String, Vec<String>>, rusqlite::Error> {
    let Some(raw) = read_config_value(conn, config_key)? else {
        return Ok(HashMap::new());
    };

    let parsed = serde_json::from_str::<HashMap<String, Vec<String>>>(&raw).unwrap_or_default();
    let mut sanitized = HashMap::new();
    for (key, ids) in parsed {
        let normalized_key = normalize_path_text(&key);
        let normalized_ids = sanitize_ids(ids);
        if !normalized_ids.is_empty() {
            sanitized.insert(normalized_key, normalized_ids);
        }
    }
    Ok(sanitized)
}

fn write_order_map(
    conn: &Connection,
    config_key: &str,
    map: &HashMap<String, Vec<String>>,
) -> Result<usize, rusqlite::Error> {
    let value = serde_json::to_string(map).unwrap_or_else(|_| "{}".to_string());
    write_config_value(conn, config_key, &value)
}

fn read_legacy_app_order_ids(conn: &Connection) -> Result<Vec<String>, rusqlite::Error> {
    let Some(raw) = read_config_value(conn, LEGACY_APP_ORDER_CONFIG_KEY)? else {
        return Ok(Vec::new());
    };
    let parsed = serde_json::from_str::<Vec<String>>(&raw).unwrap_or_default();
    Ok(sanitize_ids(parsed))
}

fn write_legacy_app_order_ids(conn: &Connection, ids: &[String]) -> Result<usize, rusqlite::Error> {
    let value = serde_json::to_string(ids).unwrap_or_else(|_| "[]".to_string());
    write_config_value(conn, LEGACY_APP_ORDER_CONFIG_KEY, &value)
}

fn read_app_order_ids_for_root(
    conn: &Connection,
    root_key: &str,
) -> Result<Vec<String>, rusqlite::Error> {
    let map = read_order_map(conn, APP_ORDER_MAP_CONFIG_KEY)?;
    if let Some(ids) = map.get(root_key) {
        return Ok(ids.clone());
    }
    read_legacy_app_order_ids(conn)
}

fn write_app_order_ids_for_root(
    conn: &Connection,
    root_key: &str,
    ids: &[String],
) -> Result<(), rusqlite::Error> {
    let sanitized = sanitize_ids(ids.iter().map(String::as_str));
    let mut map = read_order_map(conn, APP_ORDER_MAP_CONFIG_KEY)?;
    map.insert(root_key.to_string(), sanitized.clone());
    write_order_map(conn, APP_ORDER_MAP_CONFIG_KEY, &map)?;
    write_legacy_app_order_ids(conn, &sanitized)?;
    Ok(())
}

fn ensure_app_order_contains(
    conn: &Connection,
    root_key: &str,
    app_id: &str,
) -> Result<(), rusqlite::Error> {
    let mut ids = read_app_order_ids_for_root(conn, root_key)?;
    if !ids.iter().any(|id| id == app_id) {
        ids.push(app_id.to_string());
        write_app_order_ids_for_root(conn, root_key, &ids)?;
    }
    Ok(())
}

fn remove_app_from_order(conn: &Connection, app_id: &str) -> Result<(), rusqlite::Error> {
    let mut map = read_order_map(conn, APP_ORDER_MAP_CONFIG_KEY)?;
    let mut updated_map = false;
    for ids in map.values_mut() {
        let before = ids.len();
        ids.retain(|id| id != app_id);
        if ids.len() != before {
            updated_map = true;
        }
    }
    map.retain(|_, ids| !ids.is_empty());
    if updated_map {
        write_order_map(conn, APP_ORDER_MAP_CONFIG_KEY, &map)?;
    }

    let mut ids = read_legacy_app_order_ids(conn)?;
    let before = ids.len();
    ids.retain(|id| id != app_id);
    if ids.len() != before {
        write_legacy_app_order_ids(conn, &ids)?;
    }
    Ok(())
}

fn read_file_order_ids_for_path(
    conn: &Connection,
    path_key: &str,
) -> Result<Vec<String>, rusqlite::Error> {
    let map = read_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY)?;
    Ok(map.get(path_key).cloned().unwrap_or_default())
}

fn write_file_order_ids_for_path(
    conn: &Connection,
    path_key: &str,
    ids: &[String],
) -> Result<(), rusqlite::Error> {
    let sanitized = sanitize_ids(ids.iter().map(String::as_str));
    let mut map = read_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY)?;
    map.insert(path_key.to_string(), sanitized);
    write_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY, &map)?;
    Ok(())
}

fn remove_path_from_file_order(
    conn: &Connection,
    path_key: &str,
    path: &Path,
) -> Result<(), rusqlite::Error> {
    let normalized_path = normalize_path_key(path);
    let mut map = read_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY)?;
    let Some(ids) = map.get_mut(path_key) else {
        return Ok(());
    };

    ids.retain(|id| id != &normalized_path);
    if ids.is_empty() {
        map.remove(path_key);
    }
    write_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY, &map)?;
    Ok(())
}

fn append_path_to_file_order(
    conn: &Connection,
    path_key: &str,
    path: &Path,
) -> Result<(), rusqlite::Error> {
    let normalized_path = normalize_path_key(path);
    let mut map = read_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY)?;
    let entry = map.entry(path_key.to_string()).or_default();
    if !entry.iter().any(|id| id == &normalized_path) {
        entry.push(normalized_path);
    }
    write_order_map(conn, FILE_ORDER_MAP_CONFIG_KEY, &map)?;
    Ok(())
}

fn apply_app_order(apps: &mut [AppView], order_ids: &[String]) {
    let order_map: HashMap<&str, usize> = order_ids
        .iter()
        .enumerate()
        .map(|(index, id)| (id.as_str(), index + 1))
        .collect();

    apps.sort_by(|left, right| {
        let left_order = order_map
            .get(left.id.as_str())
            .copied()
            .unwrap_or(usize::MAX);
        let right_order = order_map
            .get(right.id.as_str())
            .copied()
            .unwrap_or(usize::MAX);
        left_order
            .cmp(&right_order)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });

    for (index, app) in apps.iter_mut().enumerate() {
        app.sort_order = Some((index + 1) as i64);
    }
}

fn apply_file_order(items: &mut [FileView], order_ids: &[String]) {
    let order_map: HashMap<&str, usize> = order_ids
        .iter()
        .enumerate()
        .map(|(index, id)| (id.as_str(), index + 1))
        .collect();

    items.sort_by(|left, right| {
        let left_order = order_map
            .get(left.id.as_str())
            .copied()
            .unwrap_or(usize::MAX);
        let right_order = order_map
            .get(right.id.as_str())
            .copied()
            .unwrap_or(usize::MAX);
        left_order
            .cmp(&right_order)
            .then_with(|| {
                let left_is_folder = left.item_type == "folder";
                let right_is_folder = right.item_type == "folder";
                right_is_folder.cmp(&left_is_folder)
            })
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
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
            a.created_at,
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
            sort_order: None,
            created_at: row.get(6)?,
            progress: row.get(7)?,
            icon: row.get(8)?,
            icon_color: row.get(9)?,
            exec_path: row.get(10)?,
            launch_args: row.get(11)?,
            description: row.get(12)?,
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
            a.created_at,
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
                sort_order: None,
                created_at: row.get(6)?,
                progress: row.get(7)?,
                icon: row.get(8)?,
                icon_color: row.get(9)?,
                exec_path: row.get(10)?,
                launch_args: row.get(11)?,
                description: row.get(12)?,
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
            let mut view = ShelfView {
                id: row.get(0)?,
                item_type: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                timestamp: row.get(4)?,
                rotation: row.get(5)?,
                color: row.get(6)?,
                bytes: None,
            };
            view.bytes = resolve_shelf_item_size_bytes(&view);
            Ok(view)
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
    fn dispatch_app_reorder_updates_list_order() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let list_before = handle_request(&make_request("app.list", json!({})), &db_path);
        let data_before = list_before.data.expect("list before data");
        let items_before = data_before
            .get("items")
            .and_then(Value::as_array)
            .expect("items before");
        assert!(items_before.len() >= 2);
        let first_id = items_before[0]
            .get("id")
            .and_then(Value::as_str)
            .expect("first app id")
            .to_string();
        let second_id = items_before[1]
            .get("id")
            .and_then(Value::as_str)
            .expect("second app id")
            .to_string();

        let reorder_request = make_request(
            "app.reorder",
            json!({
                "ids": [second_id, first_id]
            }),
        );
        let reorder_response = handle_request(&reorder_request, &db_path);
        assert!(reorder_response.error.is_none());

        let list_after = handle_request(&make_request("app.list", json!({})), &db_path);
        let data_after = list_after.data.expect("list after data");
        let items_after = data_after
            .get("items")
            .and_then(Value::as_array)
            .expect("items after");
        let reordered_first = items_after[0]
            .get("id")
            .and_then(Value::as_str)
            .expect("reordered first id");
        assert_eq!(reordered_first, second_id);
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

        let conn = Connection::open(&db_path).expect("open sqlite");
        conn.execute(
            "UPDATE system_config SET config_value = ?1 WHERE config_key = 'PATH_FILES_ROOT'",
            [files_root.to_string_lossy().as_ref()],
        )
        .expect("update PATH_FILES_ROOT");

        let request = make_request(
            "file.list",
            json!({
                "path": files_root.to_string_lossy()
            }),
        );

        let response = handle_request(&request, &db_path);
        assert!(
            response.error.is_none(),
            "response error: {:?}",
            response.error
        );
        let data = response.data.expect("response data");
        assert_eq!(
            data.get("root_path").and_then(Value::as_str),
            Some(files_root.to_string_lossy().as_ref()),
            "root_path should use configured PATH_FILES_ROOT"
        );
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

    #[test]
    fn dispatch_file_list_supports_recursive_fuzzy_search() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let files_root = workspace.path().join("files-root");
        let nested_dir = files_root.join("Docs").join("Nested");
        fs::create_dir_all(&nested_dir).expect("create nested folders");
        fs::write(nested_dir.join("ProjectNotes.txt"), "notes").expect("create nested file");
        fs::write(files_root.join("TopLevel.txt"), "top").expect("create top-level file");

        let conn = Connection::open(&db_path).expect("open sqlite");
        conn.execute(
            "UPDATE system_config SET config_value = ?1 WHERE config_key = 'PATH_FILES_ROOT'",
            [files_root.to_string_lossy().as_ref()],
        )
        .expect("update PATH_FILES_ROOT");

        let request = make_request(
            "file.list",
            json!({
                "path": files_root.to_string_lossy(),
                "query": "notes",
                "recursive": true
            }),
        );

        let response = handle_request(&request, &db_path);
        assert!(
            response.error.is_none(),
            "response error: {:?}",
            response.error
        );
        let items = response
            .data
            .expect("response data")
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .expect("items array");

        assert_eq!(items.len(), 1, "recursive search should match one file");
        assert_eq!(
            items[0].get("name").and_then(Value::as_str),
            Some("ProjectNotes.txt")
        );
        assert_eq!(
            items[0].get("relative_path").and_then(Value::as_str),
            Some("Docs/Nested/ProjectNotes.txt")
        );
    }

    #[test]
    fn dispatch_file_reorder_persists_order() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let files_root = workspace.path().join("files-root");
        fs::create_dir_all(&files_root).expect("create root");
        fs::write(files_root.join("alpha.txt"), "a").expect("write alpha");
        fs::write(files_root.join("beta.txt"), "b").expect("write beta");

        let conn = Connection::open(&db_path).expect("open sqlite");
        conn.execute(
            "UPDATE system_config SET config_value = ?1 WHERE config_key = 'PATH_FILES_ROOT'",
            [files_root.to_string_lossy().as_ref()],
        )
        .expect("update PATH_FILES_ROOT");

        let list_before = handle_request(
            &make_request(
                "file.list",
                json!({
                    "path": files_root.to_string_lossy()
                }),
            ),
            &db_path,
        );
        let before_items = list_before
            .data
            .expect("before data")
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .expect("before items");
        assert!(before_items.len() >= 2, "need at least two items");
        let first_id = before_items[0]
            .get("id")
            .and_then(Value::as_str)
            .expect("first id")
            .to_string();
        let second_id = before_items[1]
            .get("id")
            .and_then(Value::as_str)
            .expect("second id")
            .to_string();

        let reorder_response = handle_request(
            &make_request(
                "file.reorder",
                json!({
                    "path": files_root.to_string_lossy(),
                    "ids": [second_id, first_id]
                }),
            ),
            &db_path,
        );
        assert!(
            reorder_response.error.is_none(),
            "reorder error: {:?}",
            reorder_response.error
        );

        let list_after = handle_request(
            &make_request(
                "file.list",
                json!({
                    "path": files_root.to_string_lossy()
                }),
            ),
            &db_path,
        );
        let after_items = list_after
            .data
            .expect("after data")
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .expect("after items");
        let reordered_first = after_items[0]
            .get("id")
            .and_then(Value::as_str)
            .expect("reordered first id");
        assert_eq!(reordered_first, second_id);
    }

    #[test]
    fn dispatch_file_transfer_move_updates_directory() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let files_root = workspace.path().join("files-root");
        let source_dir = files_root.join("source");
        let target_dir = files_root.join("target");
        fs::create_dir_all(&source_dir).expect("create source");
        fs::create_dir_all(&target_dir).expect("create target");
        let source_file = source_dir.join("move-me.txt");
        fs::write(&source_file, "move payload").expect("create source file");

        let conn = Connection::open(&db_path).expect("open sqlite");
        conn.execute(
            "UPDATE system_config SET config_value = ?1 WHERE config_key = 'PATH_FILES_ROOT'",
            [files_root.to_string_lossy().as_ref()],
        )
        .expect("update PATH_FILES_ROOT");

        let transfer_response = handle_request(
            &make_request(
                "file.transfer",
                json!({
                    "mode": "move",
                    "paths": [source_file.to_string_lossy()],
                    "targetPath": target_dir.to_string_lossy()
                }),
            ),
            &db_path,
        );
        assert!(
            transfer_response.error.is_none(),
            "transfer error: {:?}",
            transfer_response.error
        );

        assert!(
            !source_file.exists(),
            "source file should be removed after move transfer"
        );
        let moved_file = target_dir.join("move-me.txt");
        assert!(
            moved_file.exists(),
            "target file should exist after move transfer"
        );
    }

    #[test]
    fn dispatch_file_delete_removes_selected_paths() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let files_root = workspace.path().join("files-root");
        fs::create_dir_all(&files_root).expect("create files root");
        let target_file = files_root.join("delete-me.txt");
        fs::write(&target_file, "to delete").expect("create file");

        let conn = Connection::open(&db_path).expect("open sqlite");
        conn.execute(
            "UPDATE system_config SET config_value = ?1 WHERE config_key = 'PATH_FILES_ROOT'",
            [files_root.to_string_lossy().as_ref()],
        )
        .expect("update PATH_FILES_ROOT");

        let delete_response = handle_request(
            &make_request(
                "file.delete",
                json!({
                    "paths": [target_file.to_string_lossy()]
                }),
            ),
            &db_path,
        );
        assert!(
            delete_response.error.is_none(),
            "delete error: {:?}",
            delete_response.error
        );
        assert!(!target_file.exists(), "target file should be deleted");
    }

    #[test]
    fn dispatch_file_list_rejects_path_outside_root() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let files_root = workspace.path().join("files-root");
        let outside_path = workspace.path().join("outside-root");
        fs::create_dir_all(&files_root).expect("create files root");
        fs::create_dir_all(&outside_path).expect("create outside folder");

        let conn = Connection::open(&db_path).expect("open sqlite");
        conn.execute(
            "UPDATE system_config SET config_value = ?1 WHERE config_key = 'PATH_FILES_ROOT'",
            [files_root.to_string_lossy().as_ref()],
        )
        .expect("update PATH_FILES_ROOT");

        let request = make_request(
            "file.list",
            json!({
                "path": outside_path.to_string_lossy()
            }),
        );

        let response = handle_request(&request, &db_path);
        let error = response.error.expect("expected validation error");
        assert_eq!(error.code, "PM-VALIDATION-001");
    }

    #[test]
    fn dispatch_file_preview_returns_text_content() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let notes_path = workspace.path().join("notes.txt");
        fs::write(&notes_path, "hello from preview text").expect("create preview file");

        let request = make_request(
            "file.preview",
            json!({
                "path": notes_path.to_string_lossy(),
                "maxBytes": 10
            }),
        );

        let response = handle_request(&request, &db_path);
        assert!(
            response.error.is_none(),
            "response error: {:?}",
            response.error
        );

        let data = response.data.expect("response data");
        assert_eq!(
            data.get("kind").and_then(Value::as_str),
            Some("text"),
            "preview kind should be text"
        );
        assert_eq!(
            data.get("truncated").and_then(Value::as_bool),
            Some(true),
            "truncated should be true when maxBytes is smaller than file length"
        );
        assert_eq!(
            data.get("text").and_then(Value::as_str),
            Some("hello from"),
            "preview text should respect maxBytes"
        );
    }

    #[test]
    fn dispatch_file_preview_returns_media_kind_for_video_file() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("portamanager.db");
        migration::run_migrations(&db_path).expect("run migrations");

        let media_path = workspace.path().join("sample.mp4");
        fs::write(&media_path, b"fake media payload").expect("create media file");

        let request = make_request(
            "file.preview",
            json!({
                "path": media_path.to_string_lossy(),
            }),
        );

        let response = handle_request(&request, &db_path);
        assert!(
            response.error.is_none(),
            "response error: {:?}",
            response.error
        );

        let data = response.data.expect("response data");
        assert_eq!(
            data.get("kind").and_then(Value::as_str),
            Some("media"),
            "preview kind should be media for video files"
        );
        assert_eq!(
            data.get("mime").and_then(Value::as_str),
            Some("video/mp4"),
            "mime should map to video/mp4 for mp4 files"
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
