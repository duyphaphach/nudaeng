//! Opens a chat in VS Code, or a new one. The Claude extension listens to a link for this. VS Code gives a link to the window you used last, so the window of the chat comes to the front first.
use crate::claude;
use serde_json::Value;
use std::{fs, path::{Component, Path, PathBuf, Prefix}, process::Command, thread, time::Duration};
use tauri::{AppHandle, Manager, Url};

/// `folder` is where it keeps its settings, `scheme` starts its links, and `program` is how this system knows it.
struct Editor { folder: &'static str, scheme: &'static str, program: &'static str }
const EDITORS: [Editor; 2] = [
    Editor { folder: "Code", scheme: "vscode", program: if cfg!(target_os = "macos") { "com.microsoft.VSCode" } else { "code" } },
    Editor { folder: "Code - Insiders", scheme: "vscode-insiders", program: if cfg!(target_os = "macos") { "com.microsoft.VSCodeInsiders" } else { "code-insiders" } },
];
/// So long a window needs to come to the front.
const FRONT: Duration = Duration::from_millis(500);

/// Opens the chat with this id, or a new chat. Only the id of a chat that runs in VS Code now gets into the link.
#[tauri::command(async)]
pub fn open_chat(app: AppHandle, id: Option<String>) -> Result<(), String> {
    open(&app.path().config_dir().map_err(|e| e.to_string())?, app.path().home_dir().map_err(|e| e.to_string())?, id.as_deref())
}
/// `settings` is where this system keeps the settings of all programs.
fn open(settings: &Path, home: PathBuf, id: Option<&str>) -> Result<(), String> {
    let at = |e: &Editor| settings.join(e.folder).join("User/globalStorage/storage.json");
    let used = |e: &Editor| fs::metadata(at(e)).and_then(|m| m.modified()).ok();
    let Some(id) = id else {
        return EDITORS.iter().filter_map(|e| Some((used(e)?, e))).max_by_key(|(when, _)| *when).ok_or("I cannot find VS Code.")?.1.open(None);
    };
    let place = claude::place(&claude::folder(home), id).ok_or("That chat is closed.")?;
    // One that you closed long ago still has its last windows in the file, so the one you used last wins.
    let (_, window, editor) = EDITORS.iter().filter_map(|e| Some((used(e)?, window(&read(&at(e))?, &place)?, e))).max_by_key(|(when, ..)| *when).ok_or("I cannot find the window of that chat.")?;
    editor.show(&window)?;
    thread::sleep(FRONT);
    editor.open(Some(id))
}

impl Editor {
    fn open(&self, id: Option<&str>) -> Result<(), String> { self.link(&format!("{}://anthropic.claude-code/open{}", self.scheme, id.map(|id| format!("?session={id}")).unwrap_or_default())) }

    #[cfg(target_os = "macos")]
    fn start(&self) -> Result<Command, String> { let mut open = Command::new("/usr/bin/open"); open.args(["-b", self.program]); Ok(open) }
    /// The program that Windows starts for its links.
    #[cfg(windows)]
    fn start(&self) -> Result<Command, String> {
        use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CLASSES_ROOT, RRF_RT_REG_SZ};
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (key, mut found, mut size) = (wide(&format!("{}\\shell\\open\\command", self.scheme)), [0u16; 1024], 2048u32);
        let ok = unsafe { RegGetValueW(HKEY_CLASSES_ROOT, key.as_ptr(), std::ptr::null(), RRF_RT_REG_SZ, std::ptr::null_mut(), found.as_mut_ptr().cast(), &mut size) } == 0;
        let line = String::from_utf16_lossy(&found[..(size as usize / 2).min(found.len())]);
        line.strip_prefix('"').and_then(|l| l.split('"').next()).filter(|_| ok).map(Command::new).ok_or_else(|| format!("I cannot find {}.", self.program))
    }
    #[cfg(target_os = "linux")]
    fn start(&self) -> Result<Command, String> { let mut code = Command::new(self.program); crate::system::as_before(&mut code); Ok(code) }

    fn show(&self, window: &Path) -> Result<(), String> { let mut code = self.start()?; code.arg(window); run(code) }
    fn link(&self, link: &str) -> Result<(), String> {
        let mut code = self.start()?;
        if cfg!(not(target_os = "macos")) { code.args(["--open-url", "--"]); }
        code.arg(link); run(code)
    }
}

/// It hands over to the VS Code that runs and ends at once. When it does not end, it is VS Code itself, and stays.
fn run(mut command: Command) -> Result<(), String> {
    // With this from an extension of VS Code it would run the folder as a script.
    let mut child = command.env_remove("ELECTRON_RUN_AS_NODE").spawn().map_err(|_| "VS Code did not start.")?;
    for _ in 0..60 {
        match child.try_wait() { Ok(Some(end)) => return if end.success() { Ok(()) } else { Err("VS Code did not open it.".into()) }, _ => thread::sleep(Duration::from_millis(50)) }
    }
    thread::spawn(move || child.wait());
    Ok(())
}

/// VS Code allows comments, and a comma after the last entry.
fn read(file: &Path) -> Option<Value> {
    let text = fs::read_to_string(file).ok()?;
    let (mut out, mut quoted, mut rest) = (String::with_capacity(text.len()), false, text.trim_start_matches('\u{feff}').chars().peekable());
    while let Some(c) = rest.next() {
        match (c, rest.peek()) {
            ('\\', _) if quoted => { out.push(c); out.extend(rest.next()); continue }
            ('"', _) => quoted = !quoted,
            ('/', Some('/')) if !quoted => { while rest.next_if(|c| *c != '\n').is_some() {} continue }
            ('/', Some('*')) if !quoted => { rest.next(); let mut star = false; for c in rest.by_ref() { if star && c == '/' { break } star = c == '*' } continue }
            (']' | '}', _) if !quoted => { let end = out.trim_end().len(); if out[..end].ends_with(',') { out.truncate(end - 1) } }
            _ => {}
        }
        out.push(c);
    }
    serde_json::from_str(&out).ok()
}
fn path(uri: &Value) -> Option<PathBuf> { Url::parse(uri.as_str()?).ok()?.to_file_path().ok().filter(|p| is_here(p)) }
/// Windows logs in to another computer as soon as something looks at a path there.
fn is_here(path: &Path) -> bool { !cfg!(windows) || matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))) }

/// What to open so that the window with this folder comes to the front. A chat starts in the first folder of its window.
fn window(storage: &Value, place: &Path) -> Option<PathBuf> {
    if !is_here(place) { return None }
    let state = &storage["windowsState"];
    let real = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.into());
    let place = real(place);
    // Its own folder is best, as the first one or not, and then the closest folder around it.
    let fits = |first: bool, folder: &Path| { let folder = real(folder); place.starts_with(&folder).then(|| (folder.components().count(), first)) };
    state["openedWindows"].as_array().into_iter().flatten().chain([&state["lastActiveWindow"]]).filter_map(|w| {
        if let Some(folder) = path(&w["folder"]) { return Some((fits(true, &folder)?, folder)) }
        let file = path(&w["workspaceIdentifier"]["configURIPath"])?;
        let best = read(&file)?["folders"].as_array()?.iter().enumerate().filter_map(|(i, f)| Some(file.parent()?.join(f["path"].as_str()?)).filter(|f| is_here(f)).and_then(|f| fits(i == 0, &f))).max()?;
        Some((best, file))
    }).max_by_key(|(fits, _)| *fits).map(|(_, window)| window)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// CHAT is the id of a chat, or empty for a new one: `CHAT= cargo test -- --ignored opens`
    #[test]
    #[ignore = "opens a chat in the VS Code that runs"]
    fn opens_a_chat() {
        let home = PathBuf::from(std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap());
        let settings = if cfg!(windows) { PathBuf::from(std::env::var_os("APPDATA").unwrap()) } else { home.join(if cfg!(target_os = "macos") { "Library/Application Support" } else { ".config" }) };
        open(&settings, home, Some(std::env::var("CHAT").unwrap().as_str()).filter(|id| !id.is_empty())).unwrap();
    }

    #[test]
    fn finds_the_window_of_a_chat() {
        let home = fs::canonicalize(std::env::temp_dir()).unwrap().join(format!("desk-pet-editor-{}", std::process::id()));
        for folder in ["my shop/api", "my shop/web", "blog/drafts", "all"] { fs::create_dir_all(home.join(folder)).unwrap() }
        let file = home.join("all/shop.code-workspace");
        fs::write(&file, "\u{feff}{\n  // The shop, \"both\" parts\n  \"folders\": [{ \"path\": \"../my shop/api\" }, /* and */ { \"path\": \"../my shop/web\", }, { \"uri\": \"vscode-remote://ssh/x\" },],\n  \"settings\": { \"a\": \"http://x, ]\" },\n}").unwrap();
        let uri = |p: PathBuf| Url::from_file_path(p).unwrap().to_string();
        let storage = |open: Value, last: Value| serde_json::json!({ "windowsState": { "openedWindows": open, "lastActiveWindow": last } });
        let (shop, blog, web) = (serde_json::json!({ "workspaceIdentifier": { "id": "1", "configURIPath": uri(file.clone()) } }), serde_json::json!({ "folder": uri(home.join("blog")) }), serde_json::json!({ "folder": uri(home.join("my shop/web")) }));
        let all = storage(serde_json::json!([web, shop, blog, { "folder": "vscode-remote://ssh/x" }, {}]), blog.clone());
        assert_eq!(window(&all, &home.join("my shop/api")), Some(file.clone()));
        assert_eq!(window(&all, &home.join("my shop/web")), Some(home.join("my shop/web")), "its own window fits better than one of many folders");
        assert_eq!(window(&all, &home.join("blog/drafts")), Some(home.join("blog")));
        let around = serde_json::json!({ "folder": uri(home.clone()) });
        assert_eq!(window(&storage(serde_json::json!([blog, around]), around.clone()), &home.join("blog/drafts")), Some(home.join("blog")), "the closest folder");
        assert_eq!(window(&all, &home.join("other")), None);
        assert_eq!(window(&storage(serde_json::json!([]), shop), &home.join("my shop/web")), Some(file), "with one window VS Code only keeps the last one");
        assert_eq!(window(&serde_json::json!({}), &home), None);
        fs::remove_dir_all(home).unwrap();
    }
}
