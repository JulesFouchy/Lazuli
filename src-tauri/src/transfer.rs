//! Pasting an entry: a copy of it, or the entry itself, into a project.
//!
//! Both take the whole folder, every picture included, and both bring the
//! author's record along, since a card needs one to put a name to.

use anyhow::{bail, Context, Result};
use chrono::{DateTime, FixedOffset};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

use crate::authors;
use crate::lang::say;
use crate::store::{self, ENTRY_FILE};
use crate::trashcan;

/// An entry moved from one project to another, as undoing it needs it.
#[derive(Debug, Clone)]
pub struct Moved {
    /// The project it came from.
    from: PathBuf,
    /// What it was called there.
    was: String,
    /// What it is called now, which differs only when the project it went to
    /// already had an entry by its id.
    pub id: String,
    /// Its place in its day, which meant something only among the entries it
    /// left.
    order: Option<u32>,
}

/// Copy entry `id` of the project at `from` into the one at `to`, which may be
/// the same, returning the copy's id.
///
/// It keeps its day and its author, and is as new as `now` among the entries
/// sharing that day.
pub fn copy_entry(from: &Path, id: &str, to: &Path, now: DateTime<FixedOffset>) -> Result<String> {
    let source = existing(from, id)?;
    let (mut frontmatter, text) = store::read_entry_file(&source.join(ENTRY_FILE))?;
    // Written down, because an entry without a `date:` gets its day from
    // `created`, which is about to change.
    frontmatter.date = Some(frontmatter.journal_date());
    frontmatter.created = now;
    frontmatter.order = None;

    let copy = Uuid::new_v4().to_string();
    fill(&source, &store::entry_dir(to, &copy), |folder| {
        store::write_entry_file(folder, &frontmatter, &text)
    })?;
    if let Some(author) = &frontmatter.author {
        authors::carry(from, to, author);
    }
    Ok(copy)
}

/// Move entry `id` out of the project at `from` and into the one at `to`.
pub fn move_entry(from: &Path, id: &str, to: &Path) -> Result<Moved> {
    let source = existing(from, id)?;
    // A copy of a project made by hand has entries by the same ids.
    let new_id = if store::entry_dir(to, id).exists() {
        Uuid::new_v4().to_string()
    } else {
        id.to_owned()
    };
    // One that does not parse is moved as it is.
    let frontmatter = store::read_entry_file(&source.join(ENTRY_FILE))
        .ok()
        .map(|(frontmatter, _)| frontmatter);

    let destination = store::entry_dir(to, &new_id);
    move_folder(from, &source, &destination)?;

    let order = frontmatter.as_ref().and_then(|read| read.order);
    if order.is_some() {
        set_order(&destination, None);
    }
    if let Some(author) = frontmatter.and_then(|read| read.author) {
        authors::carry(from, to, &author);
    }
    Ok(Moved {
        from: from.to_owned(),
        was: id.to_owned(),
        id: new_id,
        order,
    })
}

/// Put an entry [`move_entry`] moved into `root` back where it came from.
pub fn move_back(root: &Path, moved: &Moved) -> Result<()> {
    let source = existing(root, &moved.id)?;
    // Without this, a project deleted or renamed since would come back as a
    // folder holding one entry.
    if !store::is_project(&moved.from) {
        bail!("{} is no longer a project", moved.from.display());
    }
    let destination = store::entry_dir(&moved.from, &moved.was);
    if destination.exists() {
        bail!("{} already exists", destination.display());
    }
    move_folder(root, &source, &destination)?;
    if moved.order.is_some() {
        set_order(&destination, moved.order);
    }
    Ok(())
}

/// The folder of an entry that is there to be taken.
fn existing(root: &Path, id: &str) -> Result<PathBuf> {
    let dir = store::entry_dir(root, id);
    if !dir.join(ENTRY_FILE).is_file() {
        bail!(say(
            "the entry is no longer where it was",
            "l’entrée n’est plus là où elle était",
        ));
    }
    Ok(dir)
}

/// Best effort: the entry has already moved, and losing its place in the day
/// is no reason to report that it has not.
fn set_order(folder: &Path, order: Option<u32>) {
    let Ok((mut frontmatter, text)) = store::read_entry_file(&folder.join(ENTRY_FILE)) else {
        return;
    };
    frontmatter.order = order;
    let _ = store::write_entry_file(folder, &frontmatter, &text);
}

/// Move an entry's folder, `root` being the project it is leaving.
///
/// A rename wherever one can do it. Between two drives the folder is copied,
/// and the original goes to its project's trash rather than being removed: that
/// is a single rename, so an original that something holds open stays whole.
fn move_folder(root: &Path, from: &Path, to: &Path) -> Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).with_context(|| format!("creating {}", parent.display()))?;
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    fill(from, to, |folder| {
        fs::copy(from.join(ENTRY_FILE), folder.join(ENTRY_FILE))?;
        Ok(())
    })?;
    if let Err(err) = trashcan::put(root, from, None) {
        // Still where it was, so the copy would make it two entries.
        let _ = fs::remove_dir_all(to);
        return Err(err);
    }
    Ok(())
}

/// Make the folder `to` out of everything in `from` but its `entry.md`, which
/// `write_entry` supplies.
///
/// That file goes last: a folder without one is not an entry, so neither a scan
/// nor another device ever meets an entry missing half its pictures.
fn fill(from: &Path, to: &Path, write_entry: impl FnOnce(&Path) -> Result<()>) -> Result<()> {
    let filled = (|| {
        fs::create_dir_all(to)?;
        for item in fs::read_dir(from)? {
            let item = item?;
            if item.file_name() != ENTRY_FILE {
                trashcan::copy_recursively(&item.path(), &to.join(item.file_name()))?;
            }
        }
        write_entry(to)
    })();
    if filled.is_err() {
        // Only ever what was copied just now.
        let _ = fs::remove_dir_all(to);
    }
    filled.with_context(|| format!("copying {} to {}", from.display(), to.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    struct TempDir(PathBuf);

    impl TempDir {
        /// A project of its own.
        fn project(label: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("lazuli-transfer-{label}-{}", Uuid::new_v4()));
            store::create_project(&path, label).expect("should create");
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn now() -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339("2026-12-28T15:00:00+01:00").expect("valid test timestamp")
    }

    /// An entry by Ann with a note, a place in its day, two pictures and a
    /// field this build does not know, and no `date:`. Its day is the 9th.
    fn write_entry(root: &Path) -> String {
        let id = Uuid::new_v4().to_string();
        let dir = store::entry_dir(root, &id);
        fs::create_dir_all(&dir).expect("should create");
        fs::write(
            dir.join(ENTRY_FILE),
            "---\ncreated: 2026-03-10T01:00:00+01:00\norder: 2\nimage: b.jpg\nauthor: ann\nmood: good\n---\n\nPlaned the top.\n",
        )
        .expect("should write");
        fs::write(dir.join("a.jpg"), "a").expect("should write");
        fs::write(dir.join("b.jpg"), "b").expect("should write");
        authors::publish(root, "ann", "Ann", None);
        id
    }

    fn the_9th() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 3, 9).expect("valid test date")
    }

    #[test]
    fn a_copy_is_a_second_entry_with_the_same_day_text_and_pictures() {
        let project = TempDir::project("copy");
        let id = write_entry(&project.0);

        let copy = copy_entry(&project.0, &id, &project.0, now()).expect("should copy");

        assert_ne!(copy, id);
        let read = store::read_project(&project.0).expect("should scan");
        assert_eq!(read.entries.len(), 2);
        for entry in &read.entries {
            assert_eq!(entry.journal_date, the_9th());
            assert_eq!(entry.text, "Planed the top.");
            assert_eq!(entry.images, ["a.jpg", "b.jpg"]);
            assert_eq!(entry.image.as_deref(), Some("b.jpg"));
        }
        let file = store::entry_dir(&project.0, &copy).join(ENTRY_FILE);
        let (frontmatter, _) = store::read_entry_file(&file).expect("should read");
        assert_eq!(frontmatter.order, None);
        assert_eq!(frontmatter.created, now());
        assert!(frontmatter.rest.contains_key("mood"));
    }

    #[test]
    fn a_moved_entry_leaves_one_project_for_the_other_with_its_author() {
        let (from, to) = (TempDir::project("from"), TempDir::project("to"));
        let id = write_entry(&from.0);

        let moved = move_entry(&from.0, &id, &to.0).expect("should move");

        assert_eq!(moved.id, id);
        assert!(!store::entry_dir(&from.0, &id).exists());
        let read = store::read_project(&to.0).expect("should scan");
        assert_eq!(read.entries.len(), 1);
        assert_eq!(read.entries[0].journal_date, the_9th());
        assert_eq!(read.entries[0].images, ["a.jpg", "b.jpg"]);
        assert_eq!(authors::read_all(&to.0)["ann"].name, "Ann");
        let file = store::entry_dir(&to.0, &id).join(ENTRY_FILE);
        let (frontmatter, _) = store::read_entry_file(&file).expect("should read");
        assert_eq!(frontmatter.order, None);
    }

    #[test]
    fn a_move_taken_back_leaves_the_entry_as_it_was() {
        let (from, to) = (TempDir::project("from"), TempDir::project("to"));
        let id = write_entry(&from.0);
        let moved = move_entry(&from.0, &id, &to.0).expect("should move");

        move_back(&to.0, &moved).expect("should move back");

        assert!(!store::entry_dir(&to.0, &id).exists());
        let dir = store::entry_dir(&from.0, &id);
        let (frontmatter, _) = store::read_entry_file(&dir.join(ENTRY_FILE)).expect("should read");
        assert_eq!(frontmatter.order, Some(2));
        assert!(dir.join("a.jpg").is_file());
    }

    #[test]
    fn moving_into_a_copy_of_the_project_replaces_nothing() {
        let (from, to) = (TempDir::project("from"), TempDir::project("to"));
        let id = write_entry(&from.0);
        let twin = store::entry_dir(&to.0, &id);
        trashcan::copy_recursively(&store::entry_dir(&from.0, &id), &twin).expect("should copy");

        let moved = move_entry(&from.0, &id, &to.0).expect("should move");

        assert_ne!(moved.id, id);
        let read = store::read_project(&to.0).expect("should scan");
        assert_eq!(read.entries.len(), 2);
    }

    #[test]
    fn an_entry_deleted_since_is_an_error_and_leaves_nothing_behind() {
        let (from, to) = (TempDir::project("from"), TempDir::project("to"));

        assert!(copy_entry(&from.0, "gone", &to.0, now()).is_err());
        assert!(move_entry(&from.0, "gone", &to.0).is_err());

        assert!(store::read_project(&to.0).expect("should scan").entries.is_empty());
    }

    #[test]
    fn a_name_chosen_for_one_project_stays_in_it() {
        let (from, to) = (TempDir::project("from"), TempDir::project("to"));
        let id = write_entry(&from.0);
        let profile = from.0.join(authors::AUTHORS_DIR).join("ann").join("profile.yaml");
        fs::write(&profile, "name: Ann\ndisplay_name: Captain\n").expect("should write");

        copy_entry(&from.0, &id, &to.0, now()).expect("should copy");

        assert_eq!(authors::read_all(&to.0)["ann"].display_name, None);
    }
}
