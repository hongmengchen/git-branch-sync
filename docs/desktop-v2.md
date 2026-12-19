# Harness Desk 2 预览版

[下载 Windows x64 安装包和校验清单](https://github.com/hongmengchen/harness-desk/releases/tag/desktop-v2.0.0-beta.1)

## 第一次使用

1. 下载名称以 `x64-setup.exe` 结尾的文件，用 PowerShell 的 `Get-FileHash` 比对同一版本的 SHA256SUMS。此版本未签名，桌面更新需手动下载。
2. 退出旧版及其托盘服务。新应用有独立的安装标识，在开始菜单选择 **Harness Desk 2**。可以保留原安装。
3. 在设置中预览旧数据，只选择需要导入的项。已有的新配置不会被覆盖。导入仓库后，复核分支和远程地址，再自行开启所需的同步任务。避免两个版本同时调度同一仓库。
4. 分支、会话和技能统计随应用提供。在插件中心按需安装 Argo Token、Kube Token 和 npm Token。也可使用各工具的独立版本。

新版使用协议 2，只加载六款官方工具。不要将旧插件目录复制到新版。插件启停、锁定、回退在插件中心操作。使用中的工具应先结束任务和终端。**关联审查只供查看**，分支删除或会话处理请回到各工具独立复核。

## 数据和回退

桌面设置保存在用户主目录下的 `.config/hmck/v2`，插件缓存位于 Windows 的 `%LOCALAPPDATA%\hmck\v2`。Agent 会话、Git 仓库和凭据文件仍是原有的工作数据。退出新版、停用新版自启后可启动旧版。回退应用不会撤销对实际仓库或凭据文件的修改，也不会把新版设置同步回旧版。

## 终端和开发者

- [HD 2 本地 CLI](../v2/cli/README.md) 需要 Node.js 24。将发布页的 tgz 解包到独立目录，执行 `node package/bin/hd.mjs list --json` 查看插件。无需全局安装，不会覆盖稳定版 hd。
- [受限 Web 工具包](../sdk/v2/README.md) 可用于本地创建、校验、打包。当前宿主未开放第三方包加载。
- [官方预览目录](../plugins/v2/beta.json) 记录版本、平台、权限和校验值。旧版更新渠道独立。
- [跨仓构建与安装验收](https://github.com/hongmengchen/harness-core/blob/main/v2/BUILD.md) 说明了四个桌面程序、六个插件和 hmck 的构建关系。
