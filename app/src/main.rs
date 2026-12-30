//! The window, the pointer, the menu and Claude's sessions for the page in `host.mjs`. Everything he does and how he looks is in the page, so it is the same on every system.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ask;
mod claude;
mod editor;
mod link;
mod system;

use serde::Deserialize;
use std::{sync::{atomic::{AtomicBool, Ordering::Relaxed}, Mutex}, thread, time::Duration};
use tauri::{
    menu::{CheckMenuItem, ContextMenu, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    utils::config::BackgroundThrottlingPolicy,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
};

const MAC: bool = cfg!(target_os = "macos");
const LINUX: bool = cfg!(target_os = "linux");

/// The part of a screen without the menu bar, the Dock or the taskbar: left, top, width, height.
/// macOS places windows in points, which are the same on every screen. Windows places them in pixels.
type Area = (f64, f64, f64, f64);
struct Place(Mutex<Area>);
/// The screen he left for a hunt.
struct Home(Mutex<Option<Area>>);
/// True while the pointer is on him.
struct Grabbed(AtomicBool);

fn unit(scale: f64) -> f64 { if MAC { scale } else { 1.0 } }
fn area(monitor: &Monitor) -> Area {
    let (work, unit) = (monitor.work_area(), unit(monitor.scale_factor()));
    (work.position.x as f64 / unit, work.position.y as f64 / unit, work.size.width as f64 / unit, work.size.height as f64 / unit)
}
/// The library measures the pointer with the scale of the first screen.
fn pointer_unit(app: &AppHandle) -> f64 { app.primary_monitor().ok().flatten().map_or(1.0, |m| unit(m.scale_factor())) }
fn cursor(app: &AppHandle, unit: f64) -> Option<(f64, f64)> { app.cursor_position().ok().map(|p| (p.x / unit, p.y / unit)) }

fn middle(area: Area) -> (f64, f64) { (area.0 + area.2 / 2.0, area.1 + area.3 / 2.0) }
/// The work area of the screen with this point, or of the first screen.
fn screen(window: &WebviewWindow, (x, y): (f64, f64)) -> Option<Area> {
    let around = |m: &Monitor| { let (p, s, u) = (m.position(), m.size(), unit(m.scale_factor())); let (l, t) = (p.x as f64 / u, p.y as f64 / u); x >= l && x < l + s.width as f64 / u && y >= t && y < t + s.height as f64 / u };
    window.available_monitors().ok()?.into_iter().find(around).or(window.primary_monitor().ok()?).as_ref().map(area)
}
/// Covers the work area of the screen under the pointer, or of the screen he is on.
fn cover(window: &WebviewWindow, here: bool) -> Option<()> {
    let app = window.app_handle();
    let old = *app.state::<Place>().0.lock().unwrap();
    show_on(window, old, screen(window, if here { cursor(app, pointer_unit(app))? } else { middle(old) })?)
}
/// Does nothing when he is not on the screen `old` any more, because then something else moved him in the meantime.
fn show_on(window: &WebviewWindow, old: Area, new: Area) -> Option<()> {
    // Windows changes the size of a window by itself when it comes to a screen with another scale.
    let fits = MAC || window.outer_size().is_ok_and(|s| (s.width as f64, s.height as f64) == (new.2, new.3)) && (!LINUX || is_at(window, new));
    {
        let place = window.state::<Place>();
        let mut now = place.0.lock().unwrap();
        if *now != old { return None }
        if new == old && fits { return Some(()) }
        *now = new;
    }
    if MAC {
        window.set_size(LogicalSize::new(new.2, new.3)).ok()?;
        window.set_position(LogicalPosition::new(new.0, new.1)).ok()
    } else {
        window.set_position(PhysicalPosition::new(new.0, new.1)).ok()?;
        window.set_size(PhysicalSize::new(new.2, new.3)).ok()?;
        if LINUX { insist(window.clone(), new) }
        Some(())
    }
}
fn is_at(window: &WebviewWindow, area: Area) -> bool { window.outer_position().is_ok_and(|p| (p.x as f64, p.y as f64) == (area.0, area.1)) }
/// A Linux desktop may refuse a place where the window does not fit while it still has its old size. So this asks again until it is there.
fn insist(window: WebviewWindow, area: Area) {
    thread::spawn(move || for pause in [40, 40, 80, 160, 320] {
        thread::sleep(Duration::from_millis(pause));
        if *window.state::<Place>().0.lock().unwrap() != area { return }
        if !is_at(&window, area) { let _ = window.set_position(PhysicalPosition::new(area.0, area.1)); }
    });
}

/// He starts to hunt from this screen, and will come back to it.
#[tauri::command]
fn leave(window: WebviewWindow) { *window.state::<Home>().0.lock().unwrap() = Some(*window.state::<Place>().0.lock().unwrap()); }
/// The screen with the pointer, or the one he came from.
fn goal(window: &WebviewWindow, to: &str) -> Option<Area> {
    let app = window.app_handle();
    screen(window, if to == "home" { middle((*window.state::<Home>().0.lock().unwrap())?) } else { cursor(app, pointer_unit(app))? })
}
/// Which way that screen lies from here: across, down. Both are 0 when it is this screen.
#[tauri::command]
fn away(window: WebviewWindow, to: String) -> (i32, i32) {
    let old = *window.state::<Place>().0.lock().unwrap();
    let Some(new) = goal(&window, &to) else { return (0, 0) };
    if new == old { return (0, 0) }
    let ((x0, y0), (x1, y1)) = (middle(old), middle(new));
    let (across, down) = ((x1 - x0) / (old.2 + new.2), (y1 - y0) / (old.3 + new.3));
    if across.abs() >= down.abs() { (across.signum() as i32, 0) } else { (0, down.signum() as i32) }
}
/// Takes the window to that screen. Returns where the pointer is in the window now, because a pointer that rests does not report itself.
#[tauri::command]
fn travel(window: WebviewWindow, to: String) -> Option<(f64, f64)> {
    let (app, old) = (window.app_handle(), *window.state::<Place>().0.lock().unwrap());
    show_on(&window, old, goal(&window, &to)?)?;
    let (at, place, scale) = (cursor(app, pointer_unit(app))?, *window.state::<Place>().0.lock().unwrap(), if MAC { 1.0 } else { window.scale_factor().unwrap_or(1.0) });
    Some(((at.0 - place.0) / scale, (at.1 - place.1) / scale))
}
/// Seconds since you last touched the keyboard or the pointer. Nothing when the system does not tell.
#[tauri::command]
fn idle() -> Option<f64> { system::idle() }
/// Gives this window the keyboard while you type an answer, and gives it back.
#[tauri::command]
fn keys(window: WebviewWindow, on: bool) -> tauri::Result<()> { system::keys(&window, on) }

/// One line of the menu. Without a title it is a separator, with items it is a submenu.
#[derive(Deserialize)]
struct Line { id: Option<String>, title: Option<String>, on: Option<bool>, items: Option<Vec<Line>> }

fn item(app: &AppHandle, line: &Line) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    let (id, title) = (line.id.as_deref().unwrap_or_default(), line.title.as_deref().unwrap_or_default());
    Ok(match (&line.items, line.on) {
        (Some(items), _) => { let menu = Submenu::new(app, title, true)?; for l in items { menu.append(item(app, l)?.as_ref())? } Box::new(menu) }
        _ if line.title.is_none() => Box::new(PredefinedMenuItem::separator(app)?),
        (_, Some(on)) => Box::new(CheckMenuItem::with_id(app, id, title, true, on, None::<&str>)?),
        _ => Box::new(MenuItem::with_id(app, id, title, true, None::<&str>)?),
    })
}
fn menu(app: &AppHandle, lines: &[Line]) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    for line in lines { menu.append(item(app, line)?.as_ref())? }
    Ok(menu)
}

/// While the pointer is on him, clicks go to him. Otherwise they go to the window behind.
#[tauri::command]
fn grab(window: WebviewWindow, state: State<Grabbed>, on: bool) -> tauri::Result<()> { state.0.store(on, Relaxed); system::grab(&window, on) }
/// Where he and his card are, as boxes of [left, top, width, height]. Only a page that `ready` told to do it calls this.
#[tauri::command]
fn outline(window: WebviewWindow, boxes: Vec<[i32; 4]>) -> tauri::Result<()> { system::outline(&window, boxes) }
#[tauri::command]
fn fit(window: WebviewWindow, here: bool) { cover(&window, here); }
#[tauri::command]
fn popup(app: AppHandle, window: WebviewWindow, items: Vec<Line>) -> tauri::Result<()> { let menu = menu(&app, &items)?; system::beside_menu(&window, || menu.popup(window.as_ref().window())) }
#[tauri::command]
fn tray(app: AppHandle, items: Vec<Line>) -> tauri::Result<()> { app.tray_by_id("tray").map_or(Ok(()), |t| t.set_menu(Some(menu(&app, &items)?))) }
/// The page is there. The answer is true when it must tell its outline.
#[tauri::command]
fn ready(window: WebviewWindow) -> tauri::Result<bool> { window.show().map(|_| system::OUTLINED) }

fn main() {
    let context = tauri::generate_context!();
    // Claude Code starts this same program for a question. That copy only carries the question to the pet that runs, and the answer back.
    if std::env::args().nth(1).as_deref() == Some(ask::FLAG) { std::process::exit(ask::carry(&context.config().identifier)) }
    system::prepare();
    let app = tauri::Builder::default();
    // When he starts, the app you work in stays in front.
    #[cfg(target_os = "macos")]
    let app = app.activate_ignoring_other_apps(false);
    app
        .plugin(tauri_plugin_single_instance::init(|_, _, _| {}))
        .manage(Place(Mutex::new((0.0, 0.0, 0.0, 0.0)))).manage(Grabbed(AtomicBool::new(false))).manage(Home(Mutex::new(None))).manage(ask::Asks::default())
        .invoke_handler(tauri::generate_handler![grab, outline, fit, popup, tray, ready, leave, away, travel, idle, keys, ask::asked, ask::answer, editor::open_chat, link::link, link::linked])
        .on_menu_event(|app, event| match event.id().as_ref() { "quit" => app.exit(0), id => { let _ = app.emit("menu", id); } })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let name = app.config().product_name.clone().unwrap_or_default();
            let icon = app.default_window_icon().cloned().expect("tools/app.mjs makes the icon");
            TrayIconBuilder::with_id("tray").icon(icon).tooltip(&name).show_menu_on_left_click(true).build(app)?;
            let window = WebviewWindowBuilder::new(app, "pet", WebviewUrl::default()).title(&name).visible(false).transparent(true).decorations(false).shadow(false).resizable(false)
                .always_on_top(true).visible_on_all_workspaces(true).skip_taskbar(true).focused(false).focusable(false).accept_first_mouse(true).background_throttling(BackgroundThrottlingPolicy::Disabled).build()?;
            system::grab(&window, false)?;
            system::as_pet(&window)?;
            cover(&window, true);

            let watched = window.clone();
            thread::spawn(move || {
                let (mut last, mut unit, mut still) = ((0.0, 0.0), 1.0, 0u32);
                let watch_front = system::front(&watched);
                for turn in 0u32.. {
                    // A pointer that rests is looked at less often.
                    thread::sleep(Duration::from_millis(match (watched.state::<Grabbed>().0.load(Relaxed), still) { (true, _) => 16, (_, 0..30) => 33, _ => 80 }));
                    if let Ok(watch) = &watch_front { watch() }
                    // Screens come and go, and the taskbar can move.
                    if turn % 60 == 0 { cover(&watched, false); unit = pointer_unit(watched.app_handle()); }
                    let Some(at) = cursor(watched.app_handle(), unit) else { continue };
                    if at == last { still = still.saturating_add(1); continue }
                    (last, still) = (at, 0);
                    let place = *watched.state::<Place>().0.lock().unwrap();
                    let scale = if MAC { 1.0 } else { watched.scale_factor().unwrap_or(1.0) };
                    let _ = watched.emit("pointer", ((at.0 - place.0) / scale, (at.1 - place.1) / scale));
                }
            });
            // Without it he still shows what Claude does. You only cannot answer from here.
            if let Err(error) = ask::listen(app.handle().clone()) { eprintln!("No answers from here: {error}") }
            let mut claude = claude::Claude::new(claude::folder(app.path().home_dir()?));
            thread::spawn(move || loop { let _ = window.emit("claude", claude.sessions()); thread::sleep(Duration::from_secs(1)); });
            Ok(())
        })
        .build(context)
        .expect("The pet could not start")
        .run(|app, event| if let RunEvent::Exit = event { ask::close(&app.config().identifier) });
}
