<p align="center">
  <img src="assets/icon.svg" width="88" height="88" alt="Harness Desk Logo">
</p>

<h1 align="center">Harness Desk</h1>

<p align="center">在一个窗口管理开发工具、Agent 会话、技能使用与终端插件。</p>

<p align="center">
  <a href="https://github.com/hongmengchen/harness-desk/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/hongmengchen/harness-desk?color=5545cd&amp;label=release"></a>
  <a href="https://github.com/hongmengchen/harness-desk/actions/workflows/ci.yml"><img alt="Windows CI" src="https://github.com/hongmengchen/harness-desk/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-5545cd"></a>
</p>

<p align="center">
  <a href="https://github.com/hongmengchen/harness-desk/releases/latest"><strong>下载 Windows x64 安装包</strong></a> · <a href="PLUGINS.md">开发插件</a> · <a href="https://github.com/hongmengchen/harness-desk/discussions">讨论区 / Q&amp;A</a> · <a href="https://github.com/hongmengchen/harness-desk/issues/new/choose">反馈问题</a> · <a href="CONTRIBUTING.md">参与贡献</a>
</p>

**2.0 Windows x64 预览版** · [下载与变更说明](https://github.com/hongmengchen/harness-desk/releases/tag/desktop-v2.0.0-beta.1) · [全新安装、按需导入与回退](docs/desktop-v2.md)

以下截图和安装指南对应目前的稳定版。

![Harness Desk 插件中心](docs/screenshot.png)

*当前界面截图，展示隔离的示例数据。* · [品牌资产](docs/brand/README.md)

## 终端与脚本

在左侧打开「终端」，或在工具上方选择「在终端打开」。按 Ctrl+Shift+C / V 复制粘贴，Ctrl+Shift+W 关闭，Ctrl+Shift+加减号调整字号。选择项目会更新已打开工具的筛选并指定新标签的目录，已有终端保持原目录。会话页提供原生继续入口，启动外部程序前会显示可执行文件、参数和目录。

Windows x64 版本的三个工具均提供独立 ZIP。CLI 与自有 TUI 需要 PATH 中的 Node.js 24。外部工具使用本机的 LazyGit、Codex 或 Claude Code 原生可执行文件，需自行安装并登录。桌面 GUI 不要求额外安装 Node.js。

安装目录的 `resources` 下有 `hd.cmd`，可将该目录加入用户 PATH。源码开发可用 `node runtime/hd.cjs`。

```powershell
hd list --json
hd run skill-stats --project . --json -- rank --agent codex
hd run harness-sessions --tui --project .
hd run git-branch-manager --project . --json -- branches
hd discover
hd upgrade skill-stats --yes
hd lock skill-stats
hd unlock skill-stats
```

`hd install ID --yes`、`enable`、`disable`、`remove ID --yes` 管理插件。Desk 运行时通过本机控制接口操作。离线安装失败保留旧版本，退出 Desk 后可用 `hd rollback ID` 回退有保留记录的本地版本。仅本机可信程序可进入终端，受限网页插件无法访问终端。详见 [扩展接口](PLUGINS.md) 和 [统一发布指南](distribution/README.md)。

## 可选终端插件

Windows x64 上的 Harness Desk v1.2.1 及以上可直接安装。请先准备 Node.js 24，在「插件 → 发现」安装需要的工具，然后点侧栏里的工具和右上角的「在终端打开」。在工具主界面按 Esc 退出。

| 插件 | 功能 | 配置 |
| --- | --- | --- |
| [Argo Token](https://github.com/hongmengchen/argo-token) | 验证 Argo CD 连接并管理本机凭据 | 用户配置目录与 `~/.argocd` |
| [Kube Token](https://github.com/hongmengchen/kube-token) | 选择 Kubernetes 用户并手动更新凭据 | `~/.kube` |
| [npm Token](https://github.com/hongmengchen/npm-token) | 检查 registry 凭据并手动换新 | `~/.npmrc` |

```powershell
hd discover
hd install argo-token --yes
hd install kube-token --yes
hd install npm-token --yes
hd run kube-token --tui
```

三个插件和 [Harness Terminal](https://github.com/hongmengchen/harness-terminal) 使用同一版本的原生程序。两个管理器各自安装、锁定和升级，工具配置共用。插件具有当前用户权限。HD 只在启动终端后运行程序，npm Token 会连接配置的服务检查有效性。HD 入口不自动换新，不转发 KUBECONFIG 或令牌环境变量。请在 TUI 内输入凭据，不要把令牌写进命令行参数。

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
2. 通过左下角「设置」的「通用」「个性化」和「应用更新」分类管理启动、外观和更新方式。点击窗口关闭按钮后 Desk 留在托盘，从托盘菜单退出。已下载更新可点击「重启更新」，也可在真正退出时安装。隐藏到托盘不会触发退出安装。使用 Windows 已安装的应用卸载。
3. 在「插件」中检查更新、启停和卸载。在「发现」安装官方工具或经审核的受限网页插件。可单独锁定版本、授权及撤销权限。插件更新失败会保留旧版本，启动异常时可单独重试。卸载保留工具配置，内置插件的原始副本随宿主安装包保留，可离线恢复同版本。
4. 独立应用有各自的更新入口。Git 独立版和插件通过当前用户的管道共用一个调度进程。停用其中一个入口时，另一个仍可使用。跨版本更新前请完全退出对应独立应用，包括托盘进程，待后台任务结束后重试。

## 桌面助手

![砚青的消息面板，使用模拟数据展示 Codex 等待确认与 Git 清理进度](docs/companion-dark.png)

在「设置 → 个性化 → 桌面助手」或托盘菜单中开启桌面宠物。默认关闭。点击砚青查看消息，拖动更换位置。点击气泡可回到对应会话、仓库、插件或更新页。授权与清理操作仍在原工具内确认。设置页也提供可用键盘访问的消息列表。「插件提醒」可分别控制已安装插件的消息，默认开启；关闭后清除该插件当前消息，不影响插件运行、其他插件消息或应用自身更新提醒。

- 启用 Harness Sessions 后，在「设置 → 个性化 → 桌面助手 → 会话提醒」选择 Agent。在 [Codex 的钩子页面](https://developers.openai.com/codex/hooks/) 审核状态 Hook。Claude Code 需先在会话侧栏点「安装状态 Hook」，再用 [`/hooks`](https://code.claude.com/docs/en/hooks) 核对，打开新会话生效。
- 砚青会提示「等待确认」「本轮结束」和「执行失败」。点击气泡或消息，在会话插件中打开对应记录的最新内容。回复和审批请回到原 Agent。本轮结束只表示 Agent 停止输出，单次工具报错也可能由 Agent 自行修复。
- 等待和工作状态 15 分钟未更新会过期。Codex 还会从本地轮次索引补充结束及失败状态。旧版 Agent 缺少相应事件或索引时，部分提醒可能不可用。Antigravity 可选装 [Stop Hook](https://antigravity.google/docs/hooks/)，只处理可确认主会话且完全空闲的结束事件。
- 使用带笔记功能的会话插件时，正常结束提醒会附上未完成待办数，点击可定位笔记。纯文字或图片笔记按内容版本提醒，标记已阅或全部勾选后仍保留普通结束通知。砚青不接收笔记正文及附件。
- 可在桌面助手设置中开启「识别当前应用」（默认关闭）。宠物面板显示前台应用；会话插件中选中的会话可直接关联。切到目标应用后点击砚青，在面板内选择、搜索并关联会话，无需打开 HD 设置页。关联会话有待办时会短暂提醒，同一会话五分钟内不重复提醒，可通过静音暂停。手动关联只在本次使用中有效，切换应用、窗口标题变化、锁屏或超时后需要重新选择；在应用内部切换会话时也请重新关联。
- Windows 上会尝试从前台 Codex 窗口选中项的无障碍标识中确认会话，无需第三方工具或调试通道；无法确认或出现冲突时可在砚青面板手动选择。识别效果依赖 Codex 是否暴露当前会话标识，版本更新后可能变化。前台信息仅在本机内存中处理，不采集聊天正文、截图或剪贴板。
- 可选的「兼容已有调试通道」只连接已经启用的 Codex Usage Monitor 本机通道，不启动或重启 Codex。仅当进程和单个窗口可以确认、页面中只有一个明确的会话标识时使用；其他情况保留未知或手动选择。此功能依赖第三方未公开的页面结构，可能随版本变化。
- Git 同步、清理、关联任务、插件安装以及宿主更新直接复用现有事件。最多保留 60 项，消息在关闭宠物或退出 HD 时清空。默认隐藏项目与任务细节，支持暂停气泡一小时。
- 内置资源可离线使用。通过「导入角色」选择 [Harness Pets](https://github.com/hongmengchen/harness-pets) 的 `character/manifest.json`，或带同目录 PNG/WebP 图集的 Codex `pet.json`。图集尺寸为 1536 × 1872 或 1536 × 2288，后者需声明版本 2。自定义角色由用户自行核对使用许可。
- 设置存放于 `~/.config/hmck/assistant/settings.json`，导入副本位于 `%LOCALAPPDATA%/hmck/assistants/<图集哈希>`。恢复内置形象会保留本机导入文件。
- 开发者执行 `node scripts/sync-pet.cjs ../harness-pets` 可从固定 Git 提交重新生成内置目录。普通构建无需访问素材仓库。

## 登录启动与后台检查

Windows 安装版可在「设置 → 通用 → 开机自启」中选择登录后直接进入托盘。默认关闭，状态由 Windows 提供。已启用的 npm Token、Argo Token 和 Kube Token 可随 HD 后台检查。开启砚青后，点击气泡或消息会打开对应的终端工具。若工具已在运行，直接切回原标签。关闭砚青会隐藏提醒，停用插件会断开后台服务。

Argo 和 Kube 在启动、启用及默认配置变化后检查，每 15 分钟复核一次。有效期每 30 秒在本地重算，依次在剩余 14 天、7 天、1 天、1 小时、15 分钟和 5 分钟提醒。已知签发时间的短效凭据会跳过超过总期限一半的节点。无到期时间时仅能依靠在线检查。网络故障显示为待核实。恢复后撤回相应提醒。

官方终端插件可在 `desk.credentialAlerts.watch` 声明相对路径（以 `home/` 或 `appData/` 开头）。SDK 在每次调用前核实可执行文件摘要，运行固定的 `alerts --json`。输出只允许包含 Unix 秒数 `expiresAt`、可选的 `issuedAt`、状态码 `problem`（`invalid`、`denied`、`offline` 或 `unreadable`）以及可选的同结构 `other`。无告警时返回空对象。助手只接收固定文案和状态，点击目标由宿主根据事件来源确定。

官方原生插件可在已安装的清单内声明 `contributes.background: true`，需要提醒时同时声明 `contributes.events: ["assistant"]`。启动时仅连接后台，首次打开页面才创建视图，两者共享同一服务。旧协议 1 的助手事件插件默认启用后台，可显式设置 `background: false` 保持按需加载。第三方 Web 插件、本地终端快捷方式和已停用插件均不参与。单个插件启动异常不会阻塞其他插件，在插件页打开工具可重试。

## 托盘快捷入口

安装版启动时及每 4 小时自动检查应用和官方插件目录。设置中的「自动升级官方插件」默认关闭。开启后，窗口隐藏到托盘且系统空闲满 5 分钟时，逐个升级已启用、未锁定的官方插件。运行中的终端、清理任务或正在使用该插件的其他窗口会延后更新。第三方插件、预览版和新增权限的版本需要手动处理。

更新期间可从底部状态栏返回查看下载量、速度和进度。下载长度未知时只显示已下载量。校验失败保留现有版本，启动失败尝试恢复旧版本。应用的自动下载、退出安装和空闲重启可分别控制。

Windows 左键单击托盘图标可打开快捷面板，查看已启用工具、最近会话、仓库同步状态和砚青提醒，点击条目直接打开对应位置。再次点击图标、按 Esc 或点击面板外可收起。右键仍可使用原托盘菜单，切换工具或进入设置。搭配 Harness Sessions 1.4 及以上，在托盘选择「按项目」或「最近更新」。会话插件加载后，「继续阅读」子菜单显示最近一次目录刷新时的五条未归档标题和更新时间。停用插件会移除对应入口。旧版插件仍可用「打开会话」。

## 本机数据

配置根目录为 `~/.config/hmck`。宿主的设置和插件清单位于 `harness-desk/settings.json` 和 `harness-desk/plugins.json`。每个工具在同名子目录中保存 `settings.json`。程序缓存和插件更新保存在 `%LOCALAPPDATA%/hmck`。退出应用并备份后再手工编辑。

首次启动读取旧版 `%APPDATA%/Branch Sync/settings.json` 的仓库、定时状态和更新策略。第一次打开会话插件导入旧阅读模式。旧 Skill Stats 用户请先运行一次升级后的独立应用导入 WebView 中的自定义目录。已有新配置优先，旧配置文件保留。

## 开发

模块归属、依赖升级和性能验证见[架构与开发说明](docs/architecture.md)。

使用 Windows x64 和 Node.js 24。依次运行 `npm ci`、`npm test`、`npm run build`、`npm run smoke` 和 `npm start`。构建会下载官方插件并校验 SHA256，也可设置 `PLUGIN_DIR` 指向已下载三个 ZIP 的目录。`npm run dist` 生成 NSIS 安装包。

在主分支运行 [Release channels](.github/workflows/release.yml)。Windows x64 为当前发布平台，保留 macOS 构建资料。

安装包未做代码签名。请从官方 Releases 获取并用 `Get-FileHash` 核对 SHA256SUMS.txt。原生后台具有当前用户的本地权限，只接受官方包。第三方扩展使用隔离的网页视图。

## 构建依赖

使用 Node.js 24 和 npm，保留仓库的 .npmrc。项目显式声明所需的 peer 依赖，跳过未使用的 Squirrel.Windows 打包链。lockfile 固定 NSIS 使用的 ASAR、glob、tar 和 minimatch 修复版本。升级 electron-builder 时复核 overrides 和应用所需的 peer 依赖，运行 `npm audit` 和 Windows 工作流。该工作流会校验 latest.yml 中的版本、安装包名称与 SHA512 以及增量更新文件。

## 开源许可

代码采用 [MIT License](LICENSE)。[砚青 · Yanqing](assets/pet/ATTRIBUTION.md) 由 hongmengchen 提供，采用 [CC BY 4.0](assets/pet/LICENSE.txt)。第三方依赖遵循各自的许可证。

## 会话与分支的关联清理

Windows 桌面版 1.4 起，同时启用 Harness Sessions 1.8+ 和 Git Branch Manager 1.4+，从会话详情或分支工具的清理候选点击「关联清理」。状态栏可返回后台任务。核对工作目录、分支和共享会话，默认归档并清理已合并的本地引用。远端逐项勾选并单独确认，永久删除会话最后进行。归档也可能触发 Codex 对托管工作树的清理。遇到共享、只读、未合并、运行中、忽略文件或状态不明等保护条件，请先在原工具核对。中断后请重新审查，已完成的操作不会自动回滚。

启用会话插件后，HD 自动向现有 Codex 用户配置注册六项状态 Hook。请在 Codex 的「钩子」页面或 /hooks 中审核。可在会话工具的 Codex 页移除，移除后保留偏好。HD 不修改信任设置。
