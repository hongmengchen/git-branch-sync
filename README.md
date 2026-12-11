# Branch Sync

Windows 和 macOS 桌面工具：定时检查远程更新，让本地 Git 主分支保持最新。

## 安装

从 [最新版本](https://github.com/hongmengchen/git-branch-sync/releases/latest) 下载适合你电脑的安装包：Windows x64 下载 `Branch-Sync-Setup`；macOS Apple 芯片下载 `mac-Apple-Silicon-arm64.dmg`，Intel 芯片下载 `mac-Intel-x64.dmg`，打开后将应用拖入 Applications。请先安装 Git 并配置远程仓库的凭据；macOS 可能需要安装 Xcode 命令行工具。Windows 安装包可能显示发布者未知。新的 macOS 构建使用免费的 Ad-hoc 签名保护应用完整性，但没有 Developer ID 身份签名或 Apple 公证；旧版安装包可能没有完整签名。macOS 首次打开仍可能被 Gatekeeper 拦截，请在确认安装包来源后查看「系统设置 > 隐私与安全性」中的提示，如果系统提供「仍要打开」选项可选择它；不同系统版本或管理策略的表现可能不同。

## 使用

打开软件，添加 Git 仓库，分别选择目标分支与检查间隔，点击「开始定时同步」。可以添加多个仓库，各自独立运行；点击「立即检查」可手动检查选中的仓库。关闭窗口后程序仍在系统托盘运行：双击托盘图标或点击 macOS Dock 图标可打开窗口，托盘菜单可退出。退出程序或更新后重新打开，之前开启的定时同步会自动恢复；重启电脑后需先打开软件。

从 0.1.6 或更早版本升级时，由于旧版没有保存同步开关状态，需要为希望自动恢复的仓库重新点击一次「开始定时同步」。

「分支」页面合并展示同名本地分支及各远程跟踪分支，分别统计相对所选基准领先和落后的提交数；同组中还显示本地相对每个远程的差异。默认基准优先使用 origin 的默认分支，其次为 main、master 或同步目标分支；可在页面内切换其他本地分支，不影响同步设置。可按类型筛选或搜索；刷新只重新读取本地引用，不会执行远程获取，因此远程分支信息取决于最近一次 Git 获取。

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
