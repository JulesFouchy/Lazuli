//! Saying where a panic came from.
//!
//! A panic's message alone rarely names its cause: "called `Result::unwrap()`
//! on an `Err` value" is what every dependency says. The place it was raised
//! does, and only the panic hook is ever told it.

use std::cell::RefCell;
use std::fs::OpenOptions;
use std::io::Write;
use std::panic::{self, AssertUnwindSafe, PanicHookInfo};
use std::path::PathBuf;
use std::sync::OnceLock;

use anyhow::{anyhow, Result};

/// The file every panic is appended to, in the app's own config folder.
pub const LOG_FILE: &str = "panics.log";

static LOG: OnceLock<PathBuf> = OnceLock::new();

thread_local! {
    /// What this thread last panicked with, for [`caught`] to report.
    static LAST: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// Record every panic from here on, after the default hook has printed it.
pub fn record() {
    let default = panic::take_hook();
    panic::set_hook(Box::new(move |info| {
        default(info);
        let said = describe(info);
        if let Some(log) = LOG.get() {
            let thread = std::thread::current();
            let line = format!(
                "{} [{}] {said}\n",
                chrono::Local::now().to_rfc3339(),
                thread.name().unwrap_or("unnamed")
            );
            // A log line, not something persisted: appending is the point, and
            // nothing reads it but a person.
            if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(log) {
                let _ = file.write_all(line.as_bytes());
            }
        }
        LAST.with(|last| *last.borrow_mut() = Some(said));
    }));
}

/// Where [`record`] writes. Panics before this is known are only printed.
pub fn log_into(config_dir: PathBuf) {
    let _ = LOG.set(config_dir.join(LOG_FILE));
}

/// Run `work`, turning a panic in it into an error that says where it was.
pub fn caught<T>(work: impl FnOnce() -> Result<T>) -> Result<T> {
    LAST.with(|last| last.borrow_mut().take());
    panic::catch_unwind(AssertUnwindSafe(work)).unwrap_or_else(|_| {
        let said = LAST
            .with(|last| last.borrow_mut().take())
            .unwrap_or_else(|| "somewhere unrecorded".to_owned());
        Err(anyhow!("panicked: {said}"))
    })
}

fn describe(info: &PanicHookInfo<'_>) -> String {
    let payload = info.payload();
    let message = payload
        .downcast_ref::<&str>()
        .copied()
        .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
        .unwrap_or("no message");
    match info.location() {
        Some(at) => format!("{message} (at {}:{}:{})", at.file(), at.line(), at.column()),
        None => message.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_caught_panic_says_what_and_where() {
        record();
        let result: Result<()> = caught(|| {
            let failed: std::result::Result<(), &str> = Err("gone");
            failed.unwrap();
            Ok(())
        });
        let said = format!("{:#}", result.expect_err("should have panicked"));
        assert!(said.contains("gone"), "{said}");
        assert!(said.contains("panics.rs:"), "{said}");
    }

    #[test]
    fn work_that_does_not_panic_is_returned_as_it_is() {
        assert_eq!(caught(|| Ok(3)).expect("should succeed"), 3);
    }
}
