//! The folders the system gives the app, each asked for once.
//!
//! On Android, Tauri answers by calling into the app's activity, and *panics*
//! when there is none: the system destroys the activity of an app sent to the
//! background and can keep its process running, commands and all. The answer
//! never changes while the app runs, so it is kept from the first time.

use std::path::PathBuf;
use std::sync::OnceLock;

use tauri::{AppHandle, Manager};

/// Where the app keeps what is about this machine rather than about a project.
pub fn config(app: &AppHandle) -> tauri::Result<PathBuf> {
    static CONFIG: OnceLock<PathBuf> = OnceLock::new();
    once(&CONFIG, || app.path().app_config_dir())
}

/// The user's documents, or on Android the app's own folder of that name.
pub fn documents(app: &AppHandle) -> tauri::Result<PathBuf> {
    static DOCUMENTS: OnceLock<PathBuf> = OnceLock::new();
    once(&DOCUMENTS, || app.path().document_dir())
}

/// The kept answer, or a fresh one. A failure is not kept.
fn once(
    kept: &OnceLock<PathBuf>,
    ask: impl FnOnce() -> tauri::Result<PathBuf>,
) -> tauri::Result<PathBuf> {
    if let Some(path) = kept.get() {
        return Ok(path.clone());
    }
    let path = ask()?;
    Ok(kept.get_or_init(|| path).clone())
}
