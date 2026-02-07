use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

const MIGRATIONS: &[MigrationSql] = &[MigrationSql {
    version: "0001_init_metadata",
    sql: include_str!("../migrations/0001_init_metadata.sql"),
}];

#[derive(Debug, Clone, Copy)]
struct MigrationSql {
    version: &'static str,
    sql: &'static str,
}

#[derive(Debug, Serialize)]
pub struct MigrationReport {
    pub db_path: String,
    pub applied_versions: Vec<String>,
    pub skipped_versions: Vec<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum MigrationError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("migration checksum mismatch for version `{version}`")]
    ChecksumMismatch { version: String },
}

pub fn run_migrations<P: AsRef<Path>>(db_path: P) -> Result<MigrationReport, MigrationError> {
    let db_path = db_path.as_ref().to_path_buf();
    ensure_parent_dir(&db_path)?;

    let mut conn = Connection::open(&db_path)?;
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS _app_migrations (
            version TEXT PRIMARY KEY,
            checksum TEXT NOT NULL,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        ",
    )?;

    let mut applied_versions = Vec::new();
    let mut skipped_versions = Vec::new();

    for migration in MIGRATIONS {
        let checksum = checksum(migration.sql);
        let existing_checksum: Option<String> = conn
            .query_row(
                "SELECT checksum FROM _app_migrations WHERE version = ?1",
                [migration.version],
                |row| row.get(0),
            )
            .optional()?;

        match existing_checksum {
            Some(current) if current == checksum => {
                skipped_versions.push(migration.version.to_string());
            }
            Some(_) => {
                return Err(MigrationError::ChecksumMismatch {
                    version: migration.version.to_string(),
                });
            }
            None => {
                let tx = conn.transaction()?;
                tx.execute_batch(migration.sql)?;
                tx.execute(
                    "INSERT INTO _app_migrations(version, checksum) VALUES (?1, ?2)",
                    params![migration.version, checksum],
                )?;
                tx.commit()?;

                applied_versions.push(migration.version.to_string());
            }
        }
    }

    Ok(MigrationReport {
        db_path: normalize_path(&db_path),
        applied_versions,
        skipped_versions,
    })
}

fn ensure_parent_dir(path: &Path) -> Result<(), std::io::Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    Ok(())
}

fn checksum(sql: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(sql.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn normalize_path(path: &PathBuf) -> String {
    path.to_string_lossy().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn migration_is_idempotent() {
        let workspace = tempdir().expect("create tempdir");
        let db_path = workspace.path().join("db").join("portamanager.db");

        let first = run_migrations(&db_path).expect("first migration run should succeed");
        assert_eq!(
            first.applied_versions,
            vec!["0001_init_metadata".to_string()]
        );
        assert!(first.skipped_versions.is_empty());

        let second = run_migrations(&db_path).expect("second migration run should succeed");
        assert!(second.applied_versions.is_empty());
        assert_eq!(
            second.skipped_versions,
            vec!["0001_init_metadata".to_string()]
        );

        let conn = Connection::open(&db_path).expect("open sqlite");
        assert!(has_table(&conn, "app_category"));
        assert!(has_table(&conn, "app_registry"));
        assert!(has_table(&conn, "shelf_item"));
        assert!(has_table(&conn, "system_config"));
        assert!(!has_table(&conn, "report_def"));

        let auth_mode: String = conn
            .query_row(
                "SELECT config_value FROM system_config WHERE config_key = 'AUTH_MODE'",
                [],
                |row| row.get(0),
            )
            .expect("query auth mode");
        assert_eq!(auth_mode, "OFF");

        let data_mode: String = conn
            .query_row(
                "SELECT config_value FROM system_config WHERE config_key = 'DATA_MODE'",
                [],
                |row| row.get(0),
            )
            .expect("query data mode");
        assert_eq!(data_mode, "mock");

        let app_count: i64 = conn
            .query_row("SELECT COUNT(1) FROM app_registry", [], |row| row.get(0))
            .expect("query app count");
        assert!(app_count >= 6);

        let shelf_count: i64 = conn
            .query_row("SELECT COUNT(1) FROM shelf_item", [], |row| row.get(0))
            .expect("query shelf item count");
        assert!(shelf_count >= 3);
    }

    fn has_table(conn: &Connection, table_name: &str) -> bool {
        conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
            [table_name],
            |row| row.get::<_, i64>(0),
        )
        .expect("query sqlite_master")
            == 1
    }
}
