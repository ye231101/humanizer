mod history;
mod humanizer;
mod settings;
mod storage;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, Theme, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_window_state::StateFlags;
use tokio::sync::oneshot;

use history::{Entry, History, Listing, Stats};
use humanizer::RewriteOptions;
use settings::Settings;

const MAIN_WINDOW: &str = "main";
const SETTINGS_WINDOW: &str = "settings";
const TRAY_MENU_WINDOW: &str = "tray-menu";
/// Transparent space around the tray menu for its shadow, as in app.css.
const TRAY_MENU_MARGIN: f64 = 16.0;
/// Error string the UI recognises as a user cancellation.
const CANCELLED: &str = "cancelled";
const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;

struct Inflight {
    id: u64,
    cancel: oneshot::Sender<()>,
}

struct AppState {
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    history: Mutex<History>,
    client: reqwest::Client,
    inflight: Mutex<Option<Inflight>>,
    next_request: AtomicU64,
    /// Set once the main window was closed to the tray.
    main_closed: AtomicBool,
    /// Logical size of the tray menu, without its margin.
    tray_menu_size: Mutex<(f64, f64)>,
}

type CmdResult<T> = Result<T, String>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ----------------------------------------------------------------- settings

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    lock(&state.settings).clone()
}

/// Merges a partial settings object, saves it and broadcasts the result.
#[tauri::command]
fn update_settings(app: AppHandle, state: State<'_, AppState>, patch: serde_json::Value) -> CmdResult<Settings> {
    let (updated, previous) = {
        let mut current = lock(&state.settings);
        let updated = current.merged(&patch);
        if updated == *current {
            return Ok(updated);
        }
        settings::save(&state.settings_path, &updated)?;
        let previous = std::mem::replace(&mut *current, updated.clone());
        (updated, previous)
    };

    if updated.theme != previous.theme {
        // Native title bars follow the chosen theme too.
        for window in app.webview_windows().values() {
            let _ = window.set_theme(updated.window_theme());
        }
    }
    if updated.history_limit != previous.history_limit && lock(&state.history).trim_and_save(updated.history_limit)? {
        let _ = app.emit("history-changed", ());
    }
    let _ = app.emit("settings-changed", &updated);
    Ok(updated)
}

// ----------------------------------------------------------------- humanize

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HumanizeResponse {
    output: String,
    ai_score: Option<f64>,
    duration_ms: u64,
    words_in: usize,
    words_out: usize,
    history_id: Option<String>,
    warning: Option<String>,
    /// The (validated) options the text was humanized with.
    options: RewriteOptions,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    attempt: u32,
    max_attempts: u32,
    reason: String,
}

#[tauri::command]
async fn humanize(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    text: String,
    options: Option<RewriteOptions>,
) -> CmdResult<HumanizeResponse> {
    if text.trim().is_empty() {
        return Err("Enter some text to humanize first.".into());
    }
    let options = options.unwrap_or_default().sanitized();

    let request_id = state.next_request.fetch_add(1, Ordering::Relaxed);
    let (cancel_tx, cancel_rx) = oneshot::channel::<()>();
    // Replacing an older request drops its sender, which cancels it.
    *lock(&state.inflight) = Some(Inflight { id: request_id, cancel: cancel_tx });

    let started = Instant::now();
    let label = window.label().to_owned();
    let progress_app = app.clone();
    let work = humanizer::humanize(&state.client, &text, &options, move |attempt, reason| {
        let progress = Progress { attempt, max_attempts: humanizer::MAX_ATTEMPTS, reason: reason.to_owned() };
        let _ = progress_app.emit_to(label.as_str(), "humanize-progress", progress);
    });
    let result = tokio::select! {
        result = work => Some(result),
        _ = cancel_rx => None,
    };
    {
        let mut slot = lock(&state.inflight);
        if slot.as_ref().is_some_and(|inflight| inflight.id == request_id) {
            *slot = None;
        }
    }

    let outcome = match result {
        None => return Err(CANCELLED.into()),
        Some(Err(message)) => return Err(message),
        Some(Ok(outcome)) => outcome,
    };
    let duration_ms = started.elapsed().as_millis() as u64;
    let mut warning = (outcome.missing_segments > 0).then(|| {
        format!(
            "{} protected code segment(s) were dropped by the service and could not be restored.",
            outcome.missing_segments
        )
    });

    let (save_history, limit) = {
        let settings = lock(&state.settings);
        (settings.save_history, settings.history_limit)
    };
    let mut history_id = None;
    if save_history {
        let entry = Entry::new(text.clone(), outcome.text.clone(), outcome.ai_score, duration_ms, options.clone());
        let id = entry.id.clone();
        let saved = lock(&state.history).add(entry, limit);
        match saved {
            Ok(()) => {
                history_id = Some(id);
                let _ = app.emit("history-changed", ());
            }
            Err(err) => warning = Some(err),
        }
    }

    Ok(HumanizeResponse {
        words_in: humanizer::word_count(&text),
        words_out: humanizer::word_count(&outcome.text),
        output: outcome.text,
        ai_score: outcome.ai_score,
        duration_ms,
        history_id,
        warning,
        options,
    })
}

#[tauri::command]
fn cancel_humanize(state: State<'_, AppState>) {
    if let Some(inflight) = lock(&state.inflight).take() {
        let _ = inflight.cancel.send(());
    }
}

// ------------------------------------------------------------------ history

#[tauri::command]
fn history_list(state: State<'_, AppState>, query: Option<String>, starred_only: Option<bool>) -> Listing {
    lock(&state.history).list(query.as_deref().unwrap_or_default(), starred_only.unwrap_or(false))
}

#[tauri::command]
fn history_stats(state: State<'_, AppState>) -> Stats {
    lock(&state.history).stats()
}

#[tauri::command]
fn history_get(state: State<'_, AppState>, id: String) -> CmdResult<Entry> {
    lock(&state.history).get(&id).ok_or_else(|| "This history entry no longer exists.".into())
}

#[tauri::command]
fn history_all(state: State<'_, AppState>) -> Vec<Entry> {
    lock(&state.history).all()
}

/// Deletes an entry and returns it so the UI can offer "Undo".
#[tauri::command]
fn history_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Option<Entry>> {
    let removed = lock(&state.history).delete(&id)?;
    if removed.is_some() {
        let _ = app.emit("history-changed", ());
    }
    Ok(removed)
}

#[tauri::command]
fn history_restore(app: AppHandle, state: State<'_, AppState>, entry: Entry) -> CmdResult<()> {
    lock(&state.history).restore(entry)?;
    let _ = app.emit("history-changed", ());
    Ok(())
}

#[tauri::command]
fn history_set_starred(app: AppHandle, state: State<'_, AppState>, id: String, starred: bool) -> CmdResult<()> {
    let changed = lock(&state.history).set_starred(&id, starred)?;
    if changed {
        let _ = app.emit("history-changed", ());
    }
    Ok(())
}

#[tauri::command]
fn history_clear(app: AppHandle, state: State<'_, AppState>, keep_starred: bool) -> CmdResult<usize> {
    let removed = lock(&state.history).clear(keep_starred)?;
    if removed > 0 {
        let _ = app.emit("history-changed", ());
    }
    Ok(removed)
}

// -------------------------------------------------------------------- files

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedFile {
    name: String,
    contents: String,
}

#[tauri::command]
async fn open_text_file(window: WebviewWindow) -> CmdResult<Option<OpenedFile>> {
    let (tx, rx) = oneshot::channel::<Option<FilePath>>();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Open a text file")
        .pick_file(move |path| {
            let _ = tx.send(path);
        });
    let Some(path) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    read_text(&path).map(Some)
}

/// Reads a file the user dropped onto the window.
#[tauri::command]
async fn read_text_file(path: String) -> CmdResult<OpenedFile> {
    read_text(Path::new(&path))
}

fn read_text(path: &Path) -> CmdResult<OpenedFile> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    let meta = std::fs::metadata(path).map_err(|e| format!("Couldn't open {name}: {e}"))?;
    if meta.is_dir() {
        return Err(format!("“{name}” is a folder, not a text file."));
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(format!("“{name}” is too large (the limit is 5 MB)."));
    }
    let bytes = std::fs::read(path).map_err(|e| format!("Couldn't read {name}: {e}"))?;
    let contents = decode_text(&bytes).ok_or_else(|| format!("“{name}” doesn't look like a plain-text file."))?;
    Ok(OpenedFile { name, contents })
}

/// UTF-8 (with or without BOM) or BOM-marked UTF-16; rejects binary files.
fn decode_text(bytes: &[u8]) -> Option<String> {
    fn utf16(bytes: &[u8], unit: fn([u8; 2]) -> u16) -> String {
        let units: Vec<u16> = bytes.chunks_exact(2).map(|c| unit([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return Some(utf16(rest, u16::from_le_bytes));
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return Some(utf16(rest, u16::from_be_bytes));
    }
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if bytes.iter().take(8192).any(|b| *b == 0) {
        return None;
    }
    Some(String::from_utf8_lossy(bytes).into_owned())
}

/// Asks where to save and writes `contents`. Returns the file name, or None
/// if the user cancelled.
#[tauri::command]
async fn save_text_file(window: WebviewWindow, default_name: String, contents: String) -> CmdResult<Option<String>> {
    let ext = Path::new(&default_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("txt")
        .to_ascii_lowercase();
    let (label, extensions): (&str, &[&str]) = match ext.as_str() {
        "md" => ("Markdown", &["md"]),
        "json" => ("JSON", &["json"]),
        _ => ("Text", &["txt"]),
    };
    let (tx, rx) = oneshot::channel::<Option<FilePath>>();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(&default_name)
        .add_filter(label, extensions)
        .save_file(move |path| {
            let _ = tx.send(path);
        });
    let Some(path) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, contents).map_err(|e| format!("Couldn't save the file: {e}"))?;
    Ok(Some(path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
}

// ---------------------------------------------------------------- clipboard

#[tauri::command]
fn copy_text(app: AppHandle, text: String) -> CmdResult<()> {
    app.clipboard().write_text(text).map_err(|e| format!("Couldn't copy to the clipboard: {e}"))
}

#[tauri::command]
fn paste_text(app: AppHandle) -> CmdResult<String> {
    app.clipboard().read_text().map_err(|_| "The clipboard doesn't contain any text.".to_string())
}

// ------------------------------------------------------------------ windows

/// Windows start hidden and are shown once the page has applied the theme,
/// so there is no flash of the wrong colors.
#[tauri::command]
fn window_ready(window: WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
async fn open_settings(app: AppHandle) -> CmdResult<()> {
    if let Some(window) = app.get_webview_window(SETTINGS_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    const WIDTH: f64 = 600.0;
    const HEIGHT: f64 = 680.0;
    let theme = lock(&app.state::<AppState>().settings).window_theme();
    let mut builder = WebviewWindowBuilder::new(&app, SETTINGS_WINDOW, WebviewUrl::App("settings.html".into()))
        .title("Settings")
        .inner_size(WIDTH, HEIGHT)
        .min_inner_size(480.0, 420.0)
        .minimizable(false)
        .maximizable(false)
        .theme(theme)
        .visible(false);
    match app.get_webview_window(MAIN_WINDOW) {
        Some(main) => {
            builder = match centered_on(&main, WIDTH, HEIGHT) {
                Some((x, y)) => builder.position(x, y),
                None => builder.center(),
            };
            builder = builder.parent(&main).map_err(|e| e.to_string())?;
        }
        None => builder = builder.center(),
    }
    let window = builder.build().map_err(|e| e.to_string())?;
    show_if_not_ready(window);
    Ok(())
}

fn centered_on(parent: &WebviewWindow, width: f64, height: f64) -> Option<(f64, f64)> {
    if parent.is_minimized().unwrap_or(false) {
        return None;
    }
    let scale = parent.scale_factor().ok()?;
    let pos = parent.outer_position().ok()?.to_logical::<f64>(scale);
    let size = parent.outer_size().ok()?.to_logical::<f64>(scale);
    Some((pos.x + (size.width - width) / 2.0, pos.y + (size.height - height) / 2.0))
}

/// Safety net: show the window even if the page never reports ready.
fn show_if_not_ready(window: WebviewWindow) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        // Hidden because the user already closed it, not because it is stuck.
        if window.label() == MAIN_WINDOW && window.state::<AppState>().main_closed.load(Ordering::Relaxed) {
            return;
        }
        if !window.is_visible().unwrap_or(true) {
            let _ = window.show();
        }
    });
}

/// Brings the main window back from the tray, the taskbar or behind other windows.
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Hides the main window, leaving the app running in the tray.
fn hide_to_tray(app: &AppHandle) {
    app.state::<AppState>().main_closed.store(true, Ordering::Relaxed);
    if let Some(settings) = app.get_webview_window(SETTINGS_WINDOW) {
        let _ = settings.close();
    }
    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        let _ = main.hide();
    }
}

/// Left click opens the app; right click shows the Open / Exit menu.
fn create_tray(app: &AppHandle, theme: Option<Theme>) -> tauri::Result<()> {
    // A native menu can't follow the app's theme, so the menu is a small
    // window, created up front so that it opens instantly.
    WebviewWindowBuilder::new(app, TRAY_MENU_WINDOW, WebviewUrl::App("tray-menu.html".into()))
        .title("Humanizer menu")
        .inner_size(200.0, 120.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .theme(theme)
        .visible(false)
        .build()?;

    let mut tray = TrayIconBuilder::new().tooltip("Humanizer").on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click { button, button_state: MouseButtonState::Up, position, .. } = event {
            match button {
                MouseButton::Left => show_main_window(tray.app_handle()),
                MouseButton::Right => show_tray_menu(tray.app_handle(), position),
                _ => {}
            }
        }
    });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Opens the tray menu next to the cursor, inside the monitor's work area.
fn show_tray_menu(app: &AppHandle, cursor: PhysicalPosition<f64>) {
    let Some(window) = app.get_webview_window(TRAY_MENU_WINDOW) else {
        return;
    };
    let monitor = app.monitor_from_point(cursor.x, cursor.y).ok().flatten();
    let Some(monitor) = monitor.or_else(|| app.primary_monitor().ok().flatten()) else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let (width, height) = *lock(&app.state::<AppState>().tray_menu_size);
    let (width, height, margin) = (width * scale, height * scale, TRAY_MENU_MARGIN * scale);
    let x = menu_offset(cursor.x, width, area.position.x.into(), area.size.width.into());
    let y = menu_offset(cursor.y, height, area.position.y.into(), area.size.height.into());

    // Move first: changing monitors can rescale the window.
    let _ = window.set_position(PhysicalPosition::new((x - margin).round() as i32, (y - margin).round() as i32));
    let _ = window.set_size(PhysicalSize::new(
        (width + 2.0 * margin).ceil() as u32,
        (height + 2.0 * margin).ceil() as u32,
    ));
    let _ = window.show();
    let _ = window.set_focus();
}

/// Where a menu of `size` starts along one axis: after the cursor if it fits
/// there, otherwise before it, and always within the area.
fn menu_offset(cursor: f64, size: f64, area_start: f64, area_size: f64) -> f64 {
    let last = area_start + area_size - size;
    let start = if cursor <= last { cursor } else { cursor - size };
    start.min(last).max(area_start)
}

/// The page reports the size of its menu in logical pixels.
#[tauri::command]
fn tray_menu_resize(state: State<'_, AppState>, width: f64, height: f64) {
    *lock(&state.tray_menu_size) = (width, height);
}

#[tauri::command]
fn tray_menu_action(app: AppHandle, action: String) {
    if let Some(menu) = app.get_webview_window(TRAY_MENU_WINDOW) {
        let _ = menu.hide();
    }
    match action.as_str() {
        "open" => show_main_window(&app),
        "exit" => app.exit(0),
        _ => {}
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    AppInfo { version: app.package_info().version.to_string() }
}

// ---------------------------------------------------------------------- app

pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin. Launching the app again while it sits in
        // the tray opens the running copy instead of starting another one.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window(app)))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .with_denylist(&[SETTINGS_WINDOW, TRAY_MENU_WINDOW])
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let settings_path = app.path().app_config_dir()?.join("settings.json");
            let history_path = app.path().app_data_dir()?.join("history.json");
            let settings = settings::load(&settings_path);
            let theme = settings.window_theme();
            app.manage(AppState {
                settings: Mutex::new(settings),
                settings_path,
                history: Mutex::new(History::load(history_path)),
                client: humanizer::build_client(),
                inflight: Mutex::new(None),
                next_request: AtomicU64::new(1),
                main_closed: AtomicBool::new(false),
                tray_menu_size: Mutex::new((160.0, 84.0)),
            });

            let main = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
                .title("Humanizer")
                .inner_size(1120.0, 740.0)
                .min_inner_size(640.0, 480.0)
                .center()
                .theme(theme)
                .visible(false)
                .build()?;
            show_if_not_ready(main);
            create_tray(app.handle(), theme)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            match (window.label(), event) {
                // Closing the main window keeps the app in the tray; the tray
                // menu's Exit item quits.
                (MAIN_WINDOW, WindowEvent::CloseRequested { api, .. }) => {
                    api.prevent_close();
                    hide_to_tray(window.app_handle());
                }
                (TRAY_MENU_WINDOW, WindowEvent::CloseRequested { api, .. }) => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                (TRAY_MENU_WINDOW, WindowEvent::Focused(false)) => {
                    let _ = window.hide();
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            humanize,
            cancel_humanize,
            history_list,
            history_stats,
            history_get,
            history_all,
            history_delete,
            history_restore,
            history_set_starred,
            history_clear,
            open_text_file,
            read_text_file,
            save_text_file,
            copy_text,
            paste_text,
            window_ready,
            close_window,
            open_settings,
            app_info,
            tray_menu_resize,
            tray_menu_action,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Humanizer")
        .run(|_app, _event| {
            // Clicking the Dock icon reopens the hidden window.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main_window(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{decode_text, menu_offset};

    #[test]
    fn decodes_text_encodings() {
        assert_eq!(decode_text(b"\xEF\xBB\xBFhello").as_deref(), Some("hello"));
        assert_eq!(decode_text(&[0xFF, 0xFE, b'h', 0, b'i', 0]).as_deref(), Some("hi"));
        assert_eq!(decode_text(&[0xFE, 0xFF, 0, b'h', 0, b'i']).as_deref(), Some("hi"));
        assert_eq!(decode_text(b"bin\0ary"), None);
    }

    #[test]
    fn keeps_tray_menu_on_screen() {
        // Room after the cursor, no room, and a cursor on the taskbar.
        assert_eq!(menu_offset(100.0, 200.0, 0.0, 1000.0), 100.0);
        assert_eq!(menu_offset(900.0, 200.0, 0.0, 1000.0), 700.0);
        assert_eq!(menu_offset(1030.0, 20.0, 0.0, 1000.0), 980.0);
        // A monitor left of the primary one.
        assert_eq!(menu_offset(-1930.0, 200.0, -1920.0, 1920.0), -1920.0);
    }
}
