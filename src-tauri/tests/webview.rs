#![cfg(windows)]
// Real WebView2 and the packaged HTML on two origins. No real services,
// updater, tray, profile, network or external windows are started by this test.
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager, WebviewWindow};

#[tauri::command]
fn hd_state(window: WebviewWindow) -> Value {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("generated/resources/plugins/skill-stats/ui");
    assert!(dir.join("index.html").is_file());
    window
        .asset_protocol_scope()
        .allow_directory(&dir, true)
        .unwrap();
    json!({"settings":{"theme":"system","pet":false,"autostart":false},"home":"",
 "plugins":[{"id":"skill-stats","name":"Skill Stats","enabled":true,"locked":false,"version":"2.0.0-beta.1","builtin":true,
 "gui":dir.join("index.html"),"contributes":{"label":"技能统计"},"permissions":[]}]})
}
#[tauri::command]
fn hd_catalog() -> Value {
    json!([])
}
#[tauri::command]
fn hd_linked() -> Value {
    Value::Null
}
#[tauri::command]
fn trace(note: String) {
    println!("webview: {note}")
}
#[tauri::command]
fn hd_call(app: AppHandle, id: String, method: String, args: Vec<Value>) -> Value {
    assert_eq!(id, "skill-stats");
    println!("native {method}");
    match method.as_str() {
        "LoadSettings" => json!({"Theme":"system","Codex":"","Claude":"","Antigravity":""}),
        "Scan" => json!({"Failed":0,"Sessions":1}),
        "GetStats" => {
            json!({"Total":1,"Days":1,"Ranks":[{"Skill":"fixture","Count":1,"Last":"2026-01-01T00:00:00Z","Sessions":1,"Codex":1,"Claude":0,"Antigravity":0}]})
        }
        "GetHistory" => {
            if args[1] == "fixture" {
                app.exit(0)
            }
            json!([])
        }
        _ => Value::Null,
    }
}
#[test]
#[ignore = "requires staged HD and a Windows WebView2 runtime"]
fn hidden_stats_frame() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let root = std::env::temp_dir().join(format!("hd-wv2-test-{}", std::process::id()));
    std::fs::create_dir(&root).unwrap();
    let app=tauri::Builder::default().any_thread()
 .plugin(tauri_plugin_updater::Builder::new().build())
 .invoke_handler(tauri::generate_handler![hd_state,hd_catalog,hd_call,hd_linked,trace])
 .setup(move|app|{
 let w=tauri::WebviewWindowBuilder::new(app,"main",tauri::WebviewUrl::App("index.html".into()))
 .data_directory(root).visible(false).focused(false).skip_taskbar(true)
 .initialization_script(r#"if(window===window.top){
 const report=note=>window.__TAURI__?.core.invoke('trace',{note})
 addEventListener('error',e=>report(e.message||'error'))
 addEventListener('securitypolicyviolation',e=>report(e.violatedDirective))
 setTimeout(()=>report(document.body.innerText.slice(0,120)+' / '+document.querySelector('iframe')?.src?.split('/').at(-1)),4500)
 }"#).build()?;
 assert!(!w.is_visible()?);
 let a=app.handle().clone();std::thread::spawn(move||{std::thread::sleep(Duration::from_secs(16));a.exit(2);});
 Ok(())
 }).build(context).unwrap();
    assert_eq!(
        app.run_return(|_, _| {}),
        0,
        "GetHistory round trip did not complete"
    )
}
