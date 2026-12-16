# Windows 发布指南

四个仓库各自维护版本。主分支 Actions 中选择 Release channels，一次输入不带 v 的版本、stable 或 beta 和发布模式。先在源码同步版本号，含 package.json、锁文件与 plugin.json；Skill Stats 还要同步 update.go、installer.nsi。版本不匹配会在发布前失败。

发布前在对应仓库提交 `releases/v<版本>.md`，例如 `releases/v1.6.1.md`。用二级标题列出适用的「新增」「改进」「修复」，再写「兼容性」，说明升级影响与迁移步骤。全文限 6000 字符，避免内部路径、凭据和会话数据。共享工作流校验后原样生成 GitHub Release，官方插件目录同步对应版本的说明。补发 npm 不改已发布内容。

| 选项 | 结果 |
| --- | --- |
| check-oidc | 在各仓的 release.yml 内用 npm 试跑验证短期身份，逐包报告结果。跳过构建，不写入任何发布渠道 |
| dry-run | 测试、打包、安装和升级检查、生成摘要及 npm tarball、临时安装与 npx 验证，保留 Actions 产物 |
| github | 通过相同检查后创建 GitHub Release 并重新下载校验 |
| all | 先发布 GitHub，再通过 OIDC 发布已配置的 npm 包 |
| retry | 用已存在的同版本 GitHub 文件重新验证，补发缺少的 npm 包，不覆盖同版本 |

stable 使用 x.y.z、正式 Release、latest.yml、npm latest 和 plugins/index.json。beta 使用 x.y.z-beta.N、预发布、beta.yml、npm beta 和 plugins/beta.json。稳定宿主不读取预览索引。预览版进入稳定渠道应提升到新稳定版本。两种渠道分别使用清晰的版本，不移动已有标签。

自 Desk 1.2.1 起，Windows 流程只编译一次 hd。打包任务用 7-Zip 从通过校验的 NSIS 安装包中提取 resources/runtime/hd.cjs，直接用于 npm。打包前后逐字节校验，公开发布后再次下载两端产物比较 SHA256。补发也从该版本的正式安装包提取。SDK 和脚手架继续取自 Desk 源码，版本与宿主一致。

## 分工和授权

- 每仓的 release.yml 只接受可信 main 的手动操作。ci.yml 负责构建，宿主 channels.yml 负责校验、打包与 GitHub 分发。每个仓库在自己的 release.yml 中运行 npm 发布与回读。按版本互斥，GitHub 写入和 npm OIDC 在不同任务中执行。已发布版本必须保持内容一致。重复发布失败时不要删除标签或替换二进制。
- 官方索引由宿主的 catalog.yml 在每小时第 13、43 分钟或手动触发。校验固定仓库的资产 URL、版本、平台、SHA256 和插件协议后，只提交两个官方索引。社区包仍经评审。工具仓库不保存宿主写令牌。
- npm 首发前先审阅 channels 中的 tarball。仅发布新建的白名单目录。工具包复用通用 ZIP 的业务代码，Sessions 将 Claude Agent SDK 固定到原项目锁定的版本，由 npm 解析依赖。请勿在 Electron 仓库根目录执行 npm publish。
- npm 包首次创建和授权后，在每个包的 Settings → Trusted Publisher 设置 GitHub Actions，owner hongmengchen，仓库见下表，调用工作流 release.yml，不指定环境。允许 npm publish 直接发布，无需额外授权管理 dist-tags。使用 GitHub 托管运行器、Node 24 和 npm 11.21.3。无需添加 NPM_TOKEN。未配置发布者时用 github 模式。交互式审批只能由包维护人完成。

| @hongmengchen 下的包 | 仓库 | 入口 |
| --- | --- | --- |
| harness-desk | harness-desk | hd |
| hd-sdk | harness-desk | defineTerminal、serialize、digest |
| create-hd-plugin | harness-desk | create-hd-plugin |
| git-branch-manager | git-branch-manager | git-branch-manager |
| harness-sessions | harness-sessions | harness-sessions |
| skill-stats | skill-stats | skill-stats |

## 后续发布

1. 完成首次授权后，四个仓库分别从 main 运行 check-oidc。检查所有包的身份交换结果。npm 在缺少授权时也可能成功试跑，所以脚本还会检查固定版本 CLI 的成功标志。此步骤不验证写入权限，首次真实发布后仍需检查结果。更新 CLI 时复核检测逻辑。
2. 在对应仓库准备新版本，选择 stable 或 beta。可先 dry-run 检查产物，再用 all 发布。每次只需触发一次该仓库的 release.yml，无需逐包手动上传。普通推送只执行测试。
3. 已发布 GitHub 的版本使用 retry 恢复中断的 npm 发布。相同版本必须匹配注册表摘要，发现不一致时停止并检查来源。不要覆盖既有版本。Windows 回读任务独立于发布权限。

## 首次发布

使用审核过的 .tgz 文件运行 `./distribution/stage.ps1 -Folder <目录>`。默认只试跑。首次占用包名会产生可见的暂存记录，取得 npm 账号所有者明确同意后才附加 `-Submit`。由所有者在 [npm 账号](https://www.npmjs.com/settings/hongmengchen) 的 Staged Packages 核验版本与文件后完成审批，切勿通过聊天或工作流传递一次性密码。参见 [npm 暂存发布](https://docs.npmjs.com/staged-publishing/) 和 [受信发布者](https://docs.npmjs.com/trusted-publishers/)。

## 验收

[四组 Windows 下载、安装、首次启动和工作集测量](MEASUREMENTS.md)

每次试跑先在临时全局目录验证安装与命令入口。OIDC 发布后，独立的 Windows 任务在无发布权限的环境中回读正式包，校验渠道、文件摘要和入口。手动复核已发布包可在干净 Windows 环境使用 `./distribution/readback.ps1 -Folder <目录> -Published`，省略 `-Published` 只会全局安装到临时目录并验证本地包。

下载 channels 产物。首次发布或回读时对比 npm view 的 dist.integrity 与本地 tarball 的 SHA512，检查 dist-tags 后在干净 Windows 环境执行 npx --yes --package=@hongmengchen/harness-desk@版本 hd --version --json。SDK 用 require 导入，脚手架在空目录生成 local-example。仓库 release 的 SHA256SUMS.txt 包含安装器、升级元数据、通用包或兼容的旧版可执行文件。

稳定版同时生成 WinGet YAML。用 distribution/winget.ps1 -File <清单路径> 验证。发布 GitHub 后，维护人在隔离机确认安装、卸载和升级。获得外部提交授权并准备好 microsoft/winget-pkgs 的个人 fork 后，附加 -Submit 提交 PR。创建 PR、合入、winget show 可检索和 winget install 成功分别记录。macOS 尚未启用 Homebrew 渠道。
