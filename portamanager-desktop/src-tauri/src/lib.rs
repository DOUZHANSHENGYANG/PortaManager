mod migration;

use std::path::PathBuf;

use tauri::Manager;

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
        .invoke_handler(tauri::generate_handler![init_database])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
