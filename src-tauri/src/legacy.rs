//! Only the trusted settings window can request a registered legacy uninstaller.
use serde_json::Value;
use tauri::WebviewWindow;
#[tauri::command]
pub async fn legacy_apps(
    window: WebviewWindow,
    id: Option<String>,
    remove: Option<bool>,
) -> Result<Value, String> {
    harness_desktop::trusted(&window)?;
    if id.as_deref().is_some_and(|s| {
        !matches!(
            s,
            "harness-desk" | "git-branch-manager" | "harness-sessions" | "skill-stats"
        )
    }) {
        return Err("未知的旧版应用".into());
    }
    tauri::async_runtime::spawn_blocking(move || run(id, remove.unwrap_or(false)))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(not(windows))]
fn run(_: Option<String>, _: bool) -> Result<Value, String> {
    Err("仅支持 Windows".into())
}
#[cfg(windows)]
fn run(id: Option<String>, remove: bool) -> Result<Value, String> {
    use std::os::windows::process::CommandExt;
    let exe =
        std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("找不到 Windows 目录")?)
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let output = std::process::Command::new(exe)
        .creation_flags(0x08000000)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("legacy.ps1"),
        ])
        .env("HD_LEGACY_MODE", if remove { "remove" } else { "verify" })
        .env("HD_LEGACY_PRODUCT", id.unwrap_or_default())
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "无法读取旧版安装信息".into())
}

pub fn handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![legacy_apps]
}
