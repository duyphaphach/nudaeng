//! What macOS, Windows and Linux do in different ways: a window that never takes over, where it takes the pointer, the keyboard while you type an answer, and how long you have been still.
pub use os::*;

#[cfg(target_os = "macos")]
mod os {
    use objc2::{msg_send, runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel}, sel};
    use std::sync::{OnceLock, atomic::{AtomicBool, Ordering::Relaxed}};
    use tauri::WebviewWindow;

    /// True while you type an answer. Only then the window may have the keyboard.
    static TYPING: AtomicBool = AtomicBool::new(false);
    unsafe extern "C-unwind" fn may_have_keys(_: *mut AnyObject, _: Sel) -> Bool { TYPING.load(Relaxed).into() }

    /// A click on a normal window brings its app to the front. This kind of panel leaves the app you work in alone, even while it has the keyboard. It also shows on every space and over full screen apps.
    pub fn as_pet(window: &WebviewWindow) -> tauri::Result<()> {
        const NONACTIVATING: usize = 1 << 7;
        const ALL_SPACES: usize = 1 | 1 << 4 | 1 << 6 | 1 << 8;
        static PANEL: OnceLock<&AnyClass> = OnceLock::new();
        let panel = PANEL.get_or_init(|| {
            // A panel without a title bar refuses the keyboard, unless it says otherwise.
            let mut class = ClassBuilder::new(c"PetPanel", AnyClass::get(c"NSPanel").expect("AppKit has NSPanel")).expect("the name is free");
            unsafe { class.add_method(sel!(canBecomeKeyWindow), may_have_keys as unsafe extern "C-unwind" fn(_, _) -> _) };
            class.register()
        });
        let window = window.ns_window()? as *mut AnyObject;
        unsafe {
            AnyObject::set_class(&*window, panel);
            let mask: usize = msg_send![window, styleMask];
            let _: () = msg_send![window, setStyleMask: mask | NONACTIVATING];
            let _: () = msg_send![window, setCollectionBehavior: ALL_SPACES];
            let _: () = msg_send![window, setHidesOnDeactivate: false];
            let _: () = msg_send![window, setLevel: 25isize];
        }
        Ok(())
    }

    pub fn keys(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
        let window = window.ns_window()? as *mut AnyObject;
        TYPING.store(on, Relaxed);
        unsafe {
            if on { let _: () = msg_send![window, makeKeyWindow]; return Ok(()) }
            let has: bool = msg_send![window, isKeyWindow];
            // Only a window that goes away hands the keyboard back to the app in front.
            if has {
                let _: () = msg_send![window, orderOut: std::ptr::null::<AnyObject>()];
                let _: () = msg_send![window, orderFrontRegardless];
            }
        }
        Ok(())
    }

    pub fn prepare() {}
    pub fn grab(window: &WebviewWindow, on: bool) -> tauri::Result<()> { window.set_ignore_cursor_events(!on) }
    pub const OUTLINED: bool = false;
    pub fn outline(_: &WebviewWindow, _: Vec<[i32; 4]>) -> tauri::Result<()> { Ok(()) }
    pub fn beside_menu(_: &WebviewWindow, show: impl FnOnce() -> tauri::Result<()>) -> tauri::Result<()> { show() }

    /// macOS keeps the other app in front by itself.
    pub fn front(_: &WebviewWindow) -> tauri::Result<fn()> { Ok(|| {}) }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" { fn CGEventSourceSecondsSinceLastEventType(source: i32, event: u32) -> f64; }
    /// Seconds since you last touched the keyboard or the pointer. It does not see what you typed.
    pub fn idle() -> Option<f64> { Some(unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }) }
}

#[cfg(windows)]
mod os {
    use std::sync::atomic::{AtomicIsize, Ordering::Relaxed};
    use tauri::WebviewWindow;
    use windows_sys::Win32::{System::SystemInformation::GetTickCount, UI::{Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO}, WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow}}};

    /// The last window in front that was not his. A click in the field can bring his own window to the front before `keys` is called.
    static BEFORE: AtomicIsize = AtomicIsize::new(0);
    /// Returns what has to be called again and again to know it.
    pub fn front(window: &WebviewWindow) -> tauri::Result<impl Fn() + use<>> {
        let mine = window.hwnd()?.0 as isize;
        Ok(move || { let now = unsafe { GetForegroundWindow() } as isize; if now != 0 && now != mine { BEFORE.store(now, Relaxed) } })
    }

    pub fn keys(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
        if on {
            window.set_focusable(true)?;
            return window.set_focus()
        }
        let (before, mine) = (BEFORE.load(Relaxed), window.hwnd()?.0 as isize);
        // You may have gone on to another window already.
        if before != 0 && unsafe { GetForegroundWindow() } as isize == mine { unsafe { SetForegroundWindow(before as _) }; }
        window.set_focusable(false)
    }
    pub fn idle() -> Option<f64> {
        let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        unsafe { (GetLastInputInfo(&mut last) != 0).then(|| GetTickCount().wrapping_sub(last.dwTime) as f64 / 1000.0) }
    }

    pub fn prepare() {}
    pub fn as_pet(_: &WebviewWindow) -> tauri::Result<()> { Ok(()) }
    pub fn grab(window: &WebviewWindow, on: bool) -> tauri::Result<()> { window.set_ignore_cursor_events(!on) }
    pub const OUTLINED: bool = false;
    pub fn outline(_: &WebviewWindow, _: Vec<[i32; 4]>) -> tauri::Result<()> { Ok(()) }
    pub fn beside_menu(_: &WebviewWindow, show: impl FnOnce() -> tauri::Result<()>) -> tauri::Result<()> { show() }
}

/// Everything goes through X11, also in a Wayland session, where XWayland runs it. Wayland itself lets no app put its window at a place or keep it above the others.
#[cfg(target_os = "linux")]
mod os {
    use gtk::{cairo::{RectangleInt, Region}, gdk::WindowTypeHint, gio, prelude::*};
    use std::{sync::{OnceLock, atomic::{AtomicU32, Ordering::Relaxed}}, time::Duration};
    use tauri::WebviewWindow;
    use x11rb::{CURRENT_TIME, connection::Connection, protocol::{screensaver, xproto::{AtomEnum, ClientMessageEvent, ConnectionExt, EventMask}}, rust_connection::RustConnection};

    fn is(name: &str, what: &str) -> bool { std::env::var(name).is_ok_and(|v| v.to_lowercase().contains(what)) }
    /// Before the first window, while nothing else runs.
    pub fn prepare() {
        let default = |name, value| if std::env::var_os(name).is_none() { unsafe { std::env::set_var(name, value) } };
        default("GDK_BACKEND", "x11");
        // Then only the part of the window that changed is drawn: without a graphics card he needs a fifth of the work. Some graphics drivers also leave the window empty without these: https://github.com/tauri-apps/tauri/issues/9394
        // Before 2.52 the old pictures of him stay on the screen this way.
        if unsafe { webkit2gtk_sys::webkit_get_minor_version() } >= 52 { for name in LIGHT { default(name, "1") } }
    }
    const LIGHT: [&str; 2] = ["WEBKIT_DISABLE_COMPOSITING_MODE", "WEBKIT_DISABLE_DMABUF_RENDERER"];
    /// Another program starts as if you started it: without what `prepare` set, and without the folders that an AppImage adds to the paths.
    pub fn as_before(command: &mut std::process::Command) {
        for name in LIGHT.into_iter().chain(["GDK_BACKEND"]) { command.env_remove(name); }
        let Some(own) = std::env::var("APPDIR").ok().filter(|own| own.starts_with('/')) else { return };
        for (name, value) in std::env::vars_os() {
            let Some(value) = value.to_str().filter(|v| v.contains(&own)) else { continue };
            let kept = value.split(':').filter(|part| !part.starts_with(&own)).collect::<Vec<_>>().join(":");
            if kept.is_empty() { command.env_remove(name) } else { command.env(name, kept) };
        }
    }

    /// A small helper window, so that a desktop with tiles does not make him one of them. KDE hides such windows while their app is not in front, so there he stays a normal one.
    pub fn as_pet(window: &WebviewWindow) -> tauri::Result<()> {
        let window = window.gtk_window()?;
        if !WidgetExt::screen(&window).is_some_and(|s| s.is_composited()) {
            let text = "Your desktop cannot show clear windows, so he would cover the whole screen in black. Turn on a compositor, such as picom, and start him again.";
            let note = gtk::MessageDialog::new(None::<&gtk::Window>, gtk::DialogFlags::empty(), gtk::MessageType::Warning, gtk::ButtonsType::Close, text);
            eprintln!("{text}");
            note.run();
            std::process::exit(1);
        }
        if !is("XDG_CURRENT_DESKTOP", "kde") { window.set_type_hint(WindowTypeHint::Utility) }
        Ok(())
    }

    /// The window takes the pointer only at its outline, so nothing changes when the pointer comes to him. Under Wayland nobody could tell him: there an app sees the pointer only over its own windows.
    pub fn grab(_: &WebviewWindow, _: bool) -> tauri::Result<()> { Ok(()) }
    pub const OUTLINED: bool = true;
    /// Boxes of [left, top, width, height] in units of the page.
    pub fn outline(window: &WebviewWindow, boxes: Vec<[i32; 4]>) -> tauri::Result<()> {
        // An empty outline would mean the whole window.
        let boxes: Vec<_> = boxes.into_iter().chain([[0, 0, 1, 1]]).map(|[x, y, w, h]| RectangleInt::new(x, y, w, h)).collect();
        if let Some(window) = window.gtk_window()?.window() { window.input_shape_combine_region(&Region::create_rectangles(&boxes), 0, 0) }
        Ok(())
    }

    /// A line to X11 of our own, which every thread may use.
    fn x11() -> Option<&'static (RustConnection, u32)> {
        static LINE: OnceLock<Option<(RustConnection, u32)>> = OnceLock::new();
        LINE.get_or_init(|| { let (line, screen) = x11rb::connect(None).ok()?; let root = line.setup().roots[screen].root; Some((line, root)) }).as_ref()
    }
    fn front_atom(line: &RustConnection) -> Option<u32> { Some(line.intern_atom(false, b"_NET_ACTIVE_WINDOW").ok()?.reply().ok()?.atom) }
    /// The X11 window in front. None when it is a Wayland window.
    fn in_front() -> Option<u32> {
        let (line, root) = x11()?;
        line.get_property(false, *root, front_atom(line)?, AtomEnum::WINDOW, 0, 1).ok()?.reply().ok()?.value32()?.next().filter(|w| *w != 0)
    }
    fn to_front(window: u32) -> Option<()> {
        let (line, root) = x11()?;
        // 2 says that a tool for windows asks, so the desktop does not take it for an app that pushes itself to the front.
        let event = ClientMessageEvent::new(32, window, front_atom(line)?, [2, CURRENT_TIME, 0, 0, 0]);
        line.send_event(false, *root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, event).ok()?;
        line.flush().ok()
    }

    /// The window that had the keyboard before you typed here.
    static BEFORE: AtomicU32 = AtomicU32::new(0);
    pub fn front(_: &WebviewWindow) -> tauri::Result<fn()> { Ok(|| {}) }
    pub fn keys(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
        if on {
            BEFORE.store(in_front().unwrap_or(0), Relaxed);
            window.set_focusable(true)?;
            return window.set_focus()
        }
        let mine = window.gtk_window()?.is_active();
        window.set_focusable(false)?;
        // You may have gone on to another window already.
        if !mine { return Ok(()) }
        match BEFORE.load(Relaxed) {
            // Only a window that goes away hands the keyboard back to a Wayland window. So one that nobody sees takes it, and goes.
            0 => {
                let last = gtk::Window::new(gtk::WindowType::Toplevel);
                last.set_type_hint(WindowTypeHint::Utility); last.set_decorated(false); last.set_default_size(1, 1); last.set_skip_taskbar_hint(true); last.set_opacity(0.0);
                last.show(); last.present();
                gtk::glib::timeout_add_local_once(Duration::from_millis(150), move || unsafe { last.destroy() });
                Ok(())
            }
            before => { to_front(before); Ok(()) }
        }
    }

    /// The library waits until his menu says that it closes. GTK does not say so when it closes with a submenu open, or cannot open at all, and then he would stand still for good. So this looks after the menu.
    /// Under Wayland a menu also does not hear of a click on another window, and gets no keys. So there he takes the keyboard, and the menu closes when that goes somewhere else.
    pub fn beside_menu(window: &WebviewWindow, show: impl FnOnce() -> tauri::Result<()>) -> tauri::Result<()> {
        let gtk = window.gtk_window()?;
        // While you type an answer he has the keyboard already.
        let (before, typing) = (in_front(), gtk.is_active());
        let takes = std::env::var_os("WAYLAND_DISPLAY").is_some() && !typing;
        let mut mine = before.filter(|_| typing);
        if takes { keys(window, true)? }
        let watch = gtk::glib::timeout_add_local(Duration::from_millis(100), move || {
            let (open, now) = (gtk::grab_get_current().is_some_and(|w| w.is::<gtk::Menu>()), in_front());
            let left = mine.is_some() && now != mine;
            if mine.is_none() && takes { mine = now.filter(|_| now != before) }
            // The newest one is first.
            if (left || !open) && let Some(menu) = gtk::Menu::for_attach_widget(&gtk).into_iter().next().and_then(|w| w.downcast::<gtk::Menu>().ok()) { menu.cancel() }
            gtk::glib::ControlFlow::Continue
        });
        let done = show();
        watch.remove();
        if takes { keys(window, false)? }
        done
    }

    /// Only GNOME tells this under Wayland. X11 knows nothing there about what you do in other windows.
    pub fn idle() -> Option<f64> {
        if std::env::var_os("WAYLAND_DISPLAY").is_some() {
            const MONITOR: &str = "org.gnome.Mutter.IdleMonitor";
            let bus = gio::bus_get_sync(gio::BusType::Session, None::<&gio::Cancellable>).ok()?;
            let answer = bus.call_sync(Some(MONITOR), "/org/gnome/Mutter/IdleMonitor/Core", MONITOR, "GetIdletime", None, None, gio::DBusCallFlags::NO_AUTO_START, 300, None::<&gio::Cancellable>).ok()?;
            return Some(answer.child_value(0).get::<u64>()? as f64 / 1000.0)
        }
        let (line, root) = x11()?;
        Some(screensaver::query_info(line, *root).ok()?.reply().ok()?.ms_since_user_input as f64 / 1000.0)
    }
}
