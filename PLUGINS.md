# Harness Desk 插件协议 v1

一个插件对应一个官方同名仓库。宿主固定从 hongmengchen 账户的 GitHub Releases 获取 ZIP。目录文件为 [plugins/index.json](plugins/index.json)，类型见 [plugin-api.ts](plugin-api.ts)。新工具默认不内置，在「发现」页面提供。内置工具的变更会在下次构建时打包。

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
