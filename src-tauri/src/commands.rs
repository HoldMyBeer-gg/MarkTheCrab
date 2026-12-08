#[cfg(desktop)]
use crate::menu;
use crate::settings::Settings;
use markdown_core::Format;
use std::borrow::Cow;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use tauri::{AppHandle, State};

/// Set while a Cmd+Q quit is in progress so the window-destroyed handler
/// knows to exit the app once the last window closes (see lib.rs).
pub static QUITTING: AtomicBool = AtomicBool::new(false);

pub struct AppState {
    pub settings: Mutex<Settings>,
    // The active file is per-window (keyed by window label) so each window
    // saves images relative to its own document, not whichever window most
    // recently set the path.
    pub current_file: Mutex<HashMap<String, Option<String>>>,
    pub pending_open_file: Mutex<Option<String>>,
}

#[tauri::command]
pub fn take_pending_open_file(state: State<AppState>) -> Option<String> {
    state.pending_open_file.lock().unwrap().take()
}

#[tauri::command]
pub fn render_markdown(text: &str) -> String {
    markdown_core::render_markdown(text)
}

/// `[html, css]`: the preview HTML and the CSS from the document's own
/// `<style>` blocks, which the frontend scopes to the preview.
///
/// `format` is a `markdown_core::Format` name; left out, it's Markdown.
#[tauri::command]
pub fn render_document(text: &str, format: Option<String>) -> (String, String) {
    let doc = markdown_core::render_as(text, named_format(format));
    (doc.html, doc.css)
}

fn named_format(name: Option<String>) -> Format {
    name.as_deref().map(Format::from_name).unwrap_or_default()
}

// Lets the frontend branch its file UI by target. iOS has no native
// save-as path picker and a sandboxed filesystem, so it swaps in an in-app
// filename prompt and writes into the app's Documents directory instead.
#[tauri::command]
pub fn platform() -> &'static str {
    if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

// Absolute path to the app's Documents directory. On iOS this is the only
// writable location for user files; desktop save-as doesn't use it.
#[tauri::command]
pub fn documents_dir(app: AppHandle) -> Result<String, String> {
    use tauri::Manager;
    app.path()
        .document_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_credits() -> String {
    markdown_core::credits()
}

/// Open the operating system's native emoji / character picker.
///
/// macOS exposes this directly (`orderFrontCharacterPalette:`, the panel
/// Cmd+Ctrl+Space summons), so we can give the user a click-to-open button.
/// Other platforms have no dependable way to raise their picker from a
/// webview, so this reports back and the frontend falls back to the built-in
/// `:shortcode` completion, which covers every platform anyway.
#[tauri::command]
pub fn open_emoji_picker(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        app.run_on_main_thread(|| {
            use objc2::MainThreadMarker;
            use objc2_app_kit::NSApplication;
            if let Some(mtm) = MainThreadMarker::new() {
                let ns_app = NSApplication::sharedApplication(mtm);
                ns_app.orderFrontCharacterPalette(None);
            }
        })
        .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("The native emoji picker is only available on macOS".to_string())
    }
}

#[tauri::command]
pub fn load_settings(state: State<AppState>) -> Settings {
    let settings = state.settings.lock().unwrap();
    settings.clone()
}

#[tauri::command]
pub fn save_settings(state: State<AppState>, settings: Settings) -> Result<(), String> {
    let mut current = state.settings.lock().unwrap();
    *current = settings;
    current.save()
}

#[tauri::command]
pub fn update_setting(state: State<AppState>, key: &str, value: &str) -> Result<(), String> {
    let mut settings = state.settings.lock().unwrap();
    match key {
        "theme" => settings.theme = value.to_string(),
        "custom_css" => settings.custom_css = value.to_string(),
        "font_family" => settings.font_family = value.to_string(),
        "preview_font" => settings.preview_font = value.to_string(),
        "font_size" => {
            settings.font_size = value
                .parse()
                .map_err(|e: std::num::ParseIntError| e.to_string())?
        }
        "line_numbers" => settings.line_numbers = value == "true",
        "word_wrap" => settings.word_wrap = value == "true",
        "live_preview" => settings.live_preview = value == "true",
        "night_mode" => settings.night_mode = value == "true",
        "show_toolbar" => settings.show_toolbar = value == "true",
        "show_statusbar" => settings.show_statusbar = value == "true",
        "vertical_layout" => settings.vertical_layout = value == "true",
        "zoom_level" => {
            settings.zoom_level = value
                .parse()
                .map_err(|e: std::num::ParseFloatError| e.to_string())?
        }
        "rtl" => settings.rtl = value == "true",
        "spellcheck" => settings.spellcheck = value == "true",
        "emoji" => settings.emoji = value == "true",
        "show_mascot" => settings.show_mascot = value == "true",
        "mascot_animations" => settings.mascot_animations = value == "true",
        _ => return Err(format!("Unknown setting: {key}")),
    }
    settings.save()
}

#[tauri::command]
pub fn read_file(path: &str) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_file(path: &str, content: &str) -> Result<(), String> {
    fs::write(path, for_disk(path, content).as_ref()).map_err(|e| e.to_string())
}

/// `content` as it should be written to `path`: trailing whitespace trimmed,
/// unless the file's format gives it meaning.
fn for_disk<'a>(path: &str, content: &'a str) -> Cow<'a, str> {
    if Format::from_path(path).keeps_trailing_whitespace() {
        Cow::Borrowed(content)
    } else {
        Cow::Owned(trim_trailing_whitespace(content))
    }
}

fn mtime_ms(meta: &std::fs::Metadata) -> Result<u64, String> {
    meta.modified()
        .map_err(|e| e.to_string())?
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())
        .map(|d| d.as_millis() as u64)
}

#[tauri::command]
pub fn read_file_with_mtime(path: &str) -> Result<(String, u64), String> {
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    Ok((content, mtime_ms(&meta)?))
}

#[tauri::command]
pub fn write_file_with_mtime(path: &str, content: &str) -> Result<u64, String> {
    fs::write(path, for_disk(path, content).as_ref()).map_err(|e| e.to_string())?;
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    mtime_ms(&meta)
}

fn trim_trailing_whitespace(content: &str) -> String {
    let mut out = content
        .lines()
        .map(|l| l.trim_end())
        .collect::<Vec<_>>()
        .join("\n");
    if content.ends_with('\n') {
        out.push('\n');
    }
    out
}

// Returns the current mtime for a path, or None if the file no longer
// exists (e.g. moved or deleted externally while open).
/// Whether two paths name the same file on disk, however they're spelled
/// (case on Windows/macOS, `\\` vs `/`, `\\?\\` prefixes, `..`, symlinks).
/// If either can't be opened (deleted, never saved), compare the strings.
#[tauri::command]
pub fn same_file(a: &str, b: &str) -> bool {
    same_file::is_same_file(a, b).unwrap_or(a == b)
}

#[tauri::command]
pub fn stat_mtime(path: &str) -> Result<Option<u64>, String> {
    match fs::metadata(path) {
        Ok(meta) => Ok(Some(mtime_ms(&meta)?)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// Closing a window is desktop-only; mobile apps don't destroy windows.
// The stub keeps the command callable from the frontend everywhere.
#[cfg(desktop)]
#[tauri::command]
pub fn confirm_close(window: tauri::Window) {
    let _ = window.destroy();
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn confirm_close() {}

// Opening a window is desktop-only. The frontend's Cmd+N keydown invokes
// this because the native menu accelerator is preempted by the webview when
// the editor has focus, so the keyboard path can't rely on the menu.
// Must be async: a synchronous command that creates a window deadlocks
// WebView2 on Windows (tauri-apps/wry#583), leaving a blank window that
// ignores Close. The menu's New Window runs on the event loop and is fine.
#[cfg(desktop)]
#[tauri::command]
pub async fn new_window(app: AppHandle) {
    menu::new_window(&app);
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn new_window() {}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    // Close every window so each runs its own unsaved-changes guard. The app
    // exits once the last window is destroyed (handled in lib.rs). Closing
    // (not exiting) avoids losing unsaved work in non-focused windows.
    #[cfg(desktop)]
    {
        use tauri::Manager;
        QUITTING.store(true, std::sync::atomic::Ordering::SeqCst);
        let windows = app.webview_windows();
        if windows.is_empty() {
            app.exit(0);
            return;
        }
        for (_, window) in windows {
            let _ = window.close();
        }
    }
    #[cfg(not(desktop))]
    app.exit(0);
}

// The native recent-files menu is a desktop-only concept. On mobile the
// command still exists (the frontend calls it) but does nothing, so the
// invoke handler list stays identical across every target.
#[cfg(desktop)]
#[tauri::command]
pub fn refresh_recent_menu(app: AppHandle) -> Result<(), String> {
    menu::refresh(&app).map_err(|e| e.to_string())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn refresh_recent_menu() -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub fn set_current_file(
    app: AppHandle,
    window: tauri::Window,
    state: State<AppState>,
    path: Option<String>,
) {
    {
        let mut current = state.current_file.lock().unwrap();
        current.insert(window.label().to_string(), path.clone());
    }
    if let Some(ref p) = path {
        allow_asset_dir_for(&app, Path::new(p));
        let mut settings = state.settings.lock().unwrap();
        settings.add_recent_file(p);
        settings.save().ok();
    }
}

/// The asset protocol scope starts at a few well-known user folders; opening
/// a document extends it to that document's folder so relative and sibling
/// images render, without exposing the whole disk to a crafted .md.
fn allow_asset_dir_for(app: &AppHandle, file: &Path) {
    use tauri::Manager;
    if let Some(dir) = file.parent() {
        if dir.as_os_str().is_empty() {
            return;
        }
        app.asset_protocol_scope().allow_directory(dir, true).ok();
    }
}

#[tauri::command]
pub fn get_current_file(window: tauri::Window, state: State<AppState>) -> Option<String> {
    state
        .current_file
        .lock()
        .unwrap()
        .get(window.label())
        .cloned()
        .flatten()
}

#[tauri::command]
pub fn export_html(
    markdown_text: &str,
    styled: bool,
    theme: &str,
    custom_css: &str,
    format: Option<String>,
) -> String {
    let format = named_format(format);
    markdown_core::export_html_as(markdown_text, format, styled, theme, custom_css)
}

/// Save image bytes to an `images/` directory next to the current markdown file.
/// Returns the relative path suitable for embedding in markdown.
#[tauri::command]
pub fn save_image(
    app: AppHandle,
    window: tauri::Window,
    state: State<AppState>,
    image_data: Vec<u8>,
    filename: String,
) -> Result<String, String> {
    let current = {
        let map = state.current_file.lock().unwrap();
        map.get(window.label()).cloned().flatten()
    };
    let base_dir = match current.as_deref() {
        Some(path) => Path::new(path)
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from(".")),
        None => dirs::document_dir().unwrap_or_else(|| PathBuf::from(".")),
    };
    allow_asset_dir_for(&app, &base_dir.join("images").join("x"));

    // The webview supplies the name; keep only its final component so a
    // crafted "../x" can't write outside images/.
    let filename = Path::new(&filename)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty() && *n != "." && *n != "..")
        .ok_or_else(|| "invalid image filename".to_string())?
        .to_string();

    let images_dir = base_dir.join("images");
    fs::create_dir_all(&images_dir).map_err(|e| e.to_string())?;

    // Avoid overwriting: append a number if file exists
    let mut dest = images_dir.join(&filename);
    if dest.exists() {
        let stem = Path::new(&filename)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        let ext = Path::new(&filename)
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default();
        let mut n = 1u32;
        loop {
            dest = images_dir.join(format!("{stem}_{n}{ext}"));
            if !dest.exists() {
                break;
            }
            n += 1;
        }
    }

    fs::write(&dest, &image_data).map_err(|e| e.to_string())?;

    // Return relative path from the markdown file's directory
    let relative = format!("images/{}", dest.file_name().unwrap().to_string_lossy());
    Ok(relative)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn render_document_follows_the_named_format() {
        let (html, _) = render_document("MARA\nHello.", Some("fountain".to_string()));
        assert!(html.contains("fountain-character"), "{html}");
        let (html, _) = render_document("# Hi", None);
        assert!(html.contains("<h1"), "{html}");
    }

    #[test]
    fn export_follows_the_named_format() {
        let fountain = Some("fountain".to_string());
        let html = export_html("MARA\nHello.", false, "github", "", fountain);
        assert!(html.contains("fountain-character"), "{html}");
        let html = export_html("# Hi", false, "github", "", None);
        assert!(html.contains("<h1"), "{html}");
    }

    #[test]
    fn saving_markdown_trims_trailing_whitespace() {
        let d = tmp_dir("trim-md");
        let f = d.join("note.md");
        write_file(f.to_str().unwrap(), "one  \ntwo\t\n").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "one\ntwo\n");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn saving_fountain_keeps_the_two_space_lines_it_relies_on() {
        let d = tmp_dir("keep-fountain");
        let script = "DEALER\nTen.\n  \nFour.\n";

        let f = d.join("scene.fountain");
        write_file(f.to_str().unwrap(), script).unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), script);

        let g = d.join("scene2.FOUNTAIN");
        write_file_with_mtime(g.to_str().unwrap(), script).unwrap();
        assert_eq!(fs::read_to_string(&g).unwrap(), script);
        let _ = fs::remove_dir_all(&d);
    }

    fn tmp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mtc-same-file-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(d.join("sub")).unwrap();
        d
    }

    #[test]
    fn same_file_sees_through_different_spellings() {
        let d = tmp_dir("spell");
        let f = d.join("note.md");
        fs::write(&f, "x").unwrap();
        let roundabout = d.join("sub").join("..").join("note.md");
        assert!(same_file(f.to_str().unwrap(), roundabout.to_str().unwrap()));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn different_files_are_different() {
        let d = tmp_dir("diff");
        fs::write(d.join("a.md"), "a").unwrap();
        fs::write(d.join("b.md"), "b").unwrap();
        assert!(!same_file(
            d.join("a.md").to_str().unwrap(),
            d.join("b.md").to_str().unwrap()
        ));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn a_missing_file_falls_back_to_comparing_the_strings() {
        let d = tmp_dir("missing");
        let p = d.join("gone.md");
        let p = p.to_str().unwrap();
        assert!(same_file(p, p));
        assert!(!same_file(p, d.join("other.md").to_str().unwrap()));
        let _ = fs::remove_dir_all(&d);
    }
}
