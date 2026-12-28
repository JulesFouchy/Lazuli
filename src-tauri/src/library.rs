//! The projects the launch screen lists.
//!
//! The one piece of state that is not in a project folder, because it is about
//! the app rather than any one project: the same folder on a second machine may
//! well sit somewhere else in the list.
//!
//! The order is the user's and nothing else touches it. Opening a project does
//! not move it, and there is no cap on the list: both would quietly undo an
//! arrangement made by hand.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::atomic;

const LIBRARY_FILE: &str = "projects.json";

/// The list as it first was: a flat array of paths, most recently opened
/// first. Read once, when there is no `projects.json` yet, and then left where
/// it is — nothing is deleted without being asked for, and an old build reading
/// it back is a better outcome than an old build finding nothing.
const LEGACY_FILE: &str = "recent.json";

/// The name of the one tab written, which only 0.4.0 and older show.
const TAB_NAME: &str = "Projects";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Tab {
    name: String,
    projects: Vec<PathBuf>,
    /// Fields this build does not know, carried through a rewrite untouched,
    /// so that an older build moving a project cannot strip what a newer one
    /// added.
    #[serde(flatten)]
    rest: serde_json::Map<String, serde_json::Value>,
}

/// The list, in the shape `projects.json` has had since 0.4.0, which could file
/// projects under several tabs and cannot read the file without them.
///
/// There is one list now, kept as the first tab; [`Library::tidy`] folds any
/// others into it.
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Library {
    tabs: Vec<Tab>,
    /// As [`Tab::rest`], for the file as a whole.
    #[serde(flatten)]
    rest: serde_json::Map<String, serde_json::Value>,
}

impl Library {
    fn holding(projects: Vec<PathBuf>) -> Library {
        let mut library = Library {
            tabs: vec![Tab {
                name: TAB_NAME.to_string(),
                projects,
                ..Tab::default()
            }],
            ..Library::default()
        };
        library.tidy();
        library
    }

    /// The invariants every read and every write ends on: there is exactly one
    /// tab, holding every project there is, and each of them once.
    fn tidy(&mut self) {
        if self.tabs.is_empty() {
            self.tabs.push(Tab {
                name: TAB_NAME.to_string(),
                ..Tab::default()
            });
        }
        let others: Vec<PathBuf> = self
            .tabs
            .drain(1..)
            .flat_map(|tab| tab.projects)
            .collect();
        let projects = &mut self.tabs[0].projects;
        projects.extend(others);
        let mut seen = HashSet::new();
        projects.retain(|path| seen.insert(path.clone()));
    }

    /// Every project, in the user's order.
    pub fn projects(&self) -> &[PathBuf] {
        self.tabs.first().map_or(&[], |tab| &tab.projects)
    }

    fn index_of(&self, path: &Path) -> Option<usize> {
        self.projects().iter().position(|listed| listed == path)
    }

    /// Take a project off the list, saying where it was.
    pub fn remove(&mut self, path: &Path) -> Option<usize> {
        let index = self.index_of(path)?;
        self.tabs[0].projects.remove(index);
        Some(index)
    }

    /// Put a project at an index, taking it out of wherever it was first.
    pub fn insert(&mut self, path: PathBuf, index: usize) {
        self.remove(&path);
        let projects = &mut self.tabs[0].projects;
        projects.insert(index.min(projects.len()), path);
    }

    /// Make sure a project is listed, without moving one that already is.
    ///
    /// What opening a project does. A folder named on the command line has
    /// never been listed, so it goes to the top; one that is already somewhere
    /// stays exactly where the user put it.
    pub fn ensure(&mut self, path: &Path) -> bool {
        if self.index_of(path).is_some() {
            return false;
        }
        self.insert(path.to_path_buf(), 0);
        true
    }

    /// Follow a project whose folder has moved, keeping its place.
    ///
    /// Renaming a project renames its folder, and the row should not move for
    /// it: the same project is at the same height, under a different path.
    pub fn replace_path(&mut self, old: &Path, new: PathBuf) {
        if old != new {
            self.remove(&new);
        }
        match self.index_of(old) {
            Some(index) => self.tabs[0].projects[index] = new,
            None => {
                self.ensure(&new);
            }
        }
    }
}

fn library_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(LIBRARY_FILE))
}

/// Held across every read-change-write of the list.
///
/// Commands run on more than one thread, and two changes interleaved would end
/// with the second written from a copy that predates the first.
static LIBRARY: Mutex<()> = Mutex::new(());

/// The list on disk, or why it cannot be had.
///
/// No `projects.json` is a first launch — or one from before that file — and
/// reads as whatever `recent.json` held. A file that is there and cannot be
/// read or parsed is **not** that: read as empty, the next change would write
/// the emptiness back over the user's whole list. So it is an error, retried
/// briefly because on Windows a file being renamed over is unopenable for the
/// duration.
fn load(app: &AppHandle) -> anyhow::Result<Library> {
    use anyhow::Context;

    let path = library_file(app).ok_or_else(|| anyhow::anyhow!("the app has no config folder"))?;
    let mut attempts = 0;
    loop {
        let read = match fs::read_to_string(&path) {
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Ok(from_legacy(app));
            }
            read => read
                .with_context(|| format!("reading {}", path.display()))
                .and_then(|text| {
                    serde_json::from_str::<Library>(&text)
                        .with_context(|| format!("parsing {}", path.display()))
                }),
        };
        match read {
            Err(err) if attempts < 5 => {
                attempts += 1;
                eprintln!("lazuli: project list unreadable, retrying: {err:#}");
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(err) => return Err(err),
            Ok(mut library) => {
                library.tidy();
                return Ok(library);
            }
        }
    }
}

/// The list for showing. A list that cannot be read shows as empty for that
/// one paint, which is harmless because nothing reads it this way and then
/// writes it back.
pub fn read(app: &AppHandle) -> Library {
    load(app).unwrap_or_else(|_| Library::holding(Vec::new()))
}

/// Everything `recent.json` held.
fn from_legacy(app: &AppHandle) -> Library {
    let paths: Vec<PathBuf> = app
        .path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(LEGACY_FILE))
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    Library::holding(paths)
}

fn write(app: &AppHandle, library: &Library) {
    let Some(path) = library_file(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(library) {
        let _ = atomic::write(&path, text);
    }
}

/// Read, change, write. Every mutation goes through here so that none of them
/// can write a list the invariants do not hold for.
///
/// A list that could not be read is not written: the change is made to a copy
/// so the caller still gets an answer, and is lost, which is a thing the user
/// can do again — where writing it would lose every project they had listed.
pub fn update<T>(app: &AppHandle, change: impl FnOnce(&mut Library) -> T) -> T {
    let _held = LIBRARY.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Ok(mut library) = load(app).inspect_err(|err| {
        eprintln!("lazuli: project list not saved: {err:#}");
    }) else {
        return change(&mut read(app));
    };
    let outcome = change(&mut library);
    library.tidy();
    write(app, &library);
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(names: &[&str]) -> Vec<PathBuf> {
        names.iter().map(PathBuf::from).collect()
    }

    fn library() -> Library {
        Library::holding(paths(&["/a", "/b", "/c"]))
    }

    #[test]
    fn a_field_a_newer_build_wrote_survives_a_rewrite() {
        let text = r#"{ "tabs": [ { "name": "Projects", "projects": [], "colour": "blue" } ], "pinned": ["/a"] }"#;
        let mut library: Library = serde_json::from_str(text).expect("should parse");
        library.tidy();
        let back: serde_json::Value =
            serde_json::to_value(&library).expect("should serialise");
        assert_eq!(back["tabs"][0]["colour"], "blue");
        assert_eq!(back["pinned"][0], "/a");
    }

    #[test]
    fn projects_filed_under_several_tabs_become_one_list() {
        let text = r#"{ "tabs": [
            { "name": "Projects", "projects": ["/a", "/b"] },
            { "name": "Done", "projects": ["/c", "/a"] },
            { "name": "Empty", "projects": [] },
            { "name": "Later", "projects": ["/d"] }
        ] }"#;
        let mut library: Library = serde_json::from_str(text).expect("should parse");
        library.tidy();
        assert_eq!(library.projects(), paths(&["/a", "/b", "/c", "/d"]));
        // Still a file 0.4.0 can open.
        let back: serde_json::Value =
            serde_json::to_value(&library).expect("should serialise");
        assert_eq!(back["tabs"].as_array().map(Vec::len), Some(1));
        assert_eq!(back["tabs"][0]["projects"][3], "/d");
    }

    #[test]
    fn moving_a_row_down_lands_where_asked() {
        let mut library = library();
        library.insert(PathBuf::from("/a"), 1);
        assert_eq!(library.projects(), paths(&["/b", "/a", "/c"]));
    }

    #[test]
    fn opening_a_listed_project_does_not_move_it() {
        let mut library = library();
        assert!(!library.ensure(Path::new("/c")));
        assert!(library.ensure(Path::new("/d")));
        assert_eq!(library.projects(), paths(&["/d", "/a", "/b", "/c"]));
    }

    #[test]
    fn a_renamed_folder_keeps_its_place() {
        let mut library = library();
        library.replace_path(Path::new("/b"), PathBuf::from("/b2"));
        assert_eq!(library.projects(), paths(&["/a", "/b2", "/c"]));
        library.replace_path(Path::new("/c"), PathBuf::from("/a"));
        assert_eq!(library.projects(), paths(&["/b2", "/a"]));
    }
}
