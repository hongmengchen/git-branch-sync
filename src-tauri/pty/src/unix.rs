use crate::environment;
use std::{
    fs::File,
    io,
    mem::MaybeUninit,
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::process::CommandExt,
    },
    path::Path,
    process::{Command, Stdio},
    ptr::null_mut,
    sync::Mutex,
};

pub type Child = std::process::Child;
pub type Reader = File;
pub type Writer = File;

pub struct Control {
    master: File,
    leader: libc::pid_t,
}

fn size(cols: u16, rows: u16) -> libc::winsize {
    libc::winsize {
        ws_col: cols,
        ws_row: rows,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

fn check(rc: libc::c_int) -> io::Result<()> {
    if rc < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

impl Control {
    pub fn resize(&self, cols: u16, rows: u16) -> io::Result<()> {
        // SAFETY: master is live and the request reads one winsize.
        unsafe {
            check(libc::ioctl(
                self.master.as_raw_fd(),
                libc::TIOCSWINSZ,
                &size(cols, rows),
            ))
        }
    }

    pub fn terminate(&self) -> io::Result<()> {
        // SAFETY: the child called setsid before exec. A job-control shell
        // can put the foreground program in a different group in this session.
        unsafe {
            let front = libc::tcgetpgrp(self.master.as_raw_fd());
            if front > 1 && front != self.leader && libc::getsid(front) == self.leader {
                libc::killpg(front, libc::SIGKILL);
            }
            match check(libc::killpg(self.leader, libc::SIGKILL)) {
                Err(e) if e.raw_os_error() == Some(libc::ESRCH) => Ok(()),
                other => other,
            }
        }
    }

    pub fn wait_tree(&self, child: &mut Child) -> io::Result<()> {
        child.wait().map(|_| ())
    }

    pub fn disconnect(&self) {}
}

pub fn wait(child: &mut Child) -> io::Result<()> {
    // Keep the leader waitable until the group has been signalled. Otherwise
    // its PID could already belong to an unrelated process during teardown.
    let mut info = MaybeUninit::<libc::siginfo_t>::uninit();
    loop {
        // SAFETY: waitid fills info and only observes our own child.
        let result = unsafe {
            check(libc::waitid(
                libc::P_PID,
                child.id() as libc::id_t,
                info.as_mut_ptr(),
                libc::WEXITED | libc::WNOWAIT,
            ))
        };
        match result {
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            other => return other,
        }
    }
}

pub fn spawn(
    program: &str,
    args: &[String],
    cwd: &Path,
    cols: u16,
    rows: u16,
) -> io::Result<(Control, Child, Reader, Writer)> {
    // openpty has no atomic CLOEXEC option. Keep concurrent PTY launches
    // from inheriting one another's slave while the two flags are set.
    static LAUNCH: Mutex<()> = Mutex::new(());
    let _guard = crate::lock(&LAUNCH);
    let (mut master, mut slave) = (-1, -1);
    let mut dimensions = size(cols, rows);
    // SAFETY: openpty initializes both fresh fds on success. Wrap each once.
    let (master, slave) = unsafe {
        check(libc::openpty(
            &mut master,
            &mut slave,
            null_mut(),
            null_mut(),
            &raw mut dimensions,
        ))?;
        (File::from_raw_fd(master), File::from_raw_fd(slave))
    };
    for fd in [&master, &slave] {
        // SAFETY: these descriptors are owned until command.spawn completes.
        unsafe { check(libc::fcntl(fd.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC))? }
    }
    let reader = master.try_clone()?;
    let writer = master.try_clone()?;
    let mut command = Command::new(program);
    command
        .args(args)
        .current_dir(cwd)
        .env_clear()
        .envs(environment::child())
        .stdin(Stdio::from(slave.try_clone()?))
        .stdout(Stdio::from(slave.try_clone()?))
        .stderr(Stdio::from(slave));
    // SAFETY: no allocations or locks after fork. fd 0 is now the PTY slave.
    unsafe {
        command.pre_exec(|| {
            check(libc::setsid())?;
            check(libc::ioctl(0, libc::TIOCSCTTY as _, 0))
        });
    }
    let child = command.spawn()?;
    Ok((
        Control {
            master,
            leader: child.id() as libc::pid_t,
        },
        child,
        reader,
        writer,
    ))
}
