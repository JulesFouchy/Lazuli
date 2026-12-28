//! Lazuli: a local-first project journal.
//!
//! A project is a folder on disk and nothing else. Everything the app knows is
//! re-read from that folder; see [`store`] for the read path and [`watch`] for
//! how external edits get noticed.

pub mod app_dirs;
pub mod atomic;
pub mod authors;
pub mod camera;
pub mod commands;
pub mod conflicts;
pub mod dates;
pub mod keys;
pub mod lang;
pub mod library;
pub mod locks;
pub mod model;
pub mod panics;
pub mod paths;
pub mod store;
pub mod theme;
pub mod thumbs;
pub mod transfer;
pub mod trashcan;
/// Desktop only. An app on a phone is updated by the store it came from, there
/// is no `tauri-plugin-updater` for either mobile platform, and Play forbids an
/// app updating itself by any other route. `Cargo.toml` filters the dependency
/// to the same targets, and `tauri.android.conf.json` asks for no updater
/// artifacts — three separate mechanisms saying the same thing, which is the
/// right number for something that must never ship to a phone.
#[cfg(desktop)]
pub mod updates;
pub mod watch;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Startup timing, printed in debug builds only. The gap from process start
    // to "started" is WebView2 coming up; "started" to "finished" is the page
    // and its module graph being served (by Vite, in a dev session). The page
    // itself logs when its script has run, so the whole black-window interval can be
    // split into who was waiting on what.
    let launched = std::time::Instant::now();
    panics::record();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .on_page_load(move |_webview, payload| {
            if cfg!(debug_assertions) {
                let what = match payload.event() {
                    tauri::webview::PageLoadEvent::Started => "started",
                    tauri::webview::PageLoadEvent::Finished => "finished",
                };
                eprintln!(
                    "lazuli: page load {what} at {} ms",
                    launched.elapsed().as_millis()
                );
            }
        });

    // Only on macOS and Linux does this do anything: a downloaded update is
    // applied as the window closes. On Windows it was applied at launch. A
    // link in the chain rather than a call from inside one, so that the chain
    // is shorter by exactly this where there is no updater to run.
    #[cfg(desktop)]
    let builder = builder.on_window_event(updates::on_window_event);

    builder
        .setup(|app| {
            if let Ok(dir) = app_dirs::config(app.handle()) {
                panics::log_into(dir);
            }
            #[cfg(desktop)]
            desktop_setup(app)?;
            Ok(())
        })
        .manage(commands::AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::open_project,
            commands::create_project,
            commands::new_project_target,
            commands::close_project,
            commands::peek_project,
            commands::listed_projects,
            commands::add_project,
            commands::move_project,
            commands::forget_project,
            commands::restore_listing,
            commands::rename_project,
            commands::trash_project,
            commands::restore_project,
            commands::resolve_conflict,
            commands::trash_contents,
            commands::restore_trashed,
            commands::deleted_projects,
            commands::restore_deleted_project,
            commands::my_profile,
            commands::set_my_name,
            commands::set_my_avatar,
            commands::clear_my_avatar,
            commands::set_project_name,
            commands::set_cover,
            commands::set_date_format,
            commands::show_spelling_suggestions,
            commands::today,
            commands::draft_entry,
            commands::create_entry,
            commands::update_entry,
            commands::set_day_order,
            commands::import_images,
            commands::import_image_bytes,
            commands::trash_image,
            commands::trash_entry,
            commands::paste_entry,
            commands::undo_delete,
            commands::rescan_now,
            commands::startup_project,
            commands::default_projects_dir,
            commands::set_theme_preference,
            commands::set_my_name_here,
            commands::my_name_here,
            commands::unclaimed_authors,
            commands::other_authors,
            commands::has_shared_project,
            commands::claim_author,
            lang::set_language,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lazuli");
}

/// Everything the app needs at launch that only a desktop has.
///
/// The window is built here rather than declared in `tauri.conf.json`, because
/// its frame theme and background colour have to be known at creation: set
/// afterwards, each one repaints the window in front of the user, and hiding it
/// meanwhile only turns the flicker into a window that appears, vanishes and
/// appears again. A phone has no frame to dress, no size to ask for and no
/// second window to distinguish, so there the window is declared in
/// `tauri.android.conf.json` and none of this runs.
#[cfg(desktop)]
fn desktop_setup(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    // Registered here rather than in the builder chain because the crate is
    // only a dependency on desktop targets — see `Cargo.toml`.
    app.handle()
        .plugin(tauri_plugin_updater::Builder::new().build())?;

    // Before the window: on Windows this is where a downloaded update is
    // applied, and it must happen while there is nothing on screen to close.
    // See `updates.rs`.
    updates::at_launch(app.handle());

    let dress = theme::dress_for(&commands::appearance_preference(app.handle()));
    // "main" is the label the capabilities file grants permissions to.
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Lazuli")
        .icon(icon()?)?
        .inner_size(1100.0, 820.0)
        .min_inner_size(640.0, 480.0)
        .maximized(true)
        // The bar that minimises, maximises and closes the window is drawn by
        // the page — see `src/titlebar.ts`. Only the caption goes: the resize
        // frame is a separate window style, so edges, corners and Aero snap all
        // still work.
        .decorations(false)
        // Hidden only for the length of the dance below.
        .visible(false)
        .theme(dress.theme)
        .background_color(dress.background)
        .build()?;

    // An undecorated window gets its resize edges from an overlay child window
    // Tauri puts along its border (`TAURI_DRAG_RESIZE_BORDERS`), and a maximised
    // window should have none — there is nothing to resize. Created maximised,
    // it keeps one: the top four pixels of the client area are covered, the page
    // is never told the pointer is in them, and so the title bar can never be
    // hovered into view, which is the only gesture that reveals it. Maximising
    // the window again collapses the overlay, and nothing else measured does.
    //
    // Hence the hidden window: this is the restore-and-maximise the user would
    // otherwise have to do by hand, done before there is anything on screen to
    // see it happen.
    window.unmaximize()?;
    window.maximize()?;
    window.show()?;

    // Before anything can ask: the webview answers permission questions itself,
    // and the page is free to ask from its first frame.
    camera::allow(&window);

    // Looks for a newer version a few seconds from now, downloads it in the
    // background if there is one, and says nothing.
    updates::start(app.handle().clone());
    Ok(())
}

/// The window's icon — its taskbar button, and Alt-Tab.
///
/// Given explicitly rather than left to the executable's own icon resource.
/// That resource is embedded by the build script, which only re-runs when
/// `tauri.conf.json` changes — replace the files in `icons/` alone and the
/// binary keeps the icon it was first built with, which is exactly how the old
/// one survived the rename. This reads the PNG the icons were generated from,
/// so the window cannot disagree with the folder.
#[cfg(desktop)]
fn icon() -> tauri::Result<tauri::image::Image<'static>> {
    tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png"))
}
