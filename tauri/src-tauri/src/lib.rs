// Jarvis on the Mac (Phase 8): a window that shows the built app (app/dist, bundled inside
// Jarvis.app), a small local price helper for its /api calls, a menu-bar item that reads
// widget.json with the Keychain token, and a small Glance window. The page gets no Tauri
// powers (no IPC permissions) and never sees the token.
pub mod helper;
pub mod summary;

use std::process::Child;
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use summary::{allowed, app_url, external_ok, is_old, now_next, one_line, prices_line, status_lines, tray_title, Widget};
use tauri::image::Image;
use tauri::path::BaseDirectory;
use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

const DATA_REPO: &str = "Godlyman132235/jarvis-data";
const KEYCHAIN_SERVICE: &str = "jarvis-mcp";
const KEYCHAIN_ACCOUNT: &str = "github";
/// The app skips its service worker when it sees this in the user agent (see app/src/main.tsx).
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 JarvisMac/0.1";
const POLL: Duration = Duration::from_secs(5 * 60);
/// The menu bar marks numbers "(old)" when widget.json could not be read for this long.
const OLD_AFTER: u64 = 30 * 60;

/// Pages for Cmd+1…6 and the menu-bar shortcuts: (menu id, label, hash, shortcut).
const PAGES: [(&str, &str, &str, &str); 7] = [
    ("page:home", "Home", "#/", "CmdOrCtrl+1"),
    ("page:todo", "To-do", "#/todo", "CmdOrCtrl+2"),
    ("page:schedule", "Schedule", "#/schedule", "CmdOrCtrl+3"),
    ("page:finance", "Finance", "#/finance", "CmdOrCtrl+4"),
    ("page:map", "Map", "#/map", "CmdOrCtrl+5"),
    ("page:world", "World", "#/world", "CmdOrCtrl+6"),
    ("page:settings", "Settings…", "#/settings", "CmdOrCtrl+,"),
];

#[derive(Default)]
struct Shared {
    widget: Option<Widget>,
    /// unix seconds of the last good read
    last_ok: Option<u64>,
    error: Option<String>,
    has_token: bool,
    /// why the price helper isn't running (shown in the menu bar), None when it started
    helper_error: Option<String>,
}

struct AppState {
    shared: Mutex<Shared>,
    wake: Mutex<Option<mpsc::Sender<bool>>>,
    glance_on_top: Mutex<bool>,
    /// what the menu-bar item last showed: it is only rebuilt when this changes
    tray_sig: Mutex<String>,
    /// the price helper; killed when the app exits (it also stops by itself if the app dies)
    helper: Mutex<Option<Child>>,
}

fn unix_now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// ---------- windows ----------

/// Shared rules for both windows: the bundled app only, other links to the browser, downloads
/// to ~/Downloads, the JarvisMac user agent.
fn guard<'a>(b: WebviewWindowBuilder<'a, Wry, AppHandle>, app: &AppHandle) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let nav_app = app.clone();
    let new_app = app.clone();
    b.user_agent(USER_AGENT)
        .on_navigation(move |url| {
            if allowed(url) {
                return true;
            }
            if external_ok(url) {
                let _ = nav_app.opener().open_url(url.as_str(), None::<&str>);
            }
            false
        })
        .on_new_window(move |url, _features| {
            if external_ok(&url) {
                let _ = new_app.opener().open_url(url.as_str(), None::<&str>);
            }
            NewWindowResponse::Deny
        })
        // without a handler WebKit cancels downloads; the default place is ~/Downloads
        .on_download(|_webview, event| match event {
            DownloadEvent::Requested { url, .. } => allowed(&url) || url.scheme() == "data",
            _ => true,
        })
}

fn show(w: &WebviewWindow) {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn open_page(app: &AppHandle, hash: &str) {
    if let Some(w) = main_window(app) {
        // constant strings only: nothing from outside is ever run as script. If the page already
        // has this hash (e.g. Settings opened on Status, then another tab clicked), setting it
        // again fires nothing, so step to "#/" quietly first.
        let h = serde_json::to_string(hash).unwrap_or_default();
        let _ = w.eval(format!("(function(h){{if(location.hash===h)history.replaceState(null,'','#/');location.hash=h}})({h})"));
        show(&w);
    }
}

fn open_glance(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("glance") {
        show(&w);
        return;
    }
    let Ok(url) = Url::parse(&app_url("#/glance")) else { return };
    let on_top = app.state::<AppState>().glance_on_top.lock().map(|g| *g).unwrap_or(false);
    let b = WebviewWindowBuilder::new(app, "glance", WebviewUrl::CustomProtocol(url))
        .title("Jarvis Glance")
        .inner_size(330.0, 480.0)
        .min_inner_size(300.0, 380.0)
        .resizable(true)
        .minimizable(false)
        .maximizable(false)
        .always_on_top(on_top);
    let _ = guard(b, app).build();
}

// ---------- settings that live with the app ----------

fn prefs_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("prefs.json"))
}

fn load_glance_on_top(app: &AppHandle) -> bool {
    prefs_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("glanceOnTop").and_then(|b| b.as_bool()))
        .unwrap_or(false)
}

fn save_glance_on_top(app: &AppHandle, on: bool) {
    if let Some(p) = prefs_path(app) {
        if let Some(d) = p.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(p, serde_json::json!({ "glanceOnTop": on }).to_string());
    }
}

// ---------- menus ----------

fn app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let on_top = *app.state::<AppState>().glance_on_top.lock().unwrap();
    let settings = MenuItem::with_id(app, "page:settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let jarvis = Submenu::with_items(
        app,
        "Jarvis",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("About Jarvis"), None)?,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit Jarvis", true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    // copy and paste only work in a WebView when the Edit menu has these
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_id(app, "view", "View", true)?;
    view.append(&MenuItem::with_id(app, "reload", "Reload", true, Some("CmdOrCtrl+R"))?)?;
    view.append(&PredefinedMenuItem::separator(app)?)?;
    for (id, label, _, key) in PAGES.iter().take(6) {
        view.append(&MenuItem::with_id(app, *id, *label, true, Some(*key))?)?;
    }
    view.append(&PredefinedMenuItem::separator(app)?)?;
    view.append(&PredefinedMenuItem::fullscreen(app, None)?)?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::close_window(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "open", "Jarvis Window", true, Some("CmdOrCtrl+0"))?,
            &MenuItem::with_id(app, "glance", "Glance Window", true, Some("CmdOrCtrl+Shift+G"))?,
            &CheckMenuItem::with_id(app, "glance-top", "Keep Glance on Top", true, on_top, None::<&str>)?,
        ],
    )?;
    Menu::with_items(app, &[&jarvis, &edit, &view, &window])
}

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let st = app.state::<AppState>();
    let sh = st.shared.lock().unwrap();
    let on_top = *st.glance_on_top.lock().unwrap();
    let menu = Menu::new(app)?;
    let info = |text: &str| MenuItem::new(app, one_line(text, 60), false, None::<&str>);

    if !sh.has_token {
        menu.append(&info("Connect Jarvis: no jarvis-data token in the Keychain")?)?;
        menu.append(&MenuItem::with_id(app, "refresh", "Check Again", true, None::<&str>)?)?;
    } else if let Some(w) = sh.widget.as_ref() {
        let (now_l, next_l) = now_next(w, unix_now() as i64);
        if let Some(p) = prices_line(w, unix_now() as i64) {
            // the portfolio number in the title always comes with its price time here
            menu.append(&info(&p)?)?;
            menu.append(&PredefinedMenuItem::separator(app)?)?;
        }
        menu.append(&info(&now_l)?)?;
        menu.append(&info(&next_l)?)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        if w.todos.is_empty() {
            menu.append(&info("To-do: nothing due today")?)?;
        } else {
            menu.append(&info("To-do")?)?;
            for t in w.todos.iter().take(5) {
                menu.append(&info(&format!("  ◻ {}", t.title))?)?;
            }
        }
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        let (head, lines) = status_lines(w);
        let status = Submenu::new(app, head, true)?;
        for l in lines {
            status.append(&MenuItem::new(app, one_line(&l, 80), false, None::<&str>)?)?;
        }
        status.append(&PredefinedMenuItem::separator(app)?)?;
        status.append(&MenuItem::with_id(app, "page:status", "Open Status in Settings", true, None::<&str>)?)?;
        menu.append(&status)?;
    } else {
        menu.append(&info(sh.error.as_deref().unwrap_or("Reading widget.json…"))?)?;
    }

    if let Some(e) = sh.helper_error.as_deref() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        menu.append(&info(&format!("Prices off: {e}"))?)?;
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "open", "Open Jarvis", true, None::<&str>)?)?;
    let pages = Submenu::new(app, "Go To", true)?;
    for (id, label, _, _) in PAGES.iter() {
        pages.append(&MenuItem::with_id(app, *id, label.trim_end_matches('…'), true, None::<&str>)?)?;
    }
    menu.append(&pages)?;
    menu.append(&MenuItem::with_id(app, "glance", "Glance Window", true, None::<&str>)?)?;
    menu.append(&CheckMenuItem::with_id(app, "glance-top", "Keep Glance on Top", true, on_top, None::<&str>)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let login = app.autolaunch().is_enabled().unwrap_or(false);
    menu.append(&CheckMenuItem::with_id(app, "login", "Open at Login", true, login, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "refresh", "Refresh Now", sh.has_token, None::<&str>)?)?;
    let updated = match (sh.last_ok, sh.error.as_deref()) {
        (Some(t), None) => format!("Updated {}", summary::hm12(t as i64)),
        (Some(t), Some(_)) => format!("Couldn't refresh · last good {}", summary::hm12(t as i64)),
        (None, _) => String::new(),
    };
    if !updated.is_empty() {
        menu.append(&info(&updated)?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "quit", "Quit Jarvis", true, None::<&str>)?)?;
    Ok(menu)
}

/// Rebuild the menu-bar item from the latest data (menus are made on the main thread).
fn refresh_tray(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(tray) = handle.tray_by_id("main") else { return };
        let st = handle.state::<AppState>();
        let (title, sig) = {
            let sh = st.shared.lock().unwrap();
            let title = if !sh.has_token {
                "Connect Jarvis".to_string()
            } else {
                let failing = sh.last_ok.map(|t| unix_now().saturating_sub(t) > OLD_AFTER).unwrap_or(true);
                tray_title(sh.widget.as_ref(), is_old(sh.widget.as_ref(), unix_now() as i64, failing))
            };
            // everything the menu shows; rebuilding an open menu every minute could close it
            let now_next = sh.widget.as_ref().map(|w| now_next(w, unix_now() as i64));
            let sig = format!(
                "{title}|{:?}|{:?}|{:?}|{:?}|{}|{}|{}",
                now_next,
                sh.widget.as_ref().and_then(|w| w.written.clone()),
                sh.last_ok,
                sh.error,
                sh.has_token,
                *st.glance_on_top.lock().unwrap(),
                handle.autolaunch().is_enabled().unwrap_or(false)
            );
            (title, sig)
        };
        {
            let mut last = st.tray_sig.lock().unwrap();
            if *last == sig {
                return;
            }
            *last = sig;
        }
        let _ = tray.set_title(Some(title));
        if let Ok(m) = tray_menu(&handle) {
            let _ = tray.set_menu(Some(m));
        }
    });
}

fn on_menu(app: &AppHandle, e: MenuEvent) {
    let id = e.id().as_ref();
    match id {
        "quit" => app.exit(0),
        "open" => {
            if let Some(w) = main_window(app) {
                show(&w)
            }
        }
        "reload" => {
            let w = app
                .webview_windows()
                .into_values()
                .find(|w| w.is_focused().unwrap_or(false))
                .or_else(|| main_window(app));
            if let Some(w) = w {
                let _ = w.reload();
            }
        }
        "glance" => open_glance(app),
        "glance-top" => {
            let st = app.state::<AppState>();
            let on = {
                let mut g = st.glance_on_top.lock().unwrap();
                *g = !*g;
                *g
            };
            save_glance_on_top(app, on);
            if let Some(w) = app.get_webview_window("glance") {
                let _ = w.set_always_on_top(on);
            }
            if let Ok(m) = app_menu(app) {
                let _ = app.set_menu(m);
            }
            refresh_tray(app);
        }
        "login" => {
            let a = app.autolaunch();
            let _ = if a.is_enabled().unwrap_or(false) { a.disable() } else { a.enable() };
            refresh_tray(app);
        }
        "refresh" => {
            if let Some(tx) = app.state::<AppState>().wake.lock().unwrap().as_ref() {
                let _ = tx.send(true);
            }
        }
        "page:status" => open_page(app, "#/settings/status"),
        _ => {
            if let Some((_, _, hash, _)) = PAGES.iter().find(|p| p.0 == id) {
                open_page(app, hash);
            }
        }
    }
}

// ---------- the poller (widget.json every 5 minutes) ----------

/// The token is read from the Keychain only here, in Rust, and only sent to api.github.com.
fn read_token() -> Option<String> {
    use security_framework::passwords::{generic_password, PasswordOptions};
    // test runs of a debug build skip the Keychain so no password prompt appears
    #[cfg(debug_assertions)]
    if std::env::var_os("JARVIS_SKIP_KEYCHAIN").is_some() {
        return None;
    }
    let bytes = generic_password(PasswordOptions::new_generic_password(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)).ok()?;
    let t = String::from_utf8(bytes).ok()?.trim().to_string();
    (!t.is_empty()).then_some(t)
}

fn fetch_widget(agent: &ureq::Agent, token: &str) -> Result<Widget, String> {
    let url = format!("https://api.github.com/repos/{DATA_REPO}/contents/widget.json");
    let mut res = agent
        .get(&url)
        .header("Authorization", &format!("Bearer {token}"))
        .header("Accept", "application/vnd.github.raw+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .header("User-Agent", "JarvisMac")
        .call()
        .map_err(|e| match e {
            ureq::Error::StatusCode(401) => "token rejected (401): make a new one".to_string(),
            ureq::Error::StatusCode(403) => "GitHub said no (403): token lacks access or rate-limited".to_string(),
            ureq::Error::StatusCode(404) => "widget.json not written yet".to_string(),
            ureq::Error::StatusCode(c) => format!("GitHub error {c}"),
            _ => "offline".to_string(),
        })?;
    let body = res.body_mut().with_config().limit(256 * 1024).read_to_string().map_err(|_| "couldn't read widget.json".to_string())?;
    serde_json::from_str::<Widget>(&body).map_err(|_| "widget.json is not in the expected shape".to_string())
}

fn start_poller(app: AppHandle) {
    let (tx, rx) = mpsc::channel::<bool>();
    *app.state::<AppState>().wake.lock().unwrap() = Some(tx);
    std::thread::spawn(move || {
        let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).build().into();
        let mut token = read_token();
        let mut last_fetch: Option<Instant> = None;
        loop {
            let due = last_fetch.map(|t| t.elapsed() >= POLL).unwrap_or(true);
            if due {
                {
                    let st = app.state::<AppState>();
                    st.shared.lock().unwrap().has_token = token.is_some();
                }
                if let Some(t) = token.as_deref() {
                    let r = fetch_widget(&agent, t);
                    let st = app.state::<AppState>();
                    let mut sh = st.shared.lock().unwrap();
                    match r {
                        Ok(w) => {
                            sh.widget = Some(w);
                            sh.last_ok = Some(unix_now());
                            sh.error = None;
                        }
                        Err(e) => sh.error = Some(e),
                    }
                }
                last_fetch = Some(Instant::now());
            }
            refresh_tray(&app);
            // wake every minute so Now/Next stay right; "Refresh now" wakes early
            match rx.recv_timeout(Duration::from_secs(60)) {
                Ok(_) => {
                    // a forced refresh also looks for a token added since start
                    token = read_token();
                    last_fetch = None;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    });
}

// ---------- app ----------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // must be first: a second launch shows the open window instead
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                show(&w);
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .manage(AppState {
            shared: Mutex::new(Shared::default()),
            wake: Mutex::new(None),
            glance_on_top: Mutex::new(false),
            tray_sig: Mutex::new(String::new()),
            helper: Mutex::new(None),
        })
        .on_menu_event(on_menu)
        .on_window_event(|window, event| {
            // closing the main window hides it: Jarvis keeps living in the menu bar
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            *app.state::<AppState>().glance_on_top.lock().unwrap() = load_glance_on_top(&handle);

            // the price helper first, so the page's first /api calls find it
            let started = app
                .path()
                .resolve("proxy/jarvis-proxy.mjs", BaseDirectory::Resource)
                .map_err(|_| "price helper missing from the app: rebuild with npm run mac:install".to_string())
                .and_then(|p| helper::start(&p));
            match started {
                Ok(child) => *app.state::<AppState>().helper.lock().unwrap() = Some(child),
                Err(e) => app.state::<AppState>().shared.lock().unwrap().helper_error = Some(e),
            }

            let cfg = app.config().app.windows.first().cloned().ok_or("no main window in tauri.conf.json")?;
            guard(WebviewWindowBuilder::from_config(&handle, &cfg)?, &handle).build()?;

            app.set_menu(app_menu(&handle)?)?;

            let icon = Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            TrayIconBuilder::with_id("main")
                .icon(icon)
                .icon_as_template(true)
                .title("Jarvis")
                .tooltip("Jarvis")
                .menu(&tray_menu(&handle)?)
                .show_menu_on_left_click(true)
                .build(app)?;

            start_poller(handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Jarvis could not start");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            if let Some(mut child) = app.state::<AppState>().helper.lock().unwrap().take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { has_visible_windows, .. } = event {
            // Dock click brings the window back
            if !has_visible_windows {
                if let Some(w) = app.get_webview_window("main") {
                    show(&w);
                }
            }
        }
        let _ = (app, &event);
    });
}
