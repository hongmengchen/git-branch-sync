//! Trusted HD window -> local executable / official plugin -> hd-pty.
//! Serialize plugin changes with while_idle. PTY commands are reserved for the host.

use hd_pty::TerminalManager;
use serde_json::json;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock},
    time::Duration,
};
use tauri::{Emitter, Manager, State, WebviewWindow};

type Result<T> = std::result::Result<T, String>;

fn trusted(window: &WebviewWindow) -> Result<()> {
    harness_desktop::trusted(window)?;
    if window.label() != "main" {
        return Err("仅主窗口可使用终端".into());
    }
    Ok(())
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|err| err.into_inner())
}

// The UI sends a zero-length pty_write after xterm consumes 16 frames.
// No extra IPC methods or payload fields. At most 32 * 32 KiB in flight.
const RECEIPT: usize = 16;
#[derive(Default)]
struct Window {
    outstanding: usize,
    closing: bool,
}
#[derive(Default)]
struct Flow {
    state: Mutex<Window>,
    changed: Condvar,
}
impl Flow {
    fn reserve(&self, connected: impl Fn() -> bool) -> bool {
        loop {
            let (mut state, _) = self
                .changed
                .wait_timeout_while(lock(&self.state), Duration::from_secs(10), |s| {
                    !s.closing && s.outstanding >= 2 * RECEIPT
                })
                .unwrap_or_else(|err| err.into_inner());
            if state.closing || state.outstanding < 2 * RECEIPT {
                state.outstanding += 1;
                return true;
            }
            // A minimized WebView can suspend JS. Wait for it to resume
            // instead of killing a running tool merely because it is hidden.
            drop(state);
            if !connected() {
                return false;
            }
        }
    }
    fn consumed(&self) {
        let mut state = lock(&self.state);
        if state.outstanding >= RECEIPT {
            state.outstanding -= RECEIPT;
            self.changed.notify_one();
        }
    }
    fn finish(&self) {
        lock(&self.state).closing = true;
        self.changed.notify_all();
    }
}
struct Session {
    plugin: Option<String>,
    flow: Arc<Flow>,
}

static LIVE: Mutex<BTreeMap<String, Session>> = Mutex::new(BTreeMap::new());
// Only launch and lifecycle mutations share this gate. Never call into the
// store while holding LIVE, nor hold LIVE while waiting on a child or WebView.
static LAUNCH: Mutex<()> = Mutex::new(());

fn close(manager: &TerminalManager, id: &str) -> Result<()> {
    if let Some(session) = lock(&LIVE).get(id) {
        session.flow.finish();
    }
    manager.close(id)
}

fn validate(program: &str, args: &[String], cwd: &Path) -> Result<()> {
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err("请选择有效的项目绝对路径".into());
    }
    if program.is_empty()
        || program.len() > 96
        || !program.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'.' | b'_')
        })
    {
        return Err("不支持此终端程序".into());
    }
    if args.len() > 64
        || args
            .iter()
            .any(|s| s.len() > 4096 || s.contains(['\0', '\n', '\r']))
    {
        return Err("终端参数格式无效".into());
    }
    // Match resumeRequest in the UI. A host focus event cannot turn into
    // an arbitrary agent prompt, shell command or permission override.
    if !args.is_empty() && matches!(program, "codex" | "claude" | "agy" | "lazygit") {
        let flag = if program == "codex" {
            "resume"
        } else {
            "--resume"
        };
        if program == "lazygit"
            || args.len() != 2
            || args[0] != flag
            || args[1].len() > 128
            || !args[1].starts_with(|c: char| c.is_ascii_alphanumeric())
            || !args[1]
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        {
            return Err("无效的会话恢复参数".into());
        }
    }
    Ok(())
}

fn local(program: &str, args: &mut Vec<String>) -> Result<Option<PathBuf>> {
    if program == "powershell.exe" {
        if !args.is_empty() {
            return Err("PowerShell 入口不接受启动参数".into());
        }
        args.extend(["-NoLogo".into(), "-NoProfile".into()]);
        #[cfg(windows)]
        {
            let system = std::env::var_os("SystemRoot")
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
                .ok_or("未找到 Windows 系统目录")?;
            return Ok(Some(
                system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"),
            ));
        }
        #[cfg(not(windows))]
        return Ok(Some(PathBuf::from("pwsh")));
    }
    if !matches!(program, "codex" | "claude" | "agy" | "lazygit") {
        return Ok(None);
    }
    let name = format!("{program}{}", std::env::consts::EXE_SUFFIX);
    let path = std::env::var_os("PATH").unwrap_or_default();
    let home = std::env::home_dir().map(|p| p.join(".local/bin"));
    for dir in std::env::split_paths(&path)
        .chain(home)
        .filter(|p| p.is_absolute())
    {
        let file = dir.join(&name);
        if file.is_file() {
            return Ok(Some(file));
        }
        // Native Codex packaged by npm. Never execute a .cmd shim or evaluate
        // a wrapper script. Only look under the fixed vendor paths.
        #[cfg(all(windows, target_arch = "x86_64"))]
        if program == "codex" {
            let package = dir.join("node_modules/@openai/codex");
            for base in [
                package.join("node_modules/@openai/codex-win32-x64"),
                package,
            ] {
                let file = base.join("vendor/x86_64-pc-windows-msvc/codex/codex.exe");
                if file.is_file() {
                    return Ok(Some(file));
                }
            }
        }
    }
    Err(format!("未找到 {name}，请安装原生程序并将其加入 PATH。"))
}

fn resolve(
    host: &harness_desktop::Host,
    program: &str,
    mut args: Vec<String>,
) -> Result<(PathBuf, Vec<String>, Option<String>)> {
    if let Some(file) = local(program, &mut args)? {
        return Ok((file, args, None));
    }
    // Installed community manifests cannot opt themselves into native access.
    if !harness_desktop::manifest::official(program) {
        return Err("只允许启动受支持的本机程序和官方插件".into());
    }
    let id = program.to_owned();
    let (root, manifest) = host.store.lookup(&id)?;
    let (exe, mut preset) = harness_desktop::rpc::executable(
        &root,
        &host.store.payload.join("runtime"),
        &manifest.entries.tui.ok_or("无终端")?,
    )?;
    if harness_desktop::manifest::TOKENS.contains(&id.as_str()) {
        if !args.is_empty() {
            return Err("凭据工具仅允许交互启动".into());
        }
        preset.push("--hd-tui-v2".into());
    }
    preset.extend(args);
    Ok((exe, preset, Some(id)))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn pty_open(
    window: WebviewWindow,
    host: State<'_, harness_desktop::Host>,
    manager: State<'_, TerminalManager>,
    program: String,
    args: Vec<String>,
    cwd: String,
    cols: u16,
    rows: u16,
) -> Result<String> {
    trusted(&window)?;
    let cwd = Path::new(&cwd);
    validate(&program, &args, cwd)?;
    let _gate = lock(&LAUNCH);
    let (file, mut args, plugin) = resolve(&host, &program, args)?;
    // The desktop sends home when no project is selected. Only the three
    // built-in TUI adapters advertise --project, not the token utilities.
    if plugin.is_some()
        && harness_desktop::manifest::BUILTINS.contains(&program.as_str())
        && std::env::home_dir().as_deref() != Some(cwd)
        && !args
            .iter()
            .any(|arg| arg == "--project" || arg.starts_with("--project="))
    {
        args.push("--project".into());
        args.push(cwd.to_str().ok_or("项目目录编码无效")?.into());
    }
    let flow = Arc::new(Flow::default());
    let output_flow = flow.clone();
    // Callbacks run on independent threads and may win the race with open.
    // Block only the first callback until the assigned ID is registered.
    let key = Arc::new(OnceLock::<Option<String>>::new());
    let output_id = key.clone();
    let exit_id = key.clone();
    let output_window = window.clone();
    let result = manager.open(
        file.to_str().ok_or("终端程序路径无效")?,
        &args,
        cwd,
        cols,
        rows,
        move |bytes| {
            let Some(id) = output_id.wait() else { return };
            if !output_flow.reserve(|| output_window.get_webview_window("main").is_some())
                || output_window
                    .emit_to("main", "hd-pty", json!({"id":id,"bytes":bytes}))
                    .is_err()
            {
                output_flow.finish();
                let _ = output_window.state::<TerminalManager>().close(id);
            }
        },
        move || {
            let Some(id) = exit_id.wait() else { return };
            lock(&LIVE).remove(id);
            let _ = window.emit_to("main", "hd-pty", json!({"id":id,"exit":true}));
        },
    );
    if let Ok(id) = &result {
        lock(&LIVE).insert(id.clone(), Session { plugin, flow });
    }
    let _ = key.set(result.as_ref().ok().cloned());
    result
}

#[tauri::command]
async fn pty_write(
    window: WebviewWindow,
    manager: State<'_, TerminalManager>,
    id: String,
    bytes: Vec<u8>,
) -> Result<()> {
    trusted(&window)?;
    if bytes.is_empty() {
        if let Some(session) = lock(&LIVE).get(&id) {
            session.flow.consumed()
        }
        return Ok(());
    }
    manager.write(&id, &bytes)
}

#[tauri::command]
async fn pty_resize(
    window: WebviewWindow,
    manager: State<'_, TerminalManager>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<()> {
    trusted(&window)?;
    manager.resize(&id, cols, rows)
}

#[tauri::command]
async fn pty_close(
    window: WebviewWindow,
    manager: State<'_, TerminalManager>,
    id: String,
) -> Result<()> {
    trusted(&window)?;
    close(&manager, &id)
}

pub fn handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![pty_open, pty_write, pty_resize, pty_close]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_literal_resume_arguments() {
        let dir = std::env::temp_dir();
        for (client, flag) in [
            ("codex", "resume"),
            ("claude", "--resume"),
            ("agy", "--resume"),
        ] {
            let args = [flag.into(), "synthetic-01".into()];
            assert!(validate(client, &args, &dir).is_ok());
            for bad in ["--flag", "a b", "bad\r\n", "fake;command", ""] {
                assert!(validate(client, &[flag.into(), bad.into()], &dir).is_err());
            }
            assert!(validate(client, &[flag.into(), "ok".into(), "extra".into()], &dir).is_err());
        }
        assert!(validate("codex", &[], Path::new("relative")).is_err());
        assert!(validate("../codex", &[], &dir).is_err());
        assert!(local("powershell.exe", &mut vec!["-command".into()]).is_err());
        assert!(local("cmd.exe", &mut vec![]).unwrap().is_none());
    }

    #[test]
    fn flow_stops_at_window_and_resumes_on_receipt_or_close() {
        let flow = Flow::default();
        flow.consumed();
        for _ in 0..2 * RECEIPT {
            assert!(flow.reserve(|| true));
        }
        for closing in [false, true] {
            std::thread::scope(|scope| {
                let (tx, rx) = std::sync::mpsc::channel();
                let f = &flow;
                scope.spawn(move || tx.send(f.reserve(|| false)).unwrap());
                assert!(rx.recv_timeout(Duration::from_millis(40)).is_err());
                if closing {
                    flow.finish()
                } else {
                    flow.consumed()
                }
                assert!(rx.recv_timeout(Duration::from_secs(2)).unwrap());
            });
            if !closing {
                for _ in 1..RECEIPT {
                    assert!(flow.reserve(|| true));
                }
            }
        }
    }
}

pub fn while_idle(id: &str, perform: &mut dyn FnMut() -> Result<()>) -> Result<()> {
    let _gate = lock(&LAUNCH);
    if lock(&LIVE)
        .values()
        .any(|v| v.plugin.as_deref() == Some(id))
    {
        return Err("请先关闭对应终端标签页".into());
    }
    perform()
}
