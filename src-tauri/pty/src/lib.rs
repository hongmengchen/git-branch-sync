#![doc = include_str!("../README.md")]
mod environment;
#[cfg(unix)]
#[path = "unix.rs"]
mod native;
#[cfg(windows)]
#[path = "windows.rs"]
mod native;

use std::{
    collections::HashMap,
    io::{self, Read, Write},
    panic::{catch_unwind, AssertUnwindSafe},
    path::Path,
    sync::{
        atomic::{AtomicU64, AtomicUsize, Ordering},
        mpsc::{self, Receiver, SyncSender, TrySendError},
        Arc, Condvar, Mutex, MutexGuard,
    },
    thread,
    time::{Duration, Instant},
};

pub const MAX_TERMINALS: usize = 16;
pub const MAX_WRITE_BYTES: usize = 1024 * 1024;
pub const MAX_BATCH_BYTES: usize = 32 * 1024;
const READ_BYTES: usize = 8192;
const BATCH_WINDOW: Duration = Duration::from_millis(4);
static NEXT: AtomicU64 = AtomicU64::new(1);

type Result<T> = std::result::Result<T, String>;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn validate_size(cols: u16, rows: u16) -> Result<()> {
    if cols == 0
        || rows == 0
        || cols > 4096
        || rows > 4096
        || u32::from(cols) * u32::from(rows) > 1_048_576
    {
        return Err("终端尺寸无效".into());
    }
    Ok(())
}

#[derive(Default)]
struct Registry {
    active: Mutex<HashMap<String, Arc<Session>>>,
    slots: AtomicUsize,
}

// Count launches in flight and sessions still draining, including concurrent opens.
struct Slot(Arc<Registry>);
impl Slot {
    fn reserve(registry: &Arc<Registry>) -> Result<Self> {
        registry
            .slots
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |n| {
                (n < MAX_TERMINALS).then_some(n + 1)
            })
            .map_err(|_| format!("同时最多打开 {MAX_TERMINALS} 个终端"))?;
        Ok(Self(registry.clone()))
    }
}
impl Drop for Slot {
    fn drop(&mut self) {
        self.0.slots.fetch_sub(1, Ordering::Release);
    }
}

struct Session {
    control: native::Control,
    input: Mutex<Option<SyncSender<Vec<u8>>>>,
    result: Mutex<Option<Result<()>>>,
    reaped: Condvar,
}

impl Session {
    fn stop(&self) -> Result<()> {
        lock(&self.input).take();
        let mut result = lock(&self.result);
        if result.is_none() {
            self.control
                .terminate()
                .map_err(|e| format!("终止终端失败：{e}"))?;
            // Do not wait on the dispatcher: close can itself be called by output.
            result = self
                .reaped
                .wait_while(result, |v| v.is_none())
                .unwrap_or_else(|e| e.into_inner());
        }
        result.as_ref().unwrap().clone()
    }

    fn reap(&self, child: &mut native::Child) {
        let wait = native::wait(child);
        lock(&self.input).take();
        let mut result = lock(&self.result);
        // A program can exit with descendants still holding the terminal open.
        let cleanup = self.control.terminate().and(self.control.wait_tree(child));
        *result = Some(wait.and(cleanup).map_err(|e| format!("回收终端失败：{e}")));
        self.reaped.notify_all();
        drop(result);
        self.control.disconnect();
    }
}

/// One manager per host. Sessions survive view changes and are stopped on drop.
#[derive(Default)]
pub struct TerminalManager {
    registry: Arc<Registry>,
}

impl TerminalManager {
    /// Start a program with literal arguments. Callbacks run off the calling
    /// thread and may begin before open returns. Exit follows all output.
    #[allow(clippy::too_many_arguments)]
    pub fn open(
        &self,
        program: &str,
        args: &[String],
        cwd: &Path,
        cols: u16,
        rows: u16,
        output: impl Fn(Vec<u8>) + Send + 'static,
        exit: impl Fn() + Send + 'static,
    ) -> Result<String> {
        validate_size(cols, rows)?;
        if program.trim().is_empty()
            || program.contains('\0')
            || args.iter().any(|a| a.contains('\0'))
        {
            return Err("终端程序或参数无效".into());
        }
        if !cwd.is_dir() {
            return Err("终端工作目录不存在或不可访问".into());
        }
        let slot = Slot::reserve(&self.registry)?;
        let id = format!("pty-{}", NEXT.fetch_add(1, Ordering::Relaxed));
        let (send_input, input) = mpsc::sync_channel::<Vec<u8>>(8);
        let (send_output, chunks) = mpsc::sync_channel(8);
        let (start, started) = mpsc::channel::<(native::Child, Arc<Session>, Slot)>();
        let key = id.clone();
        // Prepare the workers before launching anything. On any startup error,
        // dropping the senders unwinds them without invoking either callback.
        let dispatcher = worker("dispatch", move || dispatch(chunks, output))?;
        let (send_writer, write_pipe) = mpsc::channel::<native::Writer>();
        let writer = worker("input", move || {
            if let Ok(mut pipe) = write_pipe.recv() {
                while let Ok(bytes) = input.recv() {
                    if pipe.write_all(&bytes).is_err() {
                        break;
                    }
                }
            }
        })?;
        let (send_reader, read_pipe) = mpsc::channel::<native::Reader>();
        let reader = worker("output", move || {
            if let Ok(mut pipe) = read_pipe.recv() {
                let mut buf = [0; READ_BYTES];
                loop {
                    match pipe.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            if send_output.send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                        Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }
            }
        })?;
        worker("wait", move || {
            let Ok((mut child, session, slot)) = started.recv() else {
                return;
            };
            session.reap(&mut child);
            drop(child);
            let _ = writer.join();
            let _ = reader.join();
            let _ = dispatcher.join();
            lock(&slot.0.active).remove(&key);
            drop(session);
            drop(slot);
            exit();
        })?;

        let (control, mut child, read, write) = native::spawn(program, args, cwd, cols, rows)
            .map_err(|e| format!("无法启动终端：{e}"))?;
        let session = Arc::new(Session {
            control,
            input: Mutex::new(Some(send_input)),
            result: Mutex::new(None),
            reaped: Condvar::new(),
        });
        if send_reader.send(read).is_err() || send_writer.send(write).is_err() {
            let _ = session.control.terminate();
            session.reap(&mut child);
            return Err("终端读写线程已退出".into());
        }
        lock(&self.registry.active).insert(id.clone(), session.clone());
        if let Err(mpsc::SendError((mut child, session, _slot))) =
            start.send((child, session, slot))
        {
            lock(&self.registry.active).remove(&id);
            let _ = session.control.terminate();
            session.reap(&mut child);
            return Err("终端监控线程已退出".into());
        }
        Ok(id)
    }

    fn get(&self, id: &str) -> Result<Arc<Session>> {
        lock(&self.registry.active)
            .get(id)
            .cloned()
            .ok_or_else(|| "终端不存在或已退出".into())
    }

    /// Enqueue one complete byte slice, or reject it without queuing any of it.
    pub fn write(&self, id: &str, bytes: &[u8]) -> Result<()> {
        if bytes.len() > MAX_WRITE_BYTES {
            return Err("单次终端输入不能超过 1 MiB".into());
        }
        let session = self.get(id)?;
        let input = lock(&session.input);
        let tx = input.as_ref().ok_or("终端已关闭")?;
        tx.try_send(bytes.to_vec()).map_err(|e| match e {
            TrySendError::Full(_) => "终端输入繁忙，请稍后重试".to_owned(),
            TrySendError::Disconnected(_) => "终端输入已关闭".to_owned(),
        })
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<()> {
        validate_size(cols, rows)?;
        let session = self.get(id)?;
        if lock(&session.input).is_none() {
            return Err("终端已关闭".into());
        }
        session
            .control
            .resize(cols, rows)
            .map_err(|e| format!("调整终端尺寸失败：{e}"))
    }

    /// Idempotent. Waits for process cleanup, not for user callbacks.
    pub fn close(&self, id: &str) -> Result<()> {
        let session = lock(&self.registry.active).get(id).cloned();
        session.map_or(Ok(()), |s| s.stop())
    }
}

impl Drop for TerminalManager {
    fn drop(&mut self) {
        let running = std::mem::take(&mut *lock(&self.registry.active));
        for session in running.into_values() {
            let _ = session.stop();
        }
    }
}

fn worker(name: &str, task: impl FnOnce() + Send + 'static) -> Result<thread::JoinHandle<()>> {
    thread::Builder::new()
        .name(format!("hd-pty-{name}"))
        .spawn(task)
        .map_err(|e| format!("无法创建终端线程：{e}"))
}

fn dispatch(chunks: Receiver<Vec<u8>>, output: impl Fn(Vec<u8>)) {
    while let Ok(mut batch) = chunks.recv() {
        let deadline = Instant::now() + BATCH_WINDOW;
        while batch.len() <= MAX_BATCH_BYTES - READ_BYTES {
            let Some(left) = deadline.checked_duration_since(Instant::now()) else {
                break;
            };
            let Ok(next) = chunks.recv_timeout(left) else {
                break;
            };
            batch.extend_from_slice(&next);
        }
        if catch_unwind(AssertUnwindSafe(|| output(batch))).is_err() {
            // Keep draining so that a panicking consumer cannot wedge ConPTY.
            for _ in chunks {}
            break;
        }
    }
}

#[test]
fn batching_preserves_invalid_utf8_nuls_and_fragmented_text() {
    let mut expected = Vec::new();
    let (tx, rx) = mpsc::channel();
    for i in 0..40 {
        let mut bytes = vec![i; READ_BYTES - 6];
        bytes.extend_from_slice(&[0, 0xff, 0x1b, 0xe9, 0xbe, 0x99]);
        expected.extend_from_slice(&bytes);
        tx.send(bytes[..READ_BYTES - 1].to_vec()).unwrap();
        tx.send(bytes[READ_BYTES - 1..].to_vec()).unwrap();
    }
    drop(tx);
    let received = Mutex::new(Vec::new());
    dispatch(rx, |bytes| {
        assert!(bytes.len() <= MAX_BATCH_BYTES);
        lock(&received).extend_from_slice(&bytes);
    });
    assert_eq!(received.into_inner().unwrap(), expected);
}
