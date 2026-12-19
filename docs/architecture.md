# 桌面与终端的代码边界

## 修改应放在哪里

| 目录或模块 | 负责的行为 | 验证入口 |
| --- | --- | --- |
| Harness Core 的 desktop | 服务握手、工作进程、生命周期、托盘状态、更新策略和笔记提醒的数据校验 | npm test |
| Harness Core 的 terminal 与 npmrelease | 终端插件清单、宿主提示、令牌状态和平台包校验 | go test ./... |
| Desk 的 desktop 与 runtime | 解压工作线程、终端流量控制、窗口管理、插件权限与交互 | npm test 和 npm run build |
| Sessions | 项目归组、会话树、日志定位、笔记和各 Agent 适配 | npm run build:index 后 npm test |
| Git Branch Manager | Git 查询、工作树状态、清理复核与进度 | npm test，包含临时仓库测试 |
| Skill Stats | Go 统计、SQLite 解析缓存和各入口的展示 | go test ./... 和 go test -tags plugin ./... |
| Harness Terminal 与三个令牌工具 | 终端交互、工具自己的配置与认证逻辑 | 各仓 go test ./... 和 go vet ./... |

每项功能在所属仓库维护。复用的运行代码来自 [Harness Core](https://github.com/hongmengchen/harness-core)，第三方依赖仍通过各自的包管理器安装。终端主题沿用已有的 tui/theme 模块。统计工具直接使用自己现有的 SQLite 驱动，不依赖桌面宿主。四款 GUI 都使用 Core 的 theme/theme.css。Skill Stats 用 go generate 生成内嵌副本，测试会比对内容。两个桌面工具的项目启动器来自 Core 的 desktop/project。

## 开发与分发

- 保留 Electron 的窗口、托盘、内置 Node、xterm 和 ConPTY 接口。第三方 Web 页面无权直接启动终端。TypeScript 检查覆盖新模块，旧 CommonJS 仍能被插件和 CLI 直接加载。
- 三个 Electron 项目使用 Node 24 和仓库自己的 .npmrc 执行 `npm ci`。执行 `npm run build:runtime` 会编译公共库与本仓 desktop 目录里的 .cts 文件，再检查 TS/TSX。输出写入 runtime 下明确列入 .gitignore 的文件，不能在此修改生成代码。不要让插件在运行时加载兄弟仓库。
- 更新共享库时先通过核心库 CI，推送可访问的 Git 提交。消费端使用同一个完整提交号。npm 项目更新 package.json 和 package-lock.json 中的 Git 依赖，Go 项目执行 `go get github.com/hongmengchen/harness-core@<commit>` 并检查 go.mod、go.sum。终端仓库还要将 ci.yml 的可复用工作流引用锁定为该完整提交号。用 `GOWORK=off` 复验，避免本地工作区遮蔽真实依赖。
- 提交前测试独立应用与插件的兼容性。先更新负责打包的 Desk 工作流，再分发使用新文件的工具。版本回退时一起还原源代码和锁文件。兼容性改变应单独升级协议版本。

## 性能与安全边界

- 每个终端独立累计已发送、已消费的 UTF-16 单元数。未消费量达到 256 Ki 时暂停读取，退回 64 Ki 以下时恢复。只有 xterm 写入完成才确认，隐藏标签也要消费输出。
- 插件校验和解压在线程中执行。主进程等线程退出后再决定是否切换版本。握手可重连，已发出的业务请求不自动重放。
- 会话读取按块选择 Rust WebAssembly 或 Buffer 查找换行符。Rust 模块无外部导入，只处理字节偏移。用 `node scripts/bench-index.cjs` 对比等量字节下的定位开销。该基准不包含磁盘读取、JSON 解码或界面渲染。
- 分支扫描在支持的 Git 上批量查询同一基准的领先和落后数。执行清理前按原逻辑单独复核，不能用列表中的计数替代复核。
- 统计缓存只供加速。缓存损坏或禁用时直接解析。可用 `go test -run '^$' -bench BenchmarkLogIndex` 比较合成压缩日志的解析与缓存命中开销。
