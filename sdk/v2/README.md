# Harness Desk v2 · 受限 Web 插件开发工具

供本地开发、校验和打包。**正式目录目前只接纳六个官方工具**，即 `git-branch-manager`、`harness-sessions`、`skill-stats`、`argo-token`、`kube-token`、`npm-token`。这里生成的 ZIP 不会自动注册、安装或进入目录。当前宿主未开放第三方 Web 包加载。

## 快速开始

使用 Node.js 24，在 Harness Desk 仓库根目录执行。无需安装依赖。示例把文本逐行去重，保留原顺序，支持忽略首尾空格。

```powershell
node sdk/v2/index.cjs validate sdk/v2/example
node sdk/v2/index.cjs create web-my-lines
node sdk/v2/index.cjs validate web-my-lines
node sdk/v2/index.cjs pack web-my-lines
node --test --test-isolation=none sdk/v2/sdk.test.cjs
```

`create <web-id> [目录]` 默认创建同名目录，父目录必须已存在。可以用浏览器打开自己编写或审阅过的 `ui/index.html` 进行离线预览。只有预览时才运行页面 JavaScript。需要改标题时，把清单的 `name` 与 HTML 的 `title` 同步修改，导航标签单独设置。

`pack <目录> [输出.zip]` 会重新校验。默认生成同级的 `web-my-lines-1.0.0.zip`，返回 JSON，包含输出路径、字节数和 SHA-256。指定路径必须在插件目录外。创建与打包均拒绝覆盖。失败时错误写入 stderr，退出码为 2。固定文件顺序、时间和换行，清单按规范顺序序列化，ZIP 采用 STORE 方式。

## 四个文件

| 路径 | 约定 |
| --- | --- |
| [plugin.json](example/plugin.json) | 最多 16 KiB。ID 使用 `web-` 前缀，版本为三段数字。协议 2、`type: web`、`win32-x64`、`engines.harnessDesk: ^2.0.0`。只声明 `entries.gui` 和导航标签，权限和方法均为空数组。 |
| [ui/index.html](example/ui/index.html) | 固定入口，保留原有 CSP 与资源引用。除标题外不修改此文件。 |
| [ui/app.js](example/ui/app.js) | 用浏览器 DOM API 在 `#app` 内绘制界面。用户输入使用 `textContent` 或 `value`。 |
| [ui/style.css](example/ui/style.css) | 本地样式。每个网页文件最多 1 MiB，均为 UTF-8。 |

只将上述文件放入插件目录。测试、仓库元数据和构建配置放在目录外。拒绝额外字段、文件、链接、后台、CLI、TUI、原生命令和安装钩子。校验与打包只读取数据，不导入或执行插件，不调用 shell、npm、编译器或外部打包程序。

## 运行边界

页面 CSP 默认拒绝加载资源，只允许同源脚本和样式，禁止网络连接、表单提交、框架及 Worker。工具不会向页面提供宿主桥、文件、凭据、剪贴板或 PTY。静态校验无法证明 JavaScript 的行为安全，摘要也不证明作者身份。请勿直接预览陌生代码。未来接入第三方页面时，宿主仍需独立隔离来源、限制导航、隔离 IPC 并审核发布包，不能复用受信官方插件的加载权限。
