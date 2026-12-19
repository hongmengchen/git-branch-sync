# Harness Desk 2 本地 CLI

`hd` 使用 Windows x64、Node.js 24 和本机已安装或已构建的 Harness Desk 2。命令入口本身不依赖第三方模块，无需打开桌面窗口。安装 CLI 不会下载工具，也不会改动旧版 HD。

## 使用

```powershell
hd --help
hd --version --json
hd list --json
hd inspect git-branch-manager
hd run harness-sessions --json -- list --limit 10
hd run skill-stats --project . --json -- rank
hd tui git-branch-manager --project .
```

- `list` 显示已安装的官方插件，包括已停用和损坏的项。已移除和仅在目录中提供的插件不列出。
- `inspect ID [--json]` 读取指定插件的身份、版本、启用与锁定状态、权限、来源和命令入口。检查停用项不会启动进程。
- `run ID` 调用清单的 CLI 入口。`--json` 传给工具，结果格式和支持范围由该工具决定。例如 `hd run skill-stats -- --help` 会显示统计工具的帮助。
- `tui ID` 使用当前交互终端。重定向、管道和 `--json` 会被拒绝。凭据工具仅接受无附加参数的 TUI 启动，使用固定的 `--hd-tui-v2`。
- 宿主选项写在分隔符 `--` 前。后面的内容按参数数组原样交给工具，不经 shell 解释。省略项目时保留当前工作目录，不自动添加项目筛选。`--project DIR` 指定进程工作目录，也会作为绝对路径传给 Node 工具。请勿把密码和令牌作为参数传递。
- `hd` 不提供安装、启停、锁定和回退命令。运行的工具仍能执行自身支持的操作，包括显式请求的写入。工具的权限、确认和安全检查仍然适用。
- 宿主成功退出为 0，状态、清单、启动错误为 1，用法错误为 2，中断为 130。工具正常退出时透传其退出码和标准流。宿主错误写入 stderr，使用 `--json` 时为 `{code,error}`。

## 目录和版本

自定义安装可以显式选定 `payload` 目录，或用 `--dev` 指定已构建的 harness-desk 仓库。只选可信目录，其中的工具会以当前用户权限运行。

```powershell
hd --payload 'D:\Apps\Harness Desk 2\payload' list
hd --dev 'D:\src\harness-desk' inspect skill-stats --json
```

1. `--payload` 与 `--dev` 互斥，优先于 `HD_V2_PAYLOAD`。显式路径无效时停止。开发目录使用 `src-tauri/generated/resources`，需先完成宿主资源构建。
2. 从源码或其本地构建目录启动时优先查找同仓库开发资源。安装包默认查找 `%LOCALAPPDATA%\Harness Desk 2\payload` 和 `%LOCALAPPDATA%\Programs\Harness Desk 2\payload`。不会自动执行当前项目里的同名文件。
3. 默认从 `%USERPROFILE%\.config\hmck\v2\harness-desk\plugins.json` 读取 `slots`。未指定活动摘要时使用三款内置工具。凭据工具必须已安装。指定 `active` 时仅使用 `%LOCALAPPDATA%\hmck\v2\plugins\ID\摘要`，不会回退到内置包或 `previous`。版本锁定不妨碍运行当前启用的版本。
4. 测试可将 `HMCK_V2_ROOT` 和 `HMCK_V2_CACHE` 分别设为隔离的数据根及缓存根绝对路径。选择开发资源本身不会隔离配置。
5. 入口按官方 v2 打包契约校验 Windows x64、协议 2 和 `engines.harnessDesk = ^2.0.0`。Node 工具复用启动 hd 的 Node。原生凭据程序先通过 `--hd-manifest-v2` 核对内嵌清单。宿主安装阶段负责校验 ZIP，CLI 不能从解压目录重新验证原始 ZIP 摘要。启动前复读状态，不持有跨进程写锁。

## 从源码构建

在 `v2/cli/` 内执行，无需安装依赖。

```powershell
node ./src/hd.ts --version
npm test
npm pack ./dist --ignore-scripts
```

`npm run build` 使用 Node 内置的 TypeScript 擦除功能，生成独立的 `dist/`。本地源码包保持 private。可分发包为 `dist/` 中的 `@hongmengchen/harness-desk`，仅包含普通 ESM 入口、元数据、说明和许可证，不含安装脚本、桌面程序或插件。
