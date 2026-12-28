//! The few sentences Rust writes for the user, in the language of the page.
//!
//! The page decides which that is and says so as it loads; everything it writes
//! itself is in `src/i18n.ts`. The detail after a "Could not…" is not here: it
//! is for whoever is asked to fix it, and stays in English.

use std::sync::atomic::{AtomicBool, Ordering};

static FRENCH: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn set_language(french: bool) {
    FRENCH.store(french, Ordering::Relaxed);
}

pub fn say<T>(english: T, french: T) -> T {
    if FRENCH.load(Ordering::Relaxed) {
        french
    } else {
        english
    }
}
