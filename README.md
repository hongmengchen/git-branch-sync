# Harness Desk

Windows 和 macOS 桌面工具，用于查看本地编码会话和管理 Git 仓库。

## 安装

从 [最新版本](https://github.com/hongmengchen/git-branch-sync/releases/latest) 下载适合你电脑的安装包：Windows x64 下载 `Harness-Desk-Setup`；macOS Apple 芯片下载 `mac-Apple-Silicon-arm64.dmg`，Intel 芯片下载 `mac-Intel-x64.dmg`，打开后将应用拖入 Applications。请先安装 Git 并配置远程仓库的凭据；macOS 可能需要安装 Xcode 命令行工具。Windows 安装包可能显示发布者未知。新的 macOS 构建使用免费的 Ad-hoc 签名保护应用完整性，但没有 Developer ID 身份签名或 Apple 公证；旧版安装包可能没有完整签名。macOS 首次打开仍可能被 Gatekeeper 拦截，请在确认安装包来源后查看「系统设置 > 隐私与安全性」中的提示，如果系统提供「仍要打开」选项可选择它；不同系统版本或管理策略的表现可能不同。

## 本机会话

打开左侧「本机会话」，查看已检测到的 Codex 和 Claude Code CLI 版本。侧栏按有名称的项目分组，可以展开查看会话，也可以搜索项目、目录或会话。「其他工作目录」收纳尚未归入项目的会话。默认打开「仅用户和助手最终消息」，关闭开关可以查看工具调用、命令输出和可用的过程记录。附件以占位文字呈现。

Codex 通过 [App Server](https://developers.openai.com/codex/app-server) 读取原生项目和会话，包括已归档会话。旧 Codex Desktop 会话的归属兼容读取本机桌面项目映射。Claude Code 通过 [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript) 读取本地历史，同一项目根目录下的会话可以归入对应的命名项目。应用会沿用启动环境中的 `CODEX_HOME` 和 `CLAUDE_CONFIG_DIR`。若 CLI 装在自定义位置，可从包含对应 CLI 的 `PATH` 环境启动应用。会话在本机只读查看，无需配置模型 API 密钥。

选中会话后，状态约每 6 秒更新一次。「会话详情」通过 Git 检查会话目录是主工作树还是关联 worktree，并显示当前分支。Claude Code 的会话及关联进程状态来自 [`claude agents --json --all`](https://code.claude.com/docs/en/agent-view#read-session-state-from-a-script)。Codex 的实时状态由持有线程的 App Server 提供，当前连接无法观察其他客户端的进程时显示「实时状态未知」，已落盘的历史更新仍可识别。进程状态与最近一轮结果分别显示。

## Git 仓库

打开软件，添加 Git 仓库，分别选择目标分支与检查间隔，点击「开始定时同步」。可以添加多个仓库，各自独立运行；点击「立即检查」可手动检查选中的仓库。关闭窗口后程序仍在系统托盘运行：双击托盘图标或点击 macOS Dock 图标可打开窗口，托盘菜单可退出。退出程序或更新后重新打开，之前开启的定时同步会自动恢复；重启电脑后需先打开软件。

从 0.1.6 或更早版本升级时，由于旧版没有保存同步开关状态，需要为希望自动恢复的仓库重新点击一次「开始定时同步」。

「分支」页面合并展示同名本地分支及各远程跟踪分支，分别统计相对所选基准领先和落后的提交数；同组中还显示本地相对每个远程的差异。默认基准优先使用 origin 的默认分支，其次为 main、master 或同步目标分支；可在页面内切换其他本地分支，不影响同步设置。可按类型筛选或搜索；刷新只重新读取本地引用，不会执行远程获取，因此远程分支信息取决于最近一次 Git 获取。

分支页面优先显示应用数据目录中 `branch-index.json` 的索引，每 15 分钟及同步完成后在后台更新；首次建立某个基准的索引仍需等待。点击分支名称或各远程旁的图标可在浏览器打开对应分支，目前支持 GitHub 和 GitLab.com。

「分支」页面右栏可为每个仓库单独开启自动检查清理候选；右栏可以隐藏，隐藏不会停止自动检查。软件按该仓库的检查间隔扫描，用户可逐个勾选或全选，并再次确认后才进入删除队列。候选必须已合并到 origin 的远程默认分支，排除各远程默认分支、同步目标，以及未合并或含改动、未跟踪及忽略文件的 worktree；远程提交必须已存在本地。扫描通过网络读取远程引用，但不会自动获取缺失的提交。删除前重新检查，远程删除还会校验服务器分支提交未变化。清理使用 Git 删除本地分支、干净的关联 worktree 和服务器上的远程分支；远程删除会影响其他人。队列和扫描结果只保存在运行内存，开关保存在仓库设置中。读取与推送地址不一致或无法确认默认分支的远程需要先调整，才能执行检查。

单击托盘图标可以直接查看各仓库定时任务状态和最近一次同步检查结果，展开仓库可查看检查时间及详细原因。结果保存在运行内存中，重启后需再次检查。选中仓库后，「工作区变更」会列出未提交和未跟踪文件；点击文件旁的按钮，可以只读方式比较已提交版本、暂存区和工作区。支持查看不超过 1 MB 的 UTF-8 文本差异；HTML 可切换效果预览和代码差异，PNG、JPEG、GIF、WebP、BMP、SVG 和 PDF 可直接预览，文件大小上限为 20 MB。HTML 预览禁用脚本和外部资源，相对样式与图片可能无法显示。PDF 支持翻页，暂不支持需要密码的文件。文件变化后可点击「刷新」。

工作区变更列表支持逐个丢弃未暂存改动、取消暂存，以及将未跟踪文件移入回收站。也可勾选多个文件批量移入回收站，包括已跟踪文件；已跟踪文件移入后会在工作区显示为删除，暂存区不受影响。已删除、重命名和冲突文件不可批量回收。操作前会显示确认提示；丢弃未暂存改动会将文件恢复到暂存区版本，原来的未暂存内容无法通过软件恢复。重命名、冲突文件和子模块需要通过 Git 处理。

仓库路径、目标分支、间隔和定时同步开关以 JSON 明文保存在 Windows 的 `%APPDATA%\Branch Sync\settings.json` 或 macOS 的 `~/Library/Application Support/Branch Sync/settings.json` 中，旧版本的单仓库设置会自动读取。同步结果只保存在运行内存中，退出后清除；仓库文件和 Git 凭据仍由 Git 和 Windows 管理。

- 目标本地分支需要先设置远程上游，远程认证需要预先配置好。
- 工作区有未提交或未跟踪文件时跳过；本地有领先提交或分叉时跳过。
- 目标分支当前检出时使用 `git pull --ff-only`；在其他分支工作时，使用 Git 快进目标分支。目标分支若被其他工作树检出，Git 会拒绝更新。
- Windows 启动时检查 GitHub Releases 的新版本；默认自动下载，可在「设置」中关闭并通过右上角手动下载。自动安装默认关闭；开启后，安装包就绪且窗口关闭到托盘、电脑连续空闲至少 5 分钟，并且没有同步、文件操作或设置保存进行时，软件会自动安装并重启。设置和定时任务状态会保留。macOS 目前未提供自动更新，点击右上角「下载最新版本」可打开发布页，下载并手动安装更新。

## 开发与发布

需要 Node.js 24 和 Git；Windows 同步测试还需要 Windows PowerShell 5.1。

```powershell
npm ci
npm test
npm run build
npm start
npm run dist
```

`npm run dist` 构建 Windows x64 安装包，`npm run dist:mac` 在 macOS 构建两个架构的 DMG（先准备 1024px 的 `assets/icon-mac.png`）。macOS 构建采用 Ad-hoc Bundle 签名，并由 CI 检查两个 DMG 的完整性、架构、嵌套签名和启动；该签名不证明开发者身份，也不能代替 Apple 公证。推送 `v*` 标签会触发 GitHub Actions 测试、构建并发布 Release；版本号需要先在 `package.json` 中更新。

本项目界面采用 Electron、React 和 Vite，并参考了 [Orca](https://github.com/stablyai/orca) 的桌面技术栈。
