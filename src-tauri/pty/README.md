# hd-pty

Harness Desk 2.0 的独立终端库，Rust 2021，要求 Rust 1.87 或更高。Windows 使用系统 ConPTY 和 Job Object，Unix 使用 `openpty`。宿主可以用 `hd-pty = { path = "pty" }` 引用本库。它不依赖 Tauri、Electron、Node 或前端构建。

## 宿主接入

每个宿主进程保持一个 `TerminalManager`。把返回的 ID 与调用方已授权的标签页绑定，切换页面时保留 ID。只有关闭标签或明确终止任务时才调用 `close`。

```no_run
use hd_pty::TerminalManager;
use std::{path::Path, sync::mpsc};

fn example(program: &str, cwd: &Path) -> Result<(), String> {
    let manager = TerminalManager::default();
    let (tx, events) = mpsc::sync_channel(16);
    let end = tx.clone();
    let id = manager.open(
        program, &[], cwd, 100, 30,
        move |data| { let _ = tx.send(Some(data)); },
        move || { let _ = end.send(None); },
    )?;
    manager.resize(&id, 120, 36)?;
    manager.write(&id, "你好\r".as_bytes())?;
    // 实际宿主应持续消费 events，并将字节交给对应的终端视图。
    manager.close(&id)?;
    while let Ok(Some(_bytes)) = events.recv() {}
    Ok(())
}
```

- `open` 接收程序、逐项参数、现有工作目录、列数、行数和两个回调。返回的 ID 只用于定位会话。程序启动失败返回中文错误，不发退出事件。
- 推荐传可执行文件的绝对路径。Windows 也支持相对工作目录的显式路径和 PATH 内的裸名称。裸名称只查 PATH 中的绝对目录，不会默认优先加载项目内的同名文件。省略扩展名时补 `.exe`，允许 `.exe` 和 `.com`。对 npm 的 `.cmd` 包装器，请解析到实际可执行程序或受信的 Node 和脚本路径。不要拼接 shell 命令。
- 回调运行在后台线程，可能早于 `open` 返回。可以像示例一样先创建事件通道，再绑定 ID。每个会话按序交付输出，最后调用一次 `exit`。不要在回调里等待退出通知或永久阻塞。若需在回调中关闭终端，用 `Weak<TerminalManager>` 避免强引用循环。
- `write` 成功表示整段输入已进入队列。每次上限 1 MiB，最多排队 8 段。队列满时整段拒绝，可稍后重试。终端退出时未被子进程消费的输入可能丢弃。
- `output` 每批最多 32 KiB，聚合窗口约 4 ms。内部最多排队 8 个 8 KiB 读取块，慢消费者会反向限制读取。宿主发往 WebView 的队列也要有上限。直接传递字节给终端组件或用流式解码器，中文、ANSI 和控制序列可能跨批。库不进行 UTF-8 替换或换行转换。ConPTY 与 Unix 终端行规程仍可解释或转换控制字节，终端不适合传输任意二进制文件。
- 每个管理器最多 16 个会话，包含启动中和排空中的会话。每个尺寸分量为 1 到 4096，总格数不超过 1,048,576。退出通知到达时名额已释放。
- `close` 可重复，等待进程回收，不等待用户回调。最后一批输出和退出通知可能稍后到达。宿主宜在后台线程调用启动、调整尺寸和关闭操作。`Drop` 对剩余会话执行相同的终止流程。

## 权限与进程边界

调用方负责验证启动来源、路径、参数和会话归属。进程以当前用户权限执行，可自行读取用户有权访问的文件。不要向第三方页面直接开放 PTY，不要把输出当成 HTML、命令或可信链接。环境只查找 [白名单](src/environment.rs) 中的变量，保留程序查找、用户目录和语言环境。令牌、密钥、代理地址、SSH 代理套接字和运行时注入选项不随环境转发。不要通过参数传递机密。

Windows 需要支持 ConPTY 的系统。创建进程时即加入私有 Job，使用隐藏窗口和独立标准流。分配 Job 失败会阻止启动。主动关闭或主进程自然退出时会终止 Job 内的其他进程，宿主意外退出由系统关闭 Job 句柄兜底。读输出和关闭控制台使用不同线程，兼容[关闭控制台时仍需排空输出的系统](https://learn.microsoft.com/en-us/windows/console/closepseudoconsole)。

Unix 建立独立会话及控制终端，关闭时向主进程组和同会话的前台进程组发终止信号并回收直接子进程。另建会话、独立后台进程组或转交系统服务的任务可能脱离管理。需要强制隔离时应另设平台级进程容器。

## HD 的命令适配层

宿主在 `src-tauri/src/terminal.rs` 里用 `terminal::handlers()` 分发 `pty_open`、`pty_write`、`pty_resize`、`pty_close`。仅可信主窗口可以调用。启动前先监听 `hd-pty`，以事件中的 ID 缓存早于打开响应的输出。退出事件带有 `exit: true`。

适配层最多允许 32 个未解析的数据帧。每当 xterm 的写入完成回调累计消费 16 个数据帧，前端发送一次 `pty_write({id, bytes: []})` 作为回执。这个空数组不写入终端。隐藏的标签仍需持续解析，计数按终端独立维护。直接使用本 crate 无需发送回执。

插件变更可通过 `terminal::while_idle(&id, &mut perform)` 拒绝正在运行的插件变更，并避免与启动竞争。若用户已明确要求结束该插件所有终端，宿主可在存储锁和 `while_idle` 回调之外调用 `terminal::close_plugin(&manager, &id)?`。它只关闭对应插件的终端，其他工具和本机终端继续运行。关闭后仍需等最终退出事件才能确认输出已排空。

## 独立验证

在本目录执行，子 crate 的 workspace 不要求宿主先完成构建。

```powershell
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo test --release
```

集成测试把测试程序自身作为临时控制台程序，使用模拟环境变量和临时目录。它会检查真实终端标准流、参数、中文交互、原始控制键、缩放、输出分批及退出顺序、输入积压、并发上限、回调内关闭和进程树回收。Windows 还会验证路径搜索、脚本拒绝及模拟宿主跳过析构直接退出。测试无需启动桌面或真实 Agent。
