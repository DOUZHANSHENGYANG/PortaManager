mod dispatch;
mod migration;
mod protocol;

use std::{
    collections::HashMap,
    ffi::OsStr,
    fs,
    process::Command,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
fn init_database(
    app: tauri::AppHandle,
    db_path: Option<String>,
) -> Result<migration::MigrationReport, String> {
    let resolved = match db_path {
        Some(path) => PathBuf::from(path),
        None => resolve_default_db_path(&app)?,
    };

    migration::run_migrations(&resolved).map_err(|err| err.to_string())
}

fn resolve_default_db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("failed to resolve app data dir: {err}"))?;

    Ok(app_data.join("portamanager.db"))
}

#[tauri::command]
fn dispatch_envelope(
    app: tauri::AppHandle,
    request: protocol::RequestEnvelope,
) -> protocol::ResponseEnvelope<serde_json::Value> {
    match resolve_default_db_path(&app) {
        Ok(db_path) => dispatch::handle_request(&request, db_path),
        Err(err) => protocol::failure(
            &request,
            "PM-CORE-001",
            format!("failed to resolve database path: {err}"),
            None,
            false,
        ),
    }
}

#[tauri::command]
fn pick_directory(initial_path: Option<String>) -> Result<Option<String>, String> {
    let mut dialog = rfd::FileDialog::new();

    if let Some(directory) = resolve_dialog_directory(initial_path) {
        dialog = dialog.set_directory(directory);
    }

    Ok(dialog
        .pick_folder()
        .map(|path| path.to_string_lossy().to_string()))
}

#[tauri::command]
fn pick_files(
    initial_path: Option<String>,
    extensions: Option<Vec<String>>,
    multiple: Option<bool>,
) -> Result<Vec<String>, String> {
    let mut dialog = rfd::FileDialog::new();

    if let Some(directory) = resolve_dialog_directory(initial_path) {
        dialog = dialog.set_directory(directory);
    }

    if let Some(exts) = extensions {
        let cleaned: Vec<String> = exts
            .into_iter()
            .map(|value| value.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|value| !value.is_empty())
            .collect();
        if !cleaned.is_empty() {
            dialog = dialog.add_filter("files", cleaned.as_slice());
        }
    }

    let results = if multiple.unwrap_or(true) {
        dialog.pick_files().unwrap_or_default()
    } else {
        dialog
            .pick_file()
            .map(|path| vec![path])
            .unwrap_or_default()
    };

    Ok(results
        .into_iter()
        .map(|path| path.to_string_lossy().to_string())
        .collect())
}

fn resolve_dialog_directory(initial_path: Option<String>) -> Option<PathBuf> {
    let raw = initial_path?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let candidate = PathBuf::from(trimmed);
    if candidate.is_dir() {
        return Some(candidate);
    }

    if candidate.is_file() {
        return candidate.parent().map(|value| value.to_path_buf());
    }

    candidate.parent().and_then(|parent| {
        if parent.is_dir() {
            Some(parent.to_path_buf())
        } else {
            None
        }
    })
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CopyShelfTextEntry {
    name: String,
    content: String,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CopyShelfBundleRequest {
    #[serde(default)]
    file_paths: Vec<String>,
    text: Option<String>,
    #[serde(default)]
    text_entries: Vec<CopyShelfTextEntry>,
    max_text_bytes: Option<usize>,
    save_as_zip: Option<bool>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CopyShelfBundleResponse {
    mode: String,
    copied_path: Option<String>,
    item_count: usize,
    bytes: usize,
}

#[tauri::command]
fn copy_shelf_bundle(
    app: tauri::AppHandle,
    payload: CopyShelfBundleRequest,
) -> Result<CopyShelfBundleResponse, String> {
    let CopyShelfBundleRequest {
        file_paths,
        text,
        text_entries,
        max_text_bytes,
        save_as_zip,
    } = payload;
    let save_as_zip = save_as_zip.unwrap_or(false);
    let paths: Vec<PathBuf> = file_paths
        .into_iter()
        .map(|value| PathBuf::from(value.trim()))
        .filter(|path| !path.as_os_str().is_empty())
        .collect();
    let text_entries = sanitize_text_entries(text_entries);

    if !paths.is_empty() {
        for path in &paths {
            let metadata = fs::metadata(path).map_err(|err| {
                format!(
                    "failed to read file metadata: {err} ({})",
                    path.to_string_lossy()
                )
            })?;
            if !metadata.is_file() {
                return Err(format!(
                    "only files are allowed in shelf bundle copy: {}",
                    path.to_string_lossy()
                ));
            }
        }

        if paths.len() == 1 && text_entries.is_empty() && !save_as_zip {
            let file_path = paths[0].clone();
            copy_files_to_clipboard(&[file_path.to_string_lossy().to_string()])?;
            let bytes = fs::metadata(&file_path)
                .map(|metadata| metadata.len() as usize)
                .unwrap_or_default();
            return Ok(CopyShelfBundleResponse {
                mode: "file".to_string(),
                copied_path: Some(file_path.to_string_lossy().to_string()),
                item_count: 1,
                bytes,
            });
        }

        let zip_path = if save_as_zip {
            let default_name = build_shelf_bundle_file_name();
            match pick_zip_save_path(&default_name)? {
                Some(path) => ensure_zip_extension(path),
                None => {
                    return Ok(CopyShelfBundleResponse {
                        mode: "cancelled".to_string(),
                        copied_path: None,
                        item_count: 0,
                        bytes: 0,
                    })
                }
            }
        } else {
            build_shelf_bundle_zip(&app)?
        };
        create_zip_archive(&zip_path, &paths, &text_entries)?;
        if !save_as_zip {
            copy_files_to_clipboard(&[zip_path.to_string_lossy().to_string()])?;
        }
        let bytes = fs::metadata(&zip_path)
            .map(|metadata| metadata.len() as usize)
            .unwrap_or_default();
        return Ok(CopyShelfBundleResponse {
            mode: "zip".to_string(),
            copied_path: Some(zip_path.to_string_lossy().to_string()),
            item_count: paths.len() + text_entries.len(),
            bytes,
        });
    }

    if !text_entries.is_empty() {
        let zip_path = if save_as_zip {
            let default_name = build_shelf_bundle_file_name();
            match pick_zip_save_path(&default_name)? {
                Some(path) => ensure_zip_extension(path),
                None => {
                    return Ok(CopyShelfBundleResponse {
                        mode: "cancelled".to_string(),
                        copied_path: None,
                        item_count: 0,
                        bytes: 0,
                    })
                }
            }
        } else {
            build_shelf_bundle_zip(&app)?
        };

        create_zip_archive(&zip_path, &[], &text_entries)?;
        if !save_as_zip {
            copy_files_to_clipboard(&[zip_path.to_string_lossy().to_string()])?;
        }
        let bytes = fs::metadata(&zip_path)
            .map(|metadata| metadata.len() as usize)
            .unwrap_or_default();
        return Ok(CopyShelfBundleResponse {
            mode: "zip".to_string(),
            copied_path: Some(zip_path.to_string_lossy().to_string()),
            item_count: text_entries.len(),
            bytes,
        });
    }

    let text = text.unwrap_or_default();
    if text.trim().is_empty() {
        return Err("nothing to copy from shelf".to_string());
    }

    let max_text_bytes = max_text_bytes.unwrap_or(200_000).clamp(1, 2_000_000);
    let text_bytes = text.as_bytes().len();
    if text_bytes > max_text_bytes {
        return Err(format!(
            "text payload exceeds limit: {text_bytes} > {max_text_bytes} bytes"
        ));
    }

    copy_text_to_clipboard(&text)?;
    Ok(CopyShelfBundleResponse {
        mode: "text".to_string(),
        copied_path: None,
        item_count: 1,
        bytes: text_bytes,
    })
}

#[tauri::command]
fn open_path_with_system(app: tauri::AppHandle, path: String) -> Result<bool, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("path cannot be empty".to_string());
    }

    app.opener()
        .open_path(trimmed.to_string(), Option::<String>::None)
        .map_err(|err| format!("failed to open path with system: {err}"))?;

    Ok(true)
}

#[tauri::command]
fn launch_external_process(executable_path: String, args: Vec<String>) -> Result<bool, String> {
    let trimmed = executable_path.trim();
    if trimmed.is_empty() {
        return Err("executable path cannot be empty".to_string());
    }

    let mut command = Command::new(trimmed);
    let normalized_args: Vec<String> = args
        .into_iter()
        .map(|arg| arg.trim().to_string())
        .filter(|arg| !arg.is_empty())
        .collect();
    if !normalized_args.is_empty() {
        command.args(normalized_args);
    }

    command
        .spawn()
        .map_err(|err| format!("failed to launch external process: {err}"))?;

    Ok(true)
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallPreviewPluginRequest {
    plugin_id: String,
    download_url: String,
    executable_relative_path: String,
    archive_type: Option<String>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewPluginStatus {
    plugin_id: String,
    install_dir: String,
    executable_path: String,
    installed: bool,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewPluginStatusRequest {
    plugin_id: String,
    executable_relative_path: String,
}

#[tauri::command]
fn install_preview_plugin(
    app: tauri::AppHandle,
    payload: InstallPreviewPluginRequest,
) -> Result<PreviewPluginStatus, String> {
    let plugin_id = sanitize_plugin_id(&payload.plugin_id)?;
    let executable_relative_path = payload.executable_relative_path.trim();
    if executable_relative_path.is_empty() {
        return Err("executableRelativePath cannot be empty".to_string());
    }

    let plugins_root = resolve_plugins_root(&app)?;
    let install_dir = plugins_root.join(&plugin_id);
    if install_dir.exists() {
        fs::remove_dir_all(&install_dir)
            .map_err(|err| format!("failed to clean existing plugin directory: {err}"))?;
    }
    fs::create_dir_all(&install_dir)
        .map_err(|err| format!("failed to create plugin install directory: {err}"))?;

    let download_file_name = infer_download_file_name(&payload.download_url, &plugin_id);
    let download_path = install_dir.join(download_file_name);
    download_file(&payload.download_url, &download_path)?;

    let archive_type = payload
        .archive_type
        .as_deref()
        .map(|value| value.trim().to_ascii_lowercase())
        .unwrap_or_else(|| infer_archive_type_from_path(&download_path));

    match archive_type.as_str() {
        "zip" => extract_zip_archive(&download_path, &install_dir)?,
        "exe" => {
            let target_name = download_path
                .file_name()
                .and_then(OsStr::to_str)
                .filter(|value| !value.trim().is_empty())
                .unwrap_or("plugin.exe");
            let target = install_dir.join(target_name);
            if download_path != target {
                fs::rename(&download_path, &target).or_else(|_| {
                    fs::copy(&download_path, &target).map(|_| ()).map_err(|err| {
                        std::io::Error::new(
                            err.kind(),
                            format!("failed to place executable into plugin directory: {err}"),
                        )
                    })
                })
                .map_err(|err| err.to_string())?;
            }
        }
        other => {
            return Err(format!(
                "unsupported plugin package format: {other}. only zip/exe are supported"
            ));
        }
    }

    if download_path.exists() {
        let _ = fs::remove_file(&download_path);
    }

    let executable_path = install_dir.join(executable_relative_path);
    if !executable_path.is_file() {
        return Err(format!(
            "plugin installed but executable not found: {}",
            executable_path.to_string_lossy()
        ));
    }

    Ok(PreviewPluginStatus {
        plugin_id,
        install_dir: install_dir.to_string_lossy().to_string(),
        executable_path: executable_path.to_string_lossy().to_string(),
        installed: true,
    })
}

#[tauri::command]
fn uninstall_preview_plugin(app: tauri::AppHandle, plugin_id: String) -> Result<bool, String> {
    let plugin_id = sanitize_plugin_id(&plugin_id)?;
    let plugin_dir = resolve_plugins_root(&app)?.join(plugin_id);
    if !plugin_dir.exists() {
        return Ok(false);
    }

    fs::remove_dir_all(&plugin_dir)
        .map_err(|err| format!("failed to uninstall preview plugin: {err}"))?;
    Ok(true)
}

#[tauri::command]
fn get_preview_plugin_status(
    app: tauri::AppHandle,
    input: PreviewPluginStatusRequest,
) -> Result<PreviewPluginStatus, String> {
    let plugin_id = sanitize_plugin_id(&input.plugin_id)?;
    let install_dir = resolve_plugins_root(&app)?.join(&plugin_id);
    let executable_path = install_dir.join(input.executable_relative_path.trim());
    let installed = executable_path.is_file();

    Ok(PreviewPluginStatus {
        plugin_id,
        install_dir: install_dir.to_string_lossy().to_string(),
        executable_path: if installed {
            executable_path.to_string_lossy().to_string()
        } else {
            String::new()
        },
        installed,
    })
}

fn resolve_plugins_root(_app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base_dir = resolve_portable_base_dir()?;
    let plugins_dir = base_dir.join("plugins");
    fs::create_dir_all(&plugins_dir)
        .map_err(|err| format!("failed to create plugins directory: {err}"))?;
    Ok(plugins_dir)
}

fn resolve_portable_base_dir() -> Result<PathBuf, String> {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            return Ok(parent.to_path_buf());
        }
    }

    std::env::current_dir().map_err(|err| format!("failed to resolve current directory: {err}"))
}

fn sanitize_plugin_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("pluginId cannot be empty".to_string());
    }

    let mut sanitized = String::new();
    for ch in trimmed.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            sanitized.push(ch.to_ascii_lowercase());
        }
    }

    if sanitized.is_empty() {
        return Err("pluginId is invalid".to_string());
    }

    Ok(sanitized)
}

fn infer_download_file_name(download_url: &str, plugin_id: &str) -> String {
    let url_without_query = download_url
        .split(['?', '#'])
        .next()
        .unwrap_or(download_url);
    let file_name = url_without_query
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .trim();
    if !file_name.is_empty() {
        file_name.to_string()
    } else {
        format!("{plugin_id}.zip")
    }
}

fn infer_archive_type_from_path(path: &Path) -> String {
    let ext = path
        .extension()
        .and_then(OsStr::to_str)
        .unwrap_or_default()
        .to_ascii_lowercase();
    if ext == "exe" {
        "exe".to_string()
    } else {
        "zip".to_string()
    }
}

fn download_file(download_url: &str, destination: &Path) -> Result<(), String> {
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("failed to create download directory: {err}"))?;
    }

    let response = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|err| format!("failed to initialize download client: {err}"))?
        .get(download_url)
        .header(reqwest::header::USER_AGENT, "PortaManager/1.0")
        .send()
        .map_err(|err| format!("failed to download plugin: {err}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "download request failed with status {}",
            response.status()
        ));
    }

    let mut output =
        fs::File::create(destination).map_err(|err| format!("failed to create file: {err}"))?;
    let mut reader = response;
    std::io::copy(&mut reader, &mut output)
        .map_err(|err| format!("failed to write downloaded file: {err}"))?;
    Ok(())
}

fn extract_zip_archive(zip_path: &Path, destination: &Path) -> Result<(), String> {
    let file =
        fs::File::open(zip_path).map_err(|err| format!("failed to open zip archive: {err}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|err| format!("failed to read zip archive: {err}"))?;

    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|err| format!("failed to read zip entry: {err}"))?;
        let Some(enclosed_name) = entry.enclosed_name().map(|value| value.to_path_buf()) else {
            continue;
        };
        let output_path = destination.join(enclosed_name);

        if entry.is_dir() {
            fs::create_dir_all(&output_path)
                .map_err(|err| format!("failed to create extracted directory: {err}"))?;
            continue;
        }

        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|err| format!("failed to create extracted parent directory: {err}"))?;
        }

        let mut out_file = fs::File::create(&output_path)
            .map_err(|err| format!("failed to create extracted file: {err}"))?;
        std::io::copy(&mut entry, &mut out_file)
            .map_err(|err| format!("failed to extract zip entry: {err}"))?;
    }

    Ok(())
}

fn build_shelf_bundle_zip(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base_dir = app
        .path()
        .app_cache_dir()
        .or_else(|_| app.path().app_data_dir())
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("shelf-bundles");
    fs::create_dir_all(&base_dir)
        .map_err(|err| format!("failed to create shelf bundle cache directory: {err}"))?;

    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let zip_path = base_dir.join(format!("shelf_bundle_{timestamp}.zip"));
    Ok(zip_path)
}

fn create_zip_archive(
    zip_path: &Path,
    files: &[PathBuf],
    text_entries: &[CopyShelfTextEntry],
) -> Result<(), String> {
    use std::fs::File;
    use std::io::Write;
    use zip::{write::FileOptions, CompressionMethod, ZipWriter};

    if let Some(parent) = zip_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("failed to create shelf zip directory: {err}"))?;
    }

    let file =
        File::create(zip_path).map_err(|err| format!("failed to create shelf zip file: {err}"))?;
    let mut writer = ZipWriter::new(file);
    let options = FileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .unix_permissions(0o644);

    let mut used_names: HashMap<String, usize> = HashMap::new();
    for path in files {
        let file_name = path
            .file_name()
            .and_then(OsStr::to_str)
            .map(str::to_string)
            .unwrap_or_else(|| "file.bin".to_string());
        let entry_name = unique_zip_entry_name(&file_name, &mut used_names);

        writer
            .start_file(entry_name, options)
            .map_err(|err| format!("failed to start shelf zip entry: {err}"))?;
        let mut source =
            File::open(path).map_err(|err| format!("failed to open file for shelf zip: {err}"))?;
        std::io::copy(&mut source, &mut writer)
            .map_err(|err| format!("failed to write shelf zip entry: {err}"))?;
    }

    for entry in text_entries {
        let normalized_name = sanitize_zip_entry_name(&entry.name, "notes");
        let file_name = if normalized_name.to_ascii_lowercase().ends_with(".txt")
            || normalized_name.to_ascii_lowercase().ends_with(".url")
        {
            normalized_name
        } else {
            format!("{normalized_name}.txt")
        };
        let entry_name = unique_zip_entry_name(&file_name, &mut used_names);
        writer
            .start_file(entry_name, options)
            .map_err(|err| format!("failed to start shelf zip text entry: {err}"))?;
        writer
            .write_all(entry.content.as_bytes())
            .map_err(|err| format!("failed to write shelf zip text entry: {err}"))?;
    }

    writer
        .finish()
        .map_err(|err| format!("failed to finalize shelf zip archive: {err}"))?;
    Ok(())
}

fn sanitize_text_entries(entries: Vec<CopyShelfTextEntry>) -> Vec<CopyShelfTextEntry> {
    entries
        .into_iter()
        .filter_map(|entry| {
            let content = entry.content.trim().to_string();
            if content.is_empty() {
                return None;
            }
            let name = sanitize_zip_entry_name(&entry.name, "note");
            Some(CopyShelfTextEntry { name, content })
        })
        .collect()
}

fn sanitize_zip_entry_name(value: &str, fallback: &str) -> String {
    let trimmed = value.trim();
    let mut normalized = String::new();
    for ch in trimmed.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || ch == '.' {
            normalized.push(ch);
        } else if (ch.is_whitespace() || ch == '/' || ch == '\\') && !normalized.ends_with('_') {
            normalized.push('_');
        }
    }
    let sanitized = normalized.trim_matches('_');
    if sanitized.is_empty() {
        fallback.to_string()
    } else {
        sanitized.to_string()
    }
}

fn build_shelf_bundle_file_name() -> String {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("shelf_bundle_{timestamp}.zip")
}

fn pick_zip_save_path(default_name: &str) -> Result<Option<PathBuf>, String> {
    Ok(rfd::FileDialog::new()
        .set_file_name(default_name)
        .add_filter("Zip Archive", &["zip"])
        .save_file())
}

fn ensure_zip_extension(path: PathBuf) -> PathBuf {
    let has_zip_extension = path
        .extension()
        .and_then(OsStr::to_str)
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"));
    if has_zip_extension {
        path
    } else {
        path.with_extension("zip")
    }
}

fn unique_zip_entry_name(name: &str, used_names: &mut HashMap<String, usize>) -> String {
    match used_names.get_mut(name) {
        None => {
            used_names.insert(name.to_string(), 1);
            name.to_string()
        }
        Some(counter) => {
            *counter += 1;
            let (stem, ext) = split_file_name(name);
            if ext.is_empty() {
                format!("{stem}_{}", *counter)
            } else {
                format!("{stem}_{}.{}", *counter, ext)
            }
        }
    }
}

fn split_file_name(name: &str) -> (&str, &str) {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, ext),
        _ => (name, ""),
    }
}

#[cfg(target_os = "windows")]
fn copy_text_to_clipboard(text: &str) -> Result<(), String> {
    use clipboard_win::{formats::Unicode, Setter};

    Unicode
        .write_clipboard(&text)
        .map_err(|err| format!("failed to copy text to clipboard: {err}"))
}

#[cfg(not(target_os = "windows"))]
fn copy_text_to_clipboard(_text: &str) -> Result<(), String> {
    Err("copying text via native clipboard is only supported on Windows in this build".to_string())
}

#[cfg(target_os = "windows")]
fn copy_files_to_clipboard(paths: &[String]) -> Result<(), String> {
    use clipboard_win::{formats::FileList, Setter};

    FileList
        .write_clipboard(paths)
        .map_err(|err| format!("failed to copy files to clipboard: {err}"))
}

#[cfg(not(target_os = "windows"))]
fn copy_files_to_clipboard(_paths: &[String]) -> Result<(), String> {
    Err("copying files to clipboard is only supported on Windows in this build".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let db_path =
                resolve_default_db_path(&app.handle()).map_err(|err| std::io::Error::other(err))?;

            migration::run_migrations(&db_path)
                .map_err(|err| std::io::Error::other(err.to_string()))?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            init_database,
            dispatch_envelope,
            pick_directory,
            pick_files,
            copy_shelf_bundle,
            open_path_with_system,
            launch_external_process,
            install_preview_plugin,
            uninstall_preview_plugin,
            get_preview_plugin_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
