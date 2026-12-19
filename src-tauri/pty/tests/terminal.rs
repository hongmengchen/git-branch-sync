//! This test executable doubles as a deterministic console application. No
//! user shell, profile, CLI, project or credential store is involved.
use hd_pty::{TerminalManager, MAX_BATCH_BYTES, MAX_TERMINALS, MAX_WRITE_BYTES};
use std::{
    env, fs,
    io::{self, IsTerminal, Read},
    path::{Path, PathBuf},
    process::Command,
    sync::{mpsc, Arc},
    thread,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(15);
const LITERAL: &str = "终端 & | $() %PATH% \"test\" \\\"A\\";

#[cfg(windows)]
fn dimensions() -> (i16, i16) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::Console::*;
    let mut info = CONSOLE_SCREEN_BUFFER_INFO::default();
    unsafe {
        assert_ne!(
            GetConsoleScreenBufferInfo(io::stdout().as_raw_handle(), &mut info),
            0
        );
    }
    let rect = info.srWindow;
    (rect.Right - rect.Left + 1, rect.Bottom - rect.Top + 1)
}

#[cfg(unix)]
fn dimensions() -> (i16, i16) {
    unsafe {
        let mut size: libc::winsize = std::mem::zeroed();
        assert_eq!(libc::ioctl(1, libc::TIOCGWINSZ, &mut size), 0);
        (size.ws_col as i16, size.ws_row as i16)
    }
}

fn line() -> String {
    let mut s = String::new();
    io::stdin().read_line(&mut s).unwrap();
    s.trim_end().to_owned()
}

#[cfg(windows)]
fn raw() {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::Console::*;
    unsafe {
        assert_ne!(
            SetConsoleMode(io::stdin().as_raw_handle(), ENABLE_VIRTUAL_TERMINAL_INPUT),
            0
        );
        assert_ne!(
            SetConsoleMode(
                io::stdout().as_raw_handle(),
                ENABLE_PROCESSED_OUTPUT
                    | ENABLE_VIRTUAL_TERMINAL_PROCESSING
                    | ENABLE_WRAP_AT_EOL_OUTPUT
            ),
            0
        );
    }
}
#[cfg(unix)]
fn raw() {
    unsafe {
        let mut t = std::mem::zeroed();
        assert_eq!(libc::tcgetattr(0, &mut t), 0);
        libc::cfmakeraw(&mut t);
        assert_eq!(libc::tcsetattr(0, libc::TCSANOW, &t), 0);
    }
}

fn executable() -> String {
    env::current_exe()
        .unwrap()
        .into_os_string()
        .into_string()
        .unwrap()
}

fn probe(mode: &str) {
    if mode == "grandchild" {
        fs::write("alive", std::process::id().to_string()).unwrap();
        thread::sleep(Duration::from_secs(90));
        return;
    }
    let streams = (
        io::stdin().is_terminal(),
        io::stdout().is_terminal(),
        io::stderr().is_terminal(),
    );
    assert_eq!(streams, (true, true, true));
    assert_eq!(env::var("TERM").unwrap(), "xterm-256color");
    assert!(env::var_os("HD_TEST_SECRET").is_none());
    assert_eq!(
        env::args().skip(3).collect::<Vec<_>>(),
        [LITERAL, "", "a b"]
    );
    assert!(Path::new("工作目录").is_file());
    match mode {
        "raw" => {
            raw();
            println!("\x1b[31mRAW-READY\x1b[0m");
            let mut bytes = [0; 5];
            io::stdin().read_exact(&mut bytes).unwrap();
            assert_eq!(&bytes, b"\x01\x02\x1b[A");
            println!("RAW-OK");
        }
        "stalled" => {
            raw();
            println!("STALLED");
            thread::sleep(Duration::from_secs(90));
        }
        "interactive" => {
            assert_eq!(dimensions(), (90, 26));
            println!("READY-中文");
            assert_eq!(line(), "测试🦀");
            assert_eq!(dimensions(), (111, 39));
            eprintln!("RESIZED-OK");
        }
        "burst" => {
            for i in 0..3000 {
                println!("{i:04}-abcdefghijklmnopqrstuvwxyz");
            }
            println!("BURST-END");
        }
        "tree" => {
            fs::write("parent", std::process::id().to_string()).unwrap();
            let mut cmd = Command::new(executable());
            cmd.args(["--probe", "grandchild"]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            }
            // The manager must also reclaim a detached grandchild.
            drop(cmd.spawn().unwrap());
            while fs::read_to_string("alive")
                .unwrap_or_default()
                .parse::<u32>()
                .is_err()
            {
                thread::sleep(Duration::from_millis(5));
            }
            println!("TREE-READY");
            line();
        }
        "idle" => {
            println!("IDLE-READY");
            line();
        }
        "fast" => println!("FAST-EXIT"),
        _ => panic!("unknown mode"),
    }
}

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let path = env::temp_dir().join(format!(
            "hd-pty 测试-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&path).unwrap();
        fs::write(path.join("工作目录"), "").unwrap();
        Self(path)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        // The Windows console host can briefly retain a cwd handle after
        // the last client exits. Do not leave empty fixture directories.
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            match fs::remove_dir_all(&self.0) {
                Ok(()) => return,
                Err(e) if e.kind() == io::ErrorKind::NotFound => return,
                Err(_) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
                Err(_) if thread::panicking() => return,
                Err(e) => panic!("temporary PTY fixture still in use: {e}"),
            }
        }
    }
}

struct View {
    id: String,
    events: mpsc::Receiver<Option<Vec<u8>>>,
    bytes: Vec<u8>,
    batches: usize,
}
fn args(mode: &str) -> Vec<String> {
    ["--probe", mode, LITERAL, "", "a b"]
        .map(String::from)
        .to_vec()
}
impl View {
    fn launch(manager: &TerminalManager, cwd: &Path, mode: &str) -> Self {
        Self::launch_program(manager, cwd, mode, &executable())
    }
    fn launch_program(manager: &TerminalManager, cwd: &Path, mode: &str, program: &str) -> Self {
        let (output, events) = mpsc::channel();
        let end = output.clone();
        let id = manager
            .open(
                program,
                &args(mode),
                cwd,
                90,
                26,
                move |b| {
                    let _ = output.send(Some(b));
                },
                move || {
                    let _ = end.send(None);
                },
            )
            .unwrap();
        Self {
            id,
            events,
            bytes: Vec::new(),
            batches: 0,
        }
    }
    fn until(&mut self, marker: Option<&str>) {
        let deadline = Instant::now() + TIMEOUT;
        loop {
            match self
                .events
                .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            {
                Ok(Some(b)) => {
                    assert!(!b.is_empty() && b.len() <= MAX_BATCH_BYTES);
                    self.bytes.extend(b);
                    self.batches += 1;
                    if marker
                        .is_some_and(|s| self.bytes.windows(s.len()).any(|w| w == s.as_bytes()))
                    {
                        return;
                    }
                }
                Ok(None) if marker.is_none() => {
                    assert!(matches!(
                        self.events.recv_timeout(TIMEOUT),
                        Err(mpsc::RecvTimeoutError::Disconnected)
                    ));
                    return;
                }
                other => panic!(
                    "waiting for {marker:?}, got {other:?}, output {:?}",
                    String::from_utf8_lossy(&self.bytes[..self.bytes.len().min(600)])
                ),
            }
        }
    }
}

#[cfg(windows)]
fn observe(pid: u32) -> impl FnOnce() {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{Foundation::WAIT_OBJECT_0, System::Threading::*};
    unsafe {
        let handle = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        assert!(!handle.is_null());
        let child = OwnedHandle::from_raw_handle(handle);
        move || {
            assert_eq!(
                WaitForSingleObject(child.as_raw_handle(), 1000),
                WAIT_OBJECT_0
            )
        }
    }
}
#[cfg(unix)]
fn observe(pid: u32) -> impl FnOnce() {
    let exists = move || unsafe { libc::kill(pid as i32, 0) == 0 };
    assert!(exists());
    move || {
        for _ in 0..100 {
            if !exists() {
                return;
            }
            #[cfg(target_os = "linux")]
            if fs::read_to_string(format!("/proc/{pid}/stat"))
                .unwrap_or_default()
                .contains(") Z ")
            {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("grandchild survived");
    }
}

fn tree(how: &str) {
    let temp = Temp::new();
    let m = TerminalManager::default();
    let mut view = View::launch(&m, &temp.0, "tree");
    view.until(Some("TREE-READY"));
    let parent = observe(
        fs::read_to_string(temp.0.join("parent"))
            .unwrap()
            .parse()
            .unwrap(),
    );
    let verify = observe(
        fs::read_to_string(temp.0.join("alive"))
            .unwrap()
            .parse()
            .unwrap(),
    );
    match how {
        "close" => m.close(&view.id).unwrap(),
        "drop" => drop(m),
        "exit" => m.write(&view.id, b"done\r").unwrap(),
        _ => unreachable!(),
    }
    view.until(None);
    parent();
    verify();
}

#[cfg(windows)]
fn crash_host() {
    let m = TerminalManager::default();
    let mut v = View::launch(&m, &env::current_dir().unwrap(), "tree");
    v.until(Some("TREE-READY"));
    fs::write("started", b"").unwrap();
    let deadline = Instant::now() + TIMEOUT;
    while !Path::new("finish").exists() {
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(10));
    }
    // Deliberately skip the manager's Drop. Only the OS job remains.
    std::process::exit(0);
}

#[cfg(windows)]
fn crash_cleanup() {
    use std::os::windows::process::CommandExt;
    let temp = Temp::new();
    let mut host = Command::new(executable())
        .arg("--crash-host")
        .current_dir(&temp.0)
        .env_clear()
        .env("SYSTEMROOT", env::var_os("SYSTEMROOT").unwrap())
        .env("TEMP", &temp.0)
        .env("TMP", &temp.0)
        .creation_flags(0x08000000)
        .spawn()
        .unwrap();
    let deadline = Instant::now() + TIMEOUT;
    while !temp.0.join("started").exists() {
        assert!(host.try_wait().unwrap().is_none());
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(10));
    }
    let watch = |name: &str| {
        observe(
            fs::read_to_string(temp.0.join(name))
                .unwrap()
                .parse()
                .unwrap(),
        )
    };
    let parent = watch("parent");
    let grandchild = watch("alive");
    fs::write(temp.0.join("finish"), b"").unwrap();
    assert!(host.wait().unwrap().success());
    parent();
    grandchild();
    println!("ok: Windows job cleanup after host exits without Drop");
}

fn test() {
    fn contract<T: Default + Send + Sync>() {}
    contract::<TerminalManager>();
    let temp = Temp::new();
    let cwd = &temp.0;
    let m = TerminalManager::default();
    #[cfg(windows)]
    {
        // A name in the project must not shadow PATH. The private PATH is
        // initially empty, then contains only our own temporary executable.
        let program = "hd-test-tool";
        let name = format!("{program}.exe");
        fs::copy(executable(), cwd.join(&name)).unwrap();
        assert!(m
            .open(program, &args("fast"), cwd, 80, 24, |_| {}, || {})
            .is_err());
        fs::copy(
            executable(),
            PathBuf::from(env::var_os("PATH").unwrap()).join(name),
        )
        .unwrap();
        let mut v = View::launch_program(&m, cwd, "fast", program);
        v.until(Some("FAST-EXIT"));
        v.until(None);
        assert!(m
            .open("tool.cmd", &[], cwd, 80, 24, |_| {}, || {})
            .unwrap_err()
            .contains("脚本"));
        println!("ok: executable search, hidden temporary program and script rejection");
    }
    assert!(m
        .open(
            "hd-never-existing-test-executable",
            &[],
            cwd,
            80,
            24,
            |_| {},
            || {}
        )
        .is_err());
    assert!(m
        .open(
            &executable(),
            &[],
            &cwd.join("missing"),
            80,
            24,
            |_| {},
            || {}
        )
        .is_err());
    assert!(m.open("x", &[], cwd, 0, 24, |_| {}, || {}).is_err());
    assert!(m
        .open("x", &["bad\0data".into()], cwd, 80, 24, |_| {}, || {})
        .is_err());
    let mut v = View::launch(&m, cwd, "interactive");
    v.until(Some("READY-中文"));
    assert!(m.resize(&v.id, 0, 40).is_err());
    assert!(m.resize(&v.id, u16::MAX, 1).is_err());
    assert!(m.write(&v.id, &vec![0; MAX_WRITE_BYTES + 1]).is_err());
    m.resize(&v.id, 111, 39).unwrap();
    m.write(&v.id, "测试🦀\r".as_bytes()).unwrap();
    v.until(Some("RESIZED-OK"));
    v.until(None);
    assert!(m.write(&v.id, b"x").is_err());
    assert!(m.resize(&v.id, 90, 20).is_err());
    m.close(&v.id).unwrap();
    println!("ok: real terminal, dimensions, Unicode, argv, cwd, environment, validation");

    let mut v = View::launch(&m, cwd, "raw");
    v.until(Some("RAW-READY"));
    assert!(v.bytes.windows(2).any(|w| w == b"\x1b["));
    m.write(&v.id, b"\x01\x02\x1b[A").unwrap();
    v.until(Some("RAW-OK"));
    v.until(None);
    println!("ok: raw control bytes and cursor key");

    let mut v = View::launch(&m, cwd, "stalled");
    v.until(Some("STALLED"));
    let paste = vec![b'a'; MAX_WRITE_BYTES];
    let mut full = false;
    for _ in 0..16 {
        if let Err(e) = m.write(&v.id, &paste) {
            assert!(e.contains("繁忙"));
            full = true;
            break;
        }
    }
    assert!(full);
    m.close(&v.id).unwrap();
    v.until(None);
    println!("ok: bounded input queue and shutdown under load");

    let mut v = View::launch(&m, cwd, "burst");
    v.until(None);
    assert!(v.batches > 1);
    assert!(v.bytes.windows(9).any(|b| b == b"BURST-END"));
    println!(
        "ok: {} burst bytes in {} batches, exit after drain",
        v.bytes.len(),
        v.batches
    );
    for how in ["close", "drop", "exit"] {
        tree(how);
        println!("ok: descendant cleanup on {how}");
    }
    #[cfg(windows)]
    crash_cleanup();

    let m = Arc::new(m);
    let mut views = Vec::new();
    for _ in 0..MAX_TERMINALS - 1 {
        views.push(View::launch(&m, cwd, "idle"));
    }
    for v in &mut views {
        v.until(Some("IDLE-READY"));
    }
    let start = std::sync::Barrier::new(8);
    thread::scope(|scope| {
        let handles: Vec<_> = (0..8)
            .map(|_| {
                scope.spawn(|| {
                    start.wait();
                    m.open(&executable(), &args("idle"), cwd, 80, 24, |_| {}, || {})
                })
            })
            .collect();
        let mut winners = Vec::new();
        for t in handles {
            match t.join().unwrap() {
                Ok(id) => winners.push(id),
                Err(e) => assert!(e.contains("最多")),
            }
        }
        assert_eq!(winners.len(), 1);
        m.close(&winners[0]).unwrap();
    });
    for v in &mut views {
        m.close(&v.id).unwrap();
        m.close(&v.id).unwrap();
        v.until(None);
    }
    View::launch(&m, cwd, "fast").until(None);
    println!("ok: concurrency bound, repeated close and slot reuse");

    let weak = Arc::downgrade(&m);
    let (tx, rx) = mpsc::channel::<String>();
    let (done, end) = mpsc::channel();
    let id = m
        .open(
            &executable(),
            &args("idle"),
            cwd,
            80,
            24,
            move |_| {
                if let Ok(id) = rx.recv_timeout(TIMEOUT) {
                    weak.upgrade().unwrap().close(&id).unwrap();
                }
            },
            move || done.send(()).unwrap(),
        )
        .unwrap();
    tx.send(id).unwrap();
    drop(tx);
    end.recv_timeout(TIMEOUT).unwrap();
    println!("ok: reentrant close from output");
}

fn main() {
    #[cfg(windows)]
    if env::args().nth(1).as_deref() == Some("--crash-host") {
        return crash_host();
    }
    if env::args().nth(1).as_deref() == Some("--probe") {
        return probe(&env::args().nth(2).unwrap());
    }
    env::set_var("HD_TEST_SECRET", "mock");
    let home = Temp::new();
    for key in [
        "USERPROFILE",
        "HOME",
        "LOCALAPPDATA",
        "APPDATA",
        "CODEX_HOME",
        "CLAUDE_CONFIG_DIR",
        "PATH",
    ] {
        env::set_var(key, &home.0);
    }
    test();
}
