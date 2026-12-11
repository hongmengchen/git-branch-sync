# Branch Sync

Windows 桌面工具：定时检查远程更新，让本地 Git 主分支保持最新。

## 安装

从 [最新版本](https://github.com/hongmengchen/git-branch-sync/releases/latest) 下载 `Branch-Sync-Setup` 安装程序，双击即可安装。需要 Windows x64 和 [Git for Windows](https://git-scm.com/download/win)；请先安装 Git 并配置远程仓库的凭据。安装程序暂未签名，Windows 可能显示发布者未知提示。

## 使用

打开软件，添加 Git 仓库，分别选择目标分支与检查间隔，点击「开始定时同步」。可以添加多个仓库，各自独立运行；点击「立即检查」可手动检查选中的仓库。关闭窗口后程序仍在系统托盘运行：双击托盘图标可打开窗口，右键可退出。退出程序或更新后重新打开，之前开启的定时同步会自动恢复；重启电脑后需先打开软件。

从 0.1.6 或更早版本升级时，由于旧版没有保存同步开关状态，需要为希望自动恢复的仓库重新点击一次「开始定时同步」。

单击托盘图标可以查看各仓库的运行状态，展开仓库可查看最近的检查结果。选中仓库后，「工作区变更」会列出未提交和未跟踪文件；点击文件旁的按钮，可以只读方式比较已提交版本、暂存区和工作区。支持查看不超过 1 MB 的 UTF-8 文本差异；HTML 可切换效果预览和代码差异，PNG、JPEG、GIF、WebP、BMP、SVG 和 PDF 可直接预览，文件大小上限为 20 MB。HTML 预览禁用脚本和外部资源，相对样式与图片可能无法显示。PDF 支持翻页，暂不支持需要密码的文件。文件变化后可点击「刷新」。

工作区变更列表支持逐个丢弃未暂存改动、取消暂存，以及将未跟踪文件移入回收站。操作前会显示确认提示；丢弃未暂存改动会将文件恢复到暂存区版本，原来的未暂存内容无法通过软件恢复。重命名、冲突文件和子模块需要通过 Git 处理。

仓库路径、目标分支、间隔和定时同步开关以 JSON 明文保存在当前 Windows 用户的 `%APPDATA%\Branch Sync\settings.json` 中，旧版本的单仓库设置会自动读取。同步结果只保存在运行内存中，退出后清除；仓库文件和 Git 凭据仍由 Git 和 Windows 管理。

- 目标本地分支需要先设置远程上游，远程认证需要预先配置好。
- 工作区有未提交或未跟踪文件时跳过；本地有领先提交或分叉时跳过。
- 目标分支当前检出时使用 `git pull --ff-only`；在其他分支工作时，使用 Git 快进目标分支。目标分支若被其他工作树检出，Git 会拒绝更新。
- 软件启动时检查 GitHub Releases 的新版本并自动下载，下载完成后可在窗口右上角选择重启安装。也可点击版本状态手动检查。

## 开发与发布

需要 Node.js 24、Git 和 Windows PowerShell 5.1。

```powershell
npm ci
npm test
npm run build
npm start
npm run dist
```

`npm run dist` 在 `release/` 生成 Windows x64 NSIS 安装包、更新元数据和 blockmap。推送 `v*` 标签会触发 GitHub Actions 测试、构建并发布 Release；版本号需要先在 `package.json` 中更新。

本项目界面采用 Electron、React 和 Vite，并参考了 [Orca](https://github.com/stablyai/orca) 的桌面技术栈。
