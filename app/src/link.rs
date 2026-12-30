//! Tells Claude Code to bring its questions here: one entry under `PermissionRequest` in its settings.json, added and removed only from the menu.
use serde_json::{Value, json};
use std::ffi::OsString;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const EVENT: &str = "PermissionRequest";

fn settings(app: &AppHandle) -> Result<PathBuf, String> { Ok(crate::claude::folder(app.path().home_dir().map_err(|e| e.to_string())?).join("settings.json")) }
/// How Claude Code starts this program, and the names by which he knows an entry that an older version of him made.
struct Me { program: String, file: String, title: String }
fn me(app: &AppHandle) -> Result<Me, String> {
    let here = std::env::current_exe().map_err(|e| e.to_string())?;
    let program = image(&here, std::env::var_os("APPDIR"), std::env::var_os("APPIMAGE")).unwrap_or(here.clone());
    Ok(Me { program: program.to_string_lossy().into_owned(), file: file_name(&here.to_string_lossy()), title: letters(&app.package_info().name) })
}
/// An AppImage runs from a folder that is gone when it ends, and tells where that is and where its file is. Every program started from another AppImage hears the same about that one.
fn image(me: &Path, folder: Option<OsString>, file: Option<OsString>) -> Option<PathBuf> { (cfg!(target_os = "linux") && me.starts_with(fs::canonicalize(folder?).ok()?)).then_some(file?.into()) }
/// Claude Code will start this program at every question. So it must be at a place where it will still be tomorrow, and where nobody else can put another one.
fn stays(program: &str) -> Result<(), String> {
    // macOS runs an app from its disk image, or from a hidden copy, until you move it.
    if cfg!(target_os = "macos") && (program.starts_with("/Volumes/") || program.contains("/AppTranslocation/")) { return Err("Move me to your Applications folder first, then try again.".into()) }
    #[cfg(unix)]
    if Path::new(program).ancestors().any(|at| fs::metadata(at).is_ok_and(|m| open_to_others(&m))) { return Err(format!("Other people can change the folder I am in. Move me to {} first, then try again.", if cfg!(target_os = "macos") { "your Applications folder" } else { "a folder of your own" })) }
    Ok(())
}
/// Root can do everything anyway, and so can the administrators of a Mac, who share the Applications folder.
#[cfg(unix)]
fn open_to_others(m: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    const ADMIN: u32 = 80;
    (m.uid() != 0 && m.uid() != unsafe { libc::geteuid() }) || m.mode() & 0o002 != 0 || (cfg!(target_os = "macos") && m.mode() & 0o020 != 0 && ![0, ADMIN].contains(&m.gid()))
}

fn file_name(path: &str) -> String { path.rsplit(['/', '\\']).next().unwrap_or_default().to_lowercase() }
/// A download may have other signs than the title: Big.Miso instead of Big Miso.
fn letters(title: &str) -> String { title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect() }
/// The title in the file name of an AppImage. Mostly its version comes next, and then whatever the system or a launcher adds: Big Miso_1.0.0_amd64.AppImage.
fn title(file: &str) -> Option<String> { Some(letters(&file.strip_suffix(".appimage")?.split('_').take_while(|part| !(part.starts_with(|c: char| c.is_ascii_digit()) && part.contains('.'))).collect::<String>())) }
/// An entry of this pet, also one from before he was moved.
fn ours(hook: &Value, me: &Me) -> bool {
    let known = |command: &str| { let file = file_name(command); title(&file).map_or(file == me.file, |title| title == me.title) };
    hook["args"] == json!([crate::ask::FLAG]) && hook["command"].as_str().is_some_and(known)
}
fn has(all: &Value, me: &Me) -> bool {
    all["hooks"][EVENT].as_array().into_iter().flatten().filter_map(|group| group["hooks"].as_array()).flatten().any(|hook| hook["command"] == me.program && ours(hook, me))
}
/// Changes only the entry of this pet. Everything else stays as it is, in the same order.
fn change(all: &mut Value, me: &Me, on: bool) -> Result<(), String> {
    const ODD: &str = "I do not understand your Claude settings.json, so I left it alone.";
    let hooks = all.as_object_mut().ok_or(ODD)?.entry("hooks").or_insert_with(|| json!({})).as_object_mut().ok_or(ODD)?;
    let groups = hooks.entry(EVENT).or_insert_with(|| json!([])).as_array_mut().ok_or(ODD)?;
    groups.retain_mut(|group| {
        let Some(list) = group["hooks"].as_array_mut() else { return true };
        let before = list.len();
        list.retain(|hook| !ours(hook, me));
        !list.is_empty() || before == 0
    });
    // Long enough for a question that waits over night.
    if on { groups.push(json!({ "hooks": [{ "type": "command", "command": me.program, "args": [crate::ask::FLAG], "timeout": 86400 }] })) }
    if groups.is_empty() { hooks.shift_remove(EVENT); }
    if hooks.is_empty() { all.as_object_mut().ok_or(ODD)?.shift_remove("hooks"); }
    Ok(())
}

/// The settings, and the exact text they came from.
fn read(file: &Path) -> Result<(Value, Vec<u8>), String> {
    let text = match fs::read(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => vec![],
        text => text.map_err(|e| format!("I cannot open your Claude settings.json. {e}"))?,
    };
    if text.iter().all(u8::is_ascii_whitespace) { return Ok((json!({}), text)) }
    Ok((serde_json::from_slice(&text).map_err(|e| format!("I cannot read your Claude settings.json, so I left it alone. {e}"))?, text))
}
/// Writes a new file beside it and swaps them, so a crash never leaves half a file. A linked file stays linked. The answer is false when somebody else changed the file since it was read.
fn write(file: &Path, all: &Value, was: &[u8]) -> io::Result<bool> {
    let file = fs::canonicalize(file).unwrap_or_else(|_| file.into());
    let folder = file.parent().ok_or(io::ErrorKind::NotFound)?;
    fs::create_dir_all(folder)?;
    let new = folder.join(format!("settings.json.{}.new", std::process::id()));
    let _ = fs::remove_file(&new);
    let done = (|| {
        // Settings can hold keys, so nobody else may read the new file, not even for a moment.
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut out = options.open(&new)?;
        out.write_all(format!("{}\n", serde_json::to_string_pretty(all)?).as_bytes())?;
        out.sync_all()?;
        if let Ok(old) = fs::metadata(&file) { fs::set_permissions(&new, old.permissions())? }
        if fs::read(&file).unwrap_or_default() != was { return Ok(false) }
        fs::rename(&new, &file).map(|_| true)
    })();
    if !matches!(done, Ok(true)) { let _ = fs::remove_file(&new); }
    done
}

#[tauri::command]
pub fn linked(app: AppHandle) -> bool { (|| Ok::<_, String>(has(&read(&settings(&app)?)?.0, &me(&app)?)))().unwrap_or(false) }
/// Returns if questions come here now.
#[tauri::command]
pub fn link(app: AppHandle, on: bool) -> Result<bool, String> {
    let (file, me) = (settings(&app)?, me(&app)?);
    if on { stays(&me.program)? }
    for _ in 0..5 {
        let (mut all, was) = read(&file)?;
        change(&mut all, &me, on)?;
        if write(&file, &all, &was).map_err(|e| format!("I cannot change your Claude settings.json. {e}"))? { return Ok(on) }
    }
    Err("Your Claude settings.json changes all the time. Please try again.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(program: &str) -> Me { Me { program: program.into(), file: "nudaeng".into(), title: "nudaeng".into() } }

    #[test]
    fn knows_an_older_entry() {
        let miso = Me { program: String::new(), file: "big-miso".into(), title: letters("Big Miso") };
        let known = |command: &str| ours(&json!({ "command": command, "args": [crate::ask::FLAG] }), &miso);
        for name in ["big-miso", "Big Miso.AppImage", "Big Miso_1.0.0_amd64.AppImage", "Big.Miso_1.0.0_amd64.AppImage", "Big_Miso_1.0.0_amd64_0123456789abcdef.AppImage", "Big Miso_1.0.0_amd64 (1).AppImage"] { assert!(known(&format!("/home/me/{name}")), "{name}") }
        for name in ["miso", "Big_1.0.0_amd64.AppImage", "Big Miso 2_1.0.0_amd64.AppImage", "Miso_1.0.0_amd64.AppImage", "editor.AppImage"] { assert!(!known(&format!("/home/me/{name}")), "{name}") }
        assert_eq!((letters("Café"), letters("누댕이")), ("café".into(), "누댕이".into()));
    }

    #[test]
    fn changes_only_its_own_entry() {
        let text = r#"{"model":"opus","hooks":{"Stop":[{"hooks":[{"type":"command","command":"x"}]}],"PermissionRequest":[{"matcher":"Bash","hooks":[{"type":"command","command":"other"}]}]},"zeta":1,"alpha":[2]}"#;
        let (before, me): (Value, _) = (serde_json::from_str(text).unwrap(), &at("/Applications/Nudaeng.app/Contents/MacOS/nudaeng"));
        let mut all = before.clone();
        change(&mut all, &at("/old/place/nudaeng"), true).unwrap();
        assert!(!has(&all, me));
        change(&mut all, me, true).unwrap();
        change(&mut all, me, true).unwrap();
        assert!(has(&all, me));
        assert_eq!(all["hooks"][EVENT].as_array().unwrap().len(), 2, "one entry, however often it is added, and none from the old place");
        change(&mut all, me, false).unwrap();
        assert_eq!(all.to_string(), text, "nothing else changed, also not the order");
        change(&mut all, &at("/home/me/apps/Nudaeng_1.2.0_amd64.AppImage"), true).unwrap();
        change(&mut all, &at("/home/me/apps/Nudaeng_1.3.0_amd64.AppImage"), true).unwrap();
        assert_eq!(all["hooks"][EVENT].as_array().unwrap().len(), 2, "a newer version takes the place of the older one");
        let mut empty = json!({});
        change(&mut empty, me, true).unwrap();
        change(&mut empty, me, false).unwrap();
        assert_eq!(empty, json!({}));
        assert!(change(&mut json!({ "hooks": [] }), me, true).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn knows_its_own_image() {
        let (folder, file) = (std::env::temp_dir(), Some(OsString::from("/home/me/Pet.AppImage")));
        assert_eq!(image(&fs::canonicalize(&folder).unwrap().join("usr/bin/pet"), Some(folder.clone().into()), file.clone()), Some("/home/me/Pet.AppImage".into()));
        assert_eq!(image(Path::new("/usr/bin/pet"), Some(folder.into()), file.clone()), None, "started from the terminal of another one");
        assert_eq!(image(Path::new("/usr/bin/pet"), None, file), None);
    }

    #[cfg(unix)]
    #[test]
    fn wants_a_place_of_its_own() {
        use std::os::unix::fs::PermissionsExt;
        assert!(stays("/Volumes/Pet/Pet.app/Contents/MacOS/pet").is_err() || !cfg!(target_os = "macos"));
        let folder = std::env::temp_dir().join(format!("desk-pet-place-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let open = |mode: u32| { fs::set_permissions(&folder, fs::Permissions::from_mode(mode)).unwrap(); open_to_others(&fs::metadata(&folder).unwrap()) };
        assert!(!open(0o755) && open(0o757));
        assert!(!cfg!(target_os = "macos") || open(0o775));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn leaves_a_broken_file_alone() {
        let folder = std::env::temp_dir().join(format!("desk-pet-link-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("settings.json");
        assert_eq!(read(&file), Ok((json!({}), vec![])));
        fs::write(&file, "{ \"model\": ").unwrap();
        assert!(read(&file).is_err());
        assert!(!write(&file, &json!({}), b"older text").unwrap(), "somebody else was faster");
        assert!(write(&file, &json!({ "model": "opus" }), b"{ \"model\": ").unwrap());
        assert_eq!((read(&file).unwrap().0, fs::read_dir(&folder).unwrap().count()), (json!({ "model": "opus" }), 1));
        fs::remove_dir_all(folder).unwrap();
    }
}
