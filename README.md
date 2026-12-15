<p align="center">
  <img src="assets/icon.png" width="88" height="88" alt="Harness Desk Logo">
</p>

<h1 align="center">Harness Desk</h1>

<p align="center">在一个窗口管理 Git 分支、浏览 Agent 会话、查看技能使用排行。</p>

<p align="center">
  <a href="https://github.com/hongmengchen/harness-desk/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/hongmengchen/harness-desk?color=5545cd&amp;label=release"></a>
  <a href="https://github.com/hongmengchen/harness-desk/actions/workflows/ci.yml"><img alt="Windows CI" src="https://github.com/hongmengchen/harness-desk/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-5545cd"></a>
</p>

<p align="center">
  <a href="https://github.com/hongmengchen/harness-desk/releases/latest"><strong>下载 Windows x64 安装包</strong></a> · <a href="PLUGINS.md">开发插件</a> · <a href="https://github.com/hongmengchen/harness-desk/issues/new/choose">反馈问题</a> · <a href="CONTRIBUTING.md">参与贡献</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img src="docs/preview.png" width="100%" alt="Harness Desk · 插件管理页，可独立启停和更新三款内置工具（示例数据）">
</picture>

## 内置工具

| 工具 | 用途 |
| --- | --- |
| [Git Branch Manager](https://github.com/hongmengchen/git-branch-manager) | 多仓库定时同步、分支及工作树清理、文件差异和预览 |
| [Harness Sessions](https://github.com/hongmengchen/harness-sessions) | 在项目树中搜索 Codex、Claude Code 会话，阅读最终消息或完整记录 |
| [Skill Stats](https://github.com/hongmengchen/skill-stats) | 按 Agent 和时间筛选使用排行，查看最近时间与逐次记录 |

切换工具会保留已打开的页面。可以拖动分隔线，也可以聚焦分隔线后用左右键调整宽度。

三款工具都可以独立安装。首次安装 Desk 即包含三个插件，打开工具无需另行下载。Git 操作需要本机 Git，读取本地会话需要相应 Agent 环境。原始日志保留在各 Agent 的目录中。

## 安装与升级

1. 退出旧版托盘应用，运行 Setup。安装范围为当前 Windows 用户。原 git-branch-sync 仓库已改名，旧版安装标识不变。
2. 通过左下角「设置」选择外观和应用更新方式。点击窗口关闭按钮后 Desk 留在托盘，从托盘菜单退出。已下载更新可点击「重启更新」，也可在真正退出时安装。隐藏到托盘不会触发退出安装。使用 Windows 已安装的应用卸载。
3. 在「插件」中检查更新、启停和卸载。在「发现」安装官方工具或经审核的受限网页插件。可单独锁定版本、授权及撤销权限。插件更新失败会保留旧版本，启动异常时可单独重试。卸载保留工具配置，内置插件的原始副本随宿主安装包保留，可离线恢复同版本。
4. 独立应用有各自的更新入口。Git 独立版和插件通过当前用户的管道共用一个调度进程。停用其中一个入口时，另一个仍可使用。跨版本更新前请完全退出对应独立应用，包括托盘进程，待后台任务结束后重试。

## 本机数据

配置根目录为 `~/.config/hmck`。宿主的设置和插件清单位于 `harness-desk/settings.json` 和 `harness-desk/plugins.json`。每个工具在同名子目录中保存 `settings.json`。程序缓存和插件更新保存在 `%LOCALAPPDATA%/hmck`。退出应用并备份后再手工编辑。

首次启动读取旧版 `%APPDATA%/Branch Sync/settings.json` 的仓库、定时状态和更新策略。第一次打开会话插件导入旧阅读模式。旧 Skill Stats 用户请先运行一次升级后的独立应用导入 WebView 中的自定义目录。已有新配置优先，旧配置文件保留。

## 开发

使用 Windows x64 和 Node.js 24。依次运行 `npm ci`、`npm test`、`npm run build`、`npm run smoke` 和 `npm start`。构建会下载官方插件并校验 SHA256，也可设置 `PLUGIN_DIR` 指向已下载三个 ZIP 的目录。`npm run dist` 生成 NSIS 安装包。

推送对应版本的 v 标签或在主分支手动运行 Windows 工作流并选择发布。流水线运行测试、构建安装包、验证插件和 0.3.0 原地升级，再发布安装包、校验值与自动更新元数据。macOS 的旧构建配置保存在 build 和 scripts 目录，本版只发布 Windows。

安装包未做代码签名。请从官方 Releases 获取并用 `Get-FileHash` 核对 SHA256SUMS.txt。原生后台具有当前用户的本地权限，只接受官方包。第三方扩展使用隔离的网页视图。

## 构建依赖

使用 Node.js 24 和 npm，保留仓库的 .npmrc。项目显式声明所需的 peer 依赖，跳过未使用的 Squirrel.Windows 打包链。lockfile 固定 NSIS 使用的 ASAR、glob、tar 和 minimatch 修复版本。升级 electron-builder 时复核 overrides 和应用所需的 peer 依赖，运行 `npm audit` 和 Windows 工作流。该工作流会校验 latest.yml 中的版本、安装包名称与 SHA512 以及增量更新文件。

## 开源许可

本项目采用 [MIT License](LICENSE)。第三方依赖遵循各自的许可证。
