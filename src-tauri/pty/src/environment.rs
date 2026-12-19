use std::{collections::BTreeMap, ffi::OsString};

// Fail closed, including for future provider-specific credential names. In
// particular do not forward *_PROXY URLs, SSH_AUTH_SOCK or runtime injection
// options (NODE_OPTIONS, LD_PRELOAD, GIT_CONFIG_*, ...).
const ALLOWED: &[&str] = &[
    "PATH",
    "PATHEXT",
    "SYSTEMROOT",
    "WINDIR",
    "SYSTEMDRIVE",
    "COMSPEC",
    "OS",
    "PROCESSOR_ARCHITECTURE",
    "NUMBER_OF_PROCESSORS",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "PROGRAMW6432",
    "PROGRAMDATA",
    "COMMONPROGRAMFILES",
    "COMMONPROGRAMFILES(X86)",
    "COMMONPROGRAMW6432",
    "APPDATA",
    "LOCALAPPDATA",
    "USERPROFILE",
    "USERNAME",
    "PUBLIC",
    "HOMEDRIVE",
    "HOMEPATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LANGUAGE",
    "LC_ALL",
    "LC_CTYPE",
    "LC_MESSAGES",
    "LC_TIME",
    "TZ",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_STATE_HOME",
    "XDG_CACHE_HOME",
    "XDG_RUNTIME_DIR",
    "PSMODULEPATH",
    "CARGO_HOME",
    "RUSTUP_HOME",
    "JAVA_HOME",
    "GOPATH",
    "GOROOT",
    "VIRTUAL_ENV",
    "CODEX_HOME",
    "CLAUDE_CONFIG_DIR",
];

fn filter(lookup: impl Fn(&str) -> Option<OsString>) -> BTreeMap<String, OsString> {
    let mut env = BTreeMap::new();
    for &name in ALLOWED {
        if let Some(value) = lookup(name) {
            env.insert(name.to_owned(), value);
        }
    }
    env.insert("TERM".into(), "xterm-256color".into());
    env.insert("COLORTERM".into(), "truecolor".into());
    env.insert("TERM_PROGRAM".into(), "HarnessDesk".into());
    env
}

pub(crate) fn child() -> BTreeMap<String, OsString> {
    filter(|key| std::env::var_os(key))
}

#[test]
fn allowlist() {
    let present = [
        "PATH",
        "USER",
        "TERM",
        "OPENAI_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "NPM_TOKEN",
        "GITHUB_TOKEN",
        "PASSWORD",
        "SSH_AUTH_SOCK",
        "AWS_SECRET_ACCESS_KEY",
        "SOME_NEW_CREDENTIAL",
        "HTTPS_PROXY",
        "LD_PRELOAD",
        "NODE_OPTIONS",
        "RUSTC_WRAPPER",
        "GIT_CONFIG_COUNT",
        "LC_SECRET",
    ];
    let env = filter(|key| present.contains(&key).then(|| "mock".into()));
    assert_eq!(env.len(), 5);
    assert_eq!(env["USER"], "mock");
    assert_eq!(env["PATH"], "mock");
    assert_eq!(env["TERM"], "xterm-256color");
}
