use crate::{environment, lock};
use std::{
    ffi::{OsStr, OsString},
    io,
    mem::{size_of, size_of_val},
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Path, PathBuf},
    ptr::{null, null_mut},
    sync::Mutex,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{HANDLE, WAIT_OBJECT_0},
    System::{Console::*, JobObjects::*, Threading::*},
};

pub type Reader = io::PipeReader;
pub type Writer = io::PipeWriter;
pub type Child = OwnedHandle;

fn check(ok: i32) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}
fn hresult(hr: i32) -> io::Result<()> {
    if hr < 0 {
        Err(io::Error::other(format!("ConPTY HRESULT 0x{hr:08x}")))
    } else {
        Ok(())
    }
}
fn size(cols: u16, rows: u16) -> COORD {
    COORD {
        X: cols as i16,
        Y: rows as i16,
    }
}

struct Console(HPCON);
impl Drop for Console {
    fn drop(&mut self) {
        // SAFETY: this owns the single successful CreatePseudoConsole result.
        unsafe { ClosePseudoConsole(self.0) }
    }
}

pub struct Control {
    console: Mutex<Option<Console>>,
    job: OwnedHandle,
}

impl Control {
    pub fn resize(&self, cols: u16, rows: u16) -> io::Result<()> {
        let console = lock(&self.console);
        let console = console.as_ref().ok_or(io::ErrorKind::BrokenPipe)?;
        // SAFETY: disconnect cannot close the console while the lock is held.
        unsafe { hresult(ResizePseudoConsole(console.0, size(cols, rows))) }
    }

    pub fn terminate(&self) -> io::Result<()> {
        // SAFETY: the unnamed job is owned by this session only.
        unsafe { check(TerminateJobObject(self.job.as_raw_handle(), 1)) }
    }

    pub fn wait_tree(&self, _child: &mut Child) -> io::Result<()> {
        // TerminateJobObject starts termination. Do not report completion while
        // grandchildren are still live. The job also kills on last handle close.
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            // SAFETY: the information class, pointer and size refer to the same type.
            unsafe {
                check(QueryInformationJobObject(
                    self.job.as_raw_handle(),
                    JobObjectBasicAccountingInformation,
                    (&raw mut info).cast(),
                    size_of_val(&info) as u32,
                    null_mut(),
                ))?;
            }
            if info.ActiveProcesses == 0 {
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(io::ErrorKind::TimedOut.into());
            }
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    pub fn disconnect(&self) {
        // On pre-24H2 systems this may block until output has drained. The
        // dedicated reader continues to run, and we hold no session locks.
        let console = lock(&self.console).take();
        drop(console);
    }
}

pub fn wait(child: &mut Child) -> io::Result<()> {
    // SAFETY: the process handle stays alive for the duration of this call.
    if unsafe { WaitForSingleObject(child.as_raw_handle(), INFINITE) } == WAIT_OBJECT_0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

fn job() -> io::Result<OwnedHandle> {
    // SAFETY: create a private, non-inheritable job. Convert the valid handle
    // exactly once; all error paths close it.
    unsafe {
        let handle = CreateJobObjectW(null(), null());
        if handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(handle);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        check(SetInformationJobObject(
            handle,
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            size_of_val(&limits) as u32,
        ))?;
        Ok(job)
    }
}

struct Attributes(Vec<usize>);
impl Attributes {
    fn new() -> io::Result<Self> {
        let mut bytes = 0;
        // SAFETY: the first call obtains the required byte count, the second
        // initializes a suitably aligned buffer which will never be resized.
        unsafe {
            InitializeProcThreadAttributeList(null_mut(), 2, 0, &mut bytes);
            if bytes == 0 {
                return Err(io::Error::last_os_error());
            }
            let mut storage = vec![0usize; bytes.div_ceil(size_of::<usize>())];
            check(InitializeProcThreadAttributeList(
                storage.as_mut_ptr().cast(),
                2,
                0,
                &mut bytes,
            ))?;
            Ok(Self(storage))
        }
    }
    fn ptr(&mut self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.0.as_mut_ptr().cast()
    }
}
impl Drop for Attributes {
    fn drop(&mut self) {
        // SAFETY: only a successfully initialized list is wrapped.
        unsafe { DeleteProcThreadAttributeList(self.ptr()) }
    }
}

fn wide(value: &OsStr) -> Vec<u16> {
    value.encode_wide().chain([0]).collect()
}

// Quote according to the Windows CRT argv rules. lpApplicationName is always
// explicit and argv[0] is the resolved executable. No cmd.exe interpolation.
fn command_line(exe: &Path, args: &[String]) -> io::Result<Vec<u16>> {
    let mut line = vec![34];
    line.extend(exe.as_os_str().encode_wide());
    line.push(34);
    for arg in args {
        line.extend([32, 34]);
        let mut slashes = 0;
        for ch in arg.encode_utf16() {
            match ch {
                92 => slashes += 1,
                _ => {
                    let count = if ch == 34 { slashes * 2 + 1 } else { slashes };
                    line.extend(std::iter::repeat_n(92, count));
                    line.push(ch);
                    slashes = 0;
                }
            }
        }
        line.extend(std::iter::repeat_n(92, slashes * 2));
        line.push(34);
    }
    line.push(0);
    if line.len() > 32767 {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "命令行过长"));
    }
    Ok(line)
}

fn executable(program: &str, cwd: &Path, path: Option<&OsString>) -> io::Result<PathBuf> {
    let mut file = PathBuf::from(program);
    match file.extension().and_then(OsStr::to_str) {
        None => {
            file.set_extension("exe");
        }
        Some(ext) if ext.eq_ignore_ascii_case("exe") || ext.eq_ignore_ascii_case("com") => {}
        _ => {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "请指定可执行文件，不能直接启动脚本",
            ))
        }
    }
    let resolved = if file.is_absolute() {
        Some(file)
    } else if file.components().count() > 1 {
        Some(cwd.join(file))
    } else {
        // Never implicitly prefer an executable planted in the project cwd.
        path.and_then(|paths| {
            std::env::split_paths(paths)
                .filter(|p| p.is_absolute())
                .map(|p| p.join(&file))
                .find(|p| p.is_file())
        })
    };
    resolved
        .filter(|p| p.is_absolute() && p.is_file())
        .ok_or_else(|| io::ErrorKind::NotFound.into())
}

pub fn spawn(
    program: &str,
    args: &[String],
    cwd: &Path,
    cols: u16,
    rows: u16,
) -> io::Result<(Control, Child, Reader, Writer)> {
    let env = environment::child();
    let cwd = std::path::absolute(cwd)?;
    let exe = executable(program, &cwd, env.get("PATH"))?;
    let mut line = command_line(&exe, args)?;
    let application = wide(exe.as_os_str());
    let directory = wide(cwd.as_os_str());
    let mut block = Vec::new();
    for (key, value) in env {
        block.extend(key.encode_utf16());
        block.push(61);
        block.extend(wide(&value));
    }
    block.push(0);

    let job = job()?;
    let job_handle = job.as_raw_handle();
    let (input, writer) = io::pipe()?;
    let (reader, output) = io::pipe()?;
    let mut handle = 0;
    // SAFETY: both synchronous pipe ends remain valid through creation.
    unsafe {
        hresult(CreatePseudoConsole(
            size(cols, rows),
            input.as_raw_handle(),
            output.as_raw_handle(),
            0,
            &mut handle,
        ))?;
    }
    let console = Console(handle);
    drop(input);
    drop(output);
    let mut attrs = Attributes::new()?;
    let mut startup = STARTUPINFOEXW::default();
    startup.StartupInfo.cb = size_of_val(&startup) as u32;
    // Explicit null standard handles prevent Windows from duplicating the
    // host's redirected pipes instead of initializing the child's console.
    startup.StartupInfo.dwFlags = STARTF_USESHOWWINDOW | STARTF_USESTDHANDLES;
    startup.StartupInfo.wShowWindow = 0; // SW_HIDE
    startup.lpAttributeList = attrs.ptr();
    let mut pi = PROCESS_INFORMATION::default();
    // SAFETY: the ConPTY attribute takes the handle itself, JOB_LIST a pointer
    // to an array of HANDLE. Both live until after DeleteProcThreadAttributeList.
    // Joining the job atomically prevents a child from spawning outside it.
    let child = unsafe {
        check(UpdateProcThreadAttribute(
            attrs.ptr(),
            0,
            PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
            handle as *const _,
            size_of::<HPCON>(),
            null_mut(),
            null(),
        ))?;
        check(UpdateProcThreadAttribute(
            attrs.ptr(),
            0,
            PROC_THREAD_ATTRIBUTE_JOB_LIST as usize,
            (&raw const job_handle).cast(),
            size_of::<HANDLE>(),
            null_mut(),
            null(),
        ))?;
        check(CreateProcessW(
            application.as_ptr(),
            line.as_mut_ptr(),
            null(),
            null(),
            0,
            EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
            block.as_ptr().cast(),
            directory.as_ptr(),
            &startup.StartupInfo,
            &mut pi,
        ))?;
        drop(OwnedHandle::from_raw_handle(pi.hThread));
        OwnedHandle::from_raw_handle(pi.hProcess)
    };
    Ok((
        Control {
            console: Mutex::new(Some(console)),
            job,
        },
        child,
        reader,
        writer,
    ))
}
