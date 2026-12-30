//! Reads what Claude Code keeps about its own sessions. It only reads. The page decides what it means.
//! `<Claude folder>/sessions/<process>.json` holds the status of every session. The transcript in `<Claude folder>/projects` tells which tool ran last and how the turn ended.
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// All times are in milliseconds.
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    id: String,
    name: String,
    /// It runs in VS Code, so a link can open it.
    editor: bool,
    status: String,
    waiting_for: String,
    prompted_at: i64,
    helpers: usize,
    #[serde(flatten)]
    seen: Seen,
}

/// What the transcript told so far.
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Seen {
    tool: String,
    tool_at: i64,
    compacted_at: i64,
    failed_at: i64,
    failure: String,
    stopped_at: i64,
    /// The end of the last answer, when Claude waits for you after it.
    said: String,
    said_at: i64,
}

#[derive(Default)]
struct Transcript { file: Option<PathBuf>, read: u64, seen: Seen }

pub struct Claude { folder: PathBuf, transcripts: HashMap<String, Transcript> }

/// A transcript can be very long. Only this much of its end counts.
const TAIL: u64 = 256 * 1024;
/// So many letters from the end of an answer are enough to find a question in it.
const SAID: usize = 700;

/// Where Claude Code keeps its files.
pub fn folder(home: PathBuf) -> PathBuf { std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|| home.join(".claude")) }

/// What Claude Code calls itself in VS Code.
const EDITOR: &str = "claude-vscode";
/// The folder of a chat that runs in VS Code now.
pub fn place(folder: &Path, id: &str) -> Option<PathBuf> {
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return None }
    list(&folder.join("sessions")).filter(|f| f.extension().is_some_and(|e| e == "json")).filter_map(|f| serde_json::from_slice::<Value>(&fs::read(f).ok()?).ok())
        .find(|about| about["sessionId"] == id && about["entrypoint"] == EDITOR && about["pid"].as_u64().is_some_and(|p| alive(p as u32)))?["cwd"].as_str().map(PathBuf::from)
}

impl Claude {
    pub fn new(folder: PathBuf) -> Self { Self { folder, transcripts: HashMap::new() } }

    pub fn sessions(&mut self) -> Vec<Session> {
        let mut found = Vec::new();
        for file in list(&self.folder.join("sessions")).filter(|f| f.extension().is_some_and(|e| e == "json")) {
            let Some(about) = fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
            let (Some(id), Some(status), Some(process)) = (about["sessionId"].as_str(), about["status"].as_str(), about["pid"].as_u64()) else { continue };
            if !alive(process as u32) { continue }
            let transcript = self.transcripts.entry(id.into()).or_default();
            transcript.follow(&self.folder, id);
            let helpers = if status == "idle" { 0 } else { transcript.helpers() };
            // Both kinds of slash, because a Windows path uses the other one.
            let folder = about["cwd"].as_str().and_then(|c| c.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next()).filter(|n| !n.is_empty()).unwrap_or("Claude");
            // A derived name is only the folder with a number.
            let name = about["name"].as_str().map(str::trim).filter(|n| !n.is_empty() && about["nameSource"] != "derived").unwrap_or(folder);
            found.push(Session { id: id.into(), name: name.into(), editor: about["entrypoint"] == EDITOR, status: status.into(), waiting_for: about["waitingFor"].as_str().unwrap_or_default().into(), prompted_at: about["promptedAt"].as_i64().unwrap_or(0), helpers, seen: transcript.seen.clone() });
        }
        self.transcripts.retain(|id, _| found.iter().any(|s| &s.id == id));
        found
    }
}

impl Transcript {
    fn follow(&mut self, folder: &Path, id: &str) {
        if self.file.is_none() { self.file = list(&folder.join("projects")).map(|p| p.join(format!("{id}.jsonl"))).find(|f| f.is_file()) }
        let Some(mut file) = self.file.as_ref().and_then(|f| File::open(f).ok()) else { return };
        let size = file.metadata().map(|m| m.len()).unwrap_or(0);
        if size == self.read { return }
        let from = if self.read > size || size - self.read > TAIL { size.saturating_sub(TAIL) } else { self.read };
        let mut new = Vec::new();
        if file.seek(SeekFrom::Start(from)).is_err() || file.take(size - from).read_to_end(&mut new).is_err() { return }
        // The last line may still be on its way.
        let whole = new.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1);
        self.read = from + whole as u64;
        for line in new[..whole].split(|b| *b == b'\n') {
            if let Ok(entry) = serde_json::from_slice::<Value>(line) { self.seen.take(&entry) }
        }
    }

    /// A subagent counts as running while its own file keeps growing.
    fn helpers(&self) -> usize {
        let Some(folder) = self.file.as_ref().map(|f| f.with_extension("").join("subagents")) else { return 0 };
        let fresh = |f: &PathBuf| fs::metadata(f).and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).is_some_and(|age| age < Duration::from_secs(30));
        list(&folder).filter(|f| f.extension().is_some_and(|e| e == "jsonl")).filter(fresh).count()
    }
}

impl Seen {
    fn take(&mut self, entry: &Value) {
        let when = entry["timestamp"].as_str().and_then(millis).unwrap_or(0);
        let content = &entry["message"]["content"];
        match entry["type"].as_str() {
            Some("system") if entry["subtype"] == "compact_boundary" => self.compacted_at = when,
            Some("assistant") if entry["isApiErrorMessage"] == true => { self.failed_at = when; self.failure = entry["error"].as_str().unwrap_or_default().into() }
            Some("assistant") => {
                self.failed_at = 0;
                self.said.clear();
                if entry["message"]["stop_reason"] == "end_turn" && let Some(text) = content.as_array().and_then(|c| c.iter().rev().find_map(|b| b["text"].as_str())) {
                    let from = text.char_indices().rev().nth(SAID).map_or(0, |(i, _)| i);
                    (self.said, self.said_at) = (text[from..].into(), when);
                }
                if let Some(tool) = content.as_array().and_then(|c| c.iter().rev().find(|b| b["type"] == "tool_use")).and_then(|b| b["name"].as_str()) { self.tool = tool.into(); self.tool_at = when }
            }
            Some("user") => {
                let text = content.as_str().or_else(|| content.as_array().and_then(|c| c.iter().find_map(|b| b["text"].as_str()))).unwrap_or_default();
                self.said.clear();
                if text.starts_with("[Request interrupted by user") { self.stopped_at = when }
            }
            _ => {}
        }
    }
}

fn list(folder: &Path) -> impl Iterator<Item = PathBuf> { fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path()) }

/// "2026-12-28T05:27:27.365Z" in milliseconds since 1970.
fn millis(text: &str) -> Option<i64> {
    let part = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let (y, m, d) = (part(0, 4)?, part(5, 7)?, part(8, 10)?);
    // Days since 1970, counting years from March so that a leap day comes last.
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    let days = 365 * y + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d - 1 - 719_468;
    Some(((days * 24 + part(11, 13)?) * 60 + part(14, 16)?) * 60_000 + part(17, 19)? * 1000 + part(20, 23).unwrap_or(0))
}

#[cfg(unix)]
fn alive(process: u32) -> bool {
    // Signal 0 only asks if the process is there.
    unsafe { libc::kill(process as i32, 0) == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM) }
}

#[cfg(windows)]
fn alive(process: u32) -> bool {
    use windows_sys::Win32::{Foundation::{CloseHandle, STILL_ACTIVE}, System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION}};
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process);
        if handle.is_null() { return false }
        let mut code = 0;
        let ok = GetExitCodeProcess(handle, &mut code);
        CloseHandle(handle);
        ok != 0 && code == STILL_ACTIVE as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_times() {
        assert_eq!(millis("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(millis("2024-02-29T12:00:00Z"), Some(1_709_208_000_000));
        assert_eq!(millis("2026-12-28T05:27:27.365Z"), Some(1_798_435_647_365));
        assert_eq!(millis("soon"), None);
    }

    #[test]
    fn reads_a_session() {
        let home = std::env::temp_dir().join(format!("desk-pet-test-{}", std::process::id()));
        let (sessions, project) = (home.join(".claude/sessions"), home.join(".claude/projects/some-project"));
        fs::create_dir_all(&sessions).unwrap();
        fs::create_dir_all(project.join("abc/subagents")).unwrap();
        let write = |process: u32, id: &str, cwd: &str, status: &str| fs::write(sessions.join(format!("{process}.json")), serde_json::json!({ "pid": process, "sessionId": id, "cwd": cwd, "status": status, "promptedAt": 5 }).to_string()).unwrap();
        write(std::process::id(), "abc", "C:\\work\\my-app", "busy");
        write(4_000_000, "gone", "/work/old", "busy");
        fs::write(project.join("abc/subagents/agent-1.jsonl"), "{}").unwrap();
        let line = |value: Value| format!("{value}\n");
        let transcript = project.join("abc.jsonl");
        fs::write(&transcript, line(serde_json::json!({ "type": "assistant", "timestamp": "1970-01-01T00:00:01.000Z", "message": { "content": [{ "type": "tool_use", "name": "Grep" }] } })) + "{\"type\":\"assist").unwrap();

        let mut claude = Claude { folder: home.join(".claude"), transcripts: HashMap::new() };
        let found = claude.sessions();
        assert_eq!(found.len(), 1, "a process that is gone does not count");
        assert_eq!((found[0].name.as_str(), found[0].helpers, found[0].seen.tool.as_str(), found[0].seen.tool_at), ("my-app", 1, "Grep", 1000));

        assert!(!found[0].editor && place(&claude.folder, "abc").is_none(), "a terminal has no link");

        // Claude Code names a chat after a while.
        let named = |source: &str| fs::write(sessions.join(format!("{}.json", std::process::id())), serde_json::json!({ "pid": std::process::id(), "sessionId": "abc", "cwd": "/work/my-app", "status": "idle", "entrypoint": "claude-vscode", "name": "Fix the cart", "nameSource": source }).to_string()).unwrap();
        named("auto");
        assert_eq!((claude.sessions()[0].name.as_str(), claude.sessions()[0].editor), ("Fix the cart", true));
        assert_eq!((place(&claude.folder, "abc"), place(&claude.folder, "abc&prompt=x"), place(&claude.folder, "gone")), (Some("/work/my-app".into()), None, None));
        named("derived");
        assert_eq!(claude.sessions()[0].name, "my-app");

        // The half line is finished later, and an error follows.
        let more = line(serde_json::json!({ "type": "assistant", "timestamp": "1970-01-01T00:00:03.000Z", "isApiErrorMessage": true, "error": "rate_limit", "message": { "content": [] } }));
        fs::write(&transcript, fs::read_to_string(&transcript).unwrap() + "ant\"}\n" + &more).unwrap();
        let found = claude.sessions();
        assert_eq!((found[0].seen.failed_at, found[0].seen.failure.as_str(), found[0].seen.tool.as_str()), (3000, "rate_limit", "Grep"));
        fs::remove_dir_all(home).unwrap();
    }
}
