# Harness Desk 插件协议 v1

以下原生协议仅面向官方仓库。第三方开发者请使用下文的受限网页协议。宿主固定从 hongmengchen 账户的 GitHub Releases 获取 ZIP。目录文件为 [plugins/index.json](plugins/index.json)，类型见 [plugin-api.ts](plugin-api.ts)。新工具默认不内置，在「发现」页面提供。内置工具的变更会在下次构建时打包。

具有 `copy` 权限的原生插件可通过后台原生通道 `copy-image` 写入 base64 编码的 PNG 图片。宿主限制数据大小和像素尺寸，验证 PNG 并解码后写入剪贴板；该操作不提供剪贴板读取权限。

## 桌面助手事件

HD 1.6 起，受信任的原生插件在 `contributes.events` 中声明 `assistant` 后，可使用已有后台通道。第三方网页插件没有此权限。使用相同的 `taskId` 更新同一任务，每次独立执行使用新 ID。

```ts
emit('assistant', {taskId: 'scan-42', status: 'working', progress: 35, title: '扫描项目'})
emit('assistant', {taskId: 'scan-42', status: 'success'})
```

状态依次为 `waiting`、`failed`、`review`、`working`、`done`、`success`、`cancelled`，按此顺序展示。只有明确成功时才发送 `success`。任务 ID 使用 1–80 个字母、数字、下划线、点或连字符，进度以 0–100 表示。标题默认隐藏，禁止写入命令、凭据或用户的对话。来源和点击目标由宿主根据发送插件确定。关闭桌面助手时不缓存事件。

## 最小示例

ZIP 根目录中的 `plugin.json`

```json
{
  "id": "example-tool",
  "name": "Example",
  "description": "连接测试",
  "version": "1.0.0",
  "engines": {"harnessDesk":"^1.0.0"},
  "ui": "index.html",
  "backend": "index.cjs",
  "icon": "icon.svg",
  "permissions": [],
  "methods": ["ping"]
}
```

`index.cjs` 在单独的 Node 进程中运行。方法第一个参数是向当前窗口请求原生操作的函数。返回的忙碌检测函数可让后台等待任务完成后再退出。

```js
exports.start = async ({handle, emit, dir, cache}) => {
  handle('ping', async () => '已连接')
  return () => false
}
```

`index.html` 使用相对路径加载资源，另附一个有效的 `icon.svg`。

```html
<!doctype html>
<meta charset="utf-8">
<button id="ping">测试连接</button>
<script>
  document.querySelector('#ping').onclick = async e => {
    e.target.textContent = await window.desk.invoke('ping')
  }
</script>
```

前端仅可调用 methods 中已注册的方法。`window.desk.on(name, fn)` 订阅后台 emit 发出的通知，返回取消订阅函数。原生操作 directory 和 confirm 需要 dialogs 权限，external、copy 和 trash 各需同名权限。git、filesystem、history 用于声明用途。渲染器启用 sandbox 与 contextIsolation，禁用 Node 集成。后台使用当前用户权限，清单不构成后台安全沙箱。不得接入未经审核的第三方包。

## 发布与升级

1. 分别构建独立安装包与插件，后台依赖随包提供。提交版本号后发布 `v1.0.0`，上传 `example-tool-plugin.zip`。不要覆盖已发布的不可变版本。
2. 将 id、name、description、version、sha256 和 builtin 写入官方索引。sha256 是 ZIP 的 64 位小写十六进制摘要。检查宿主版本范围与方法兼容性。示例命令为 `gh api repos/hongmengchen/example-tool/releases/latest --jq '.assets[].digest'`。
3. 宿主通过「检查更新」获取主分支目录。下载后检查摘要、ZIP 条目、插件标识、版本、入口与引擎范围，先解包到临时目录。新后台和视图启动通过后提交清单。失败则回到原版本。
4. 页面切换只隐藏视图。停用和卸载会关闭视图及管道连接，无客户端且空闲的后台自行退出。多个客户端同时使用同一版本，版本不一致时拒绝连接。每个插件独占配置和缓存子目录。
5. 对照 [Skill Stats](https://github.com/hongmengchen/skill-stats) 可查看 Go 子进程桥接方式。Electron 独立版在各工具仓库保留运行层快照，业务页面、核心与清单由各自仓库维护。


## 第三方网页插件

从 [Text Count](examples/text-count) 开始，参考 [WebDesk 类型](sdk/web.d.ts)。网页只有一个 index.html，CSS、JS 均需内联。启动完成后调用 window.desk.ready()。使用 `python sdk/pack.py examples/text-count` 生成确定性的 plugin.zip 并输出 SHA256。ZIP 只包含 plugin.json 和 index.html，展开后总计最多 1 MiB。第三方不得提供 backend、Node 模块、可执行程序或安装脚本。

以合并请求提交 [社区目录](plugins/community.json) 的修改。保持 ID 全局唯一，社区与官方来源不能相互替换。每个版本必须给出 id、name、version、description、sha256、engines.harnessDesk 和 source。所有版本保留为独立行，客户端按兼容性选出最高版本。目录经项目维护者审核后才会进入「发现」。

- Git 来源请把生成的 plugin.zip 提交到 GitHub 仓库的子目录。使用 kind=git、repo=owner/name、commit=完整 40 位提交、directory=子目录。
- npm 来源请由作者自行发布带 plugin.zip 的包，使用 kind=npm、package=包名、integrity=registry 的 dist.integrity。版本精确锁定到目录中的 version。客户端只读 package/plugin.zip，先核对 tarball 的 SHA512，再校验 ZIP 的 SHA256。不会调用 npm 安装或执行生命周期脚本。
- 网页使用一次性分区、Chromium sandbox、上下文隔离、严格资源策略和网络拦截。首个可选权限为 clipboard.write，用户授权后，每次写入仍需点击并确认具体内容。可在插件管理页撤销。升级新增权限会再次提示，拒绝后插件仍可运行。没有仓库、会话正文、统计记录或文件系统接口。
- 工具贡献通过 contributes 声明。label 为导航名称，官方 split 为初始分栏宽度，schedule 连接托盘任务状态，serial 控制后台串行方法，migrateMode 启用旧版阅读偏好导入。Web 插件只采用 label。锁定版本会保留该版本的本地副本，停用或升级触发资源释放，更新失败会尝试重新启动旧版。

## 维护

宿主使用上游 cordis 4 RC 管理每次激活的 Fiber 与资源清理。插件只依赖 Desk 协议，不直接依赖 Cordis。原生工具的工作进程按用户和工具共享，采用版本 1 的 JSON 消息及方法白名单，兼容旧客户端。独立版保留运行层快照便于离线构建。

每 6 小时或手动运行 Check plugin releases 工作流，读取官方公开发布的插件 ZIP，校验版本、摘要和清单，产生待审核的 catalog.patch 和 index.json。维护者审核后合入。工作流只有读取权限，无需向工具仓库发放宿主密钥。

## 原生终端协议 v1

参考 [类型定义](plugin-api.ts)、[本地示例](examples/terminal/plugin.json) 和 [命令行适配器](sdk/terminal.cjs)。工具仓库用 `entries.gui`、`entries.service`、`entries.tui` 和 `entries.cli` 指向同一通用包的入口。内置插件保留旧版顶层 ui、backend 和 methods，受控服务按用户选主，工具版本不同会拒绝共用。Windows 上只有 GUI 请求 initial 后才恢复 Git 定时器。`contributes.events` 订阅 project，`provides` 与 `links` 支持可选跳转。快捷键字段供扩展预留。

本机 TUI 无需 GUI 或后台。下例注册受信任的 Git 状态查看器，提交前请审阅命令和参数。

```powershell
$sha = (Get-FileHash examples/terminal/plugin.json).Hash
hd local examples/terminal --sha256 $sha --yes
hd run local-git-view --project .
hd disable local-git-view
hd enable local-git-view
hd remove local-git-view --yes
```

运行本机程序具有用户权限。清单只包含可执行文件和参数数组，不解释 shell 字符串，不运行安装脚本。清单摘要不证明外部可执行文件可信，请检查路径和发行者。环境变量按白名单传递，本机应用仍可访问用户文件。第三方 Web 包仍使用隔离分区，只有授权后的剪贴板代理。npm 精确版本及 Git 固定提交的社区入口只接受已审核网页包。本地清单版本递增可替换，锁定后阻止更新，rollback 恢复上一个清单。

## 官方 Harness Terminal 工具的分发

工具仓库在自己的 `plugin.json` 中保留 Harness Terminal 协议，`desk` 字段提供导航、快捷键和配置说明。Windows x64 构建完成后，工具 CI 从固定的 Desk 提交取 [打包脚本](sdk/terminal-package/pack.py)，执行 `python3 .desk-sdk/sdk/terminal-package/pack.py . dist`。产物 `<id>-plugin.zip` 内的独立 Desk 清单包含原生程序摘要。ZIP 与原版可执行文件一起发布，保留原版的 `--plugin-manifest` 行为。

这是受信任的第一方适配器。界面只能调用 `verify` 校验本地程序。用户选择「在终端打开」时，启动器再次校验并通过继承的终端启动固定程序，不解释 shell 命令。命令行只提供交互入口、帮助和版本查询。新增官方工具要人工审核代码及权限，再把第一版登记在 `plugins/index.json`，设置 `builtin: false` 和 `nativeTui: true`。后续索引任务同时核对 ZIP、内嵌程序和独立 Windows 发布文件的 SHA256。

在隔离 Windows 运行器使用 Verify public terminal plugins 验证公开包的安装、ConPTY、锁定、退出和卸载。开发时可在临时用户配置中使用 `node scripts/verify-terminal-package.cjs --local-build <已审查的 ZIP>` 测试自己构建的未登记包。只运行可信来源。

### 终端工具标识

官方工具在 `plugin.json` 的 `desk` 中指定 `"icon": "docs/logo.svg"` 和小写十六进制 `color`。打包器检查固定路径、256 × 256 画布、纯文本标题和单条实色路径，要求颜色与清单一致。GitHub README、HD 侧栏和插件页共用这份图稿。三行与六行像素稿随 Go 程序编译。旧版清单仍可使用 `letter`。
