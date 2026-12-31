# 能力中心与 Bot 工具验收记录

**本次结论**　设置 6/6 项完成。能力架构 38 项中完成 35 项，3 项保留开放。Ego、Playwright 两轮都在同一工作流中串通网页、SQLite、原生窗口和双仓交付。Bot 授权、动作控制和验收保护已接入。跨平台桌面控制、通用跨工具传值及真实构建签发尚未达到完整发布条件。

[线上预览](https://railmark-d2mkzkjtm-zhaojisens-projects.vercel.app/#/settings/capabilities) · [设置规格](../reorganize-workspace-settings/specs/workspace-settings/spec.md) · [阶段任务](tasks.md) · [验证器条件](../../../internal/automation/capability/verification/README.md)

## 1. 从设置开始

1. 在「工作区设置 → 能力中心」添加网页和数据库目标。旧 `#/settings/browser` 仍能进入网页读取设置。单独的「AI 与模型」负责 Agent、直连和本机 Runner。
2. 分别验证连接。验证不代表批准 Bot 使用。数据库密码只留在本机进程内存。重启或切换空间后需要重新验证，窗口和带测试输入的目标需重绑。
3. 网页按订单号读取时使用路径中的 `{orderId}` 和唯一元素选择器，例如 `#status`。数据库绑定已授权表、键列和结果列。两端选同一环境，使用 `order-status` 和 `orderId` 即可在本机发起一次比对。
4. 在 Bot 编辑器选择可申请的目标，在流程节点选择必需或可选项。运行前核对目标、接收方和当前授权。默认只回传操作状态与获准的比较结论。原值需另行同意，交互须再次确认。
5. 设置中可以撤销授权，运行中可以暂停、继续、接手或停止。结果未知时先查证，不重复执行。仓库写入继续走已签署的交付副本。

[桌面联调截图](evidence/local-comparison.png) · [断网设置](evidence/offline-settings.png) · [Vercel 设置](evidence/preview-settings.png)

### 需要复用页面中显示的编号时

网页视图和数据库查询使用同名的 `lookup-` 标识。Bot 取得临时引用后，可把它作为本机查询的唯一绑定参数。宿主在用户确认前不向目标传值。当前只支持非生产环境、同一节点、网页到本机只读数据库的单字段传递。授权拒绝、缺少引用、换环境和超时均已测试，参考[协议说明](protocol.md)。

## 2. 线上与离线分开验收

| 检查 | 证据与结果 |
| --- | --- |
| Vercel | 项目 railmark，预览部署 `dpl_3Mft5jVdxZvUrWKsXQbFX7zQTx4q` 状态 READY。Chrome 从预览域名读取页面，检查四个分类、旧路径刷新、Web 权限限制、切换和 Escape。未提升为正式部署 |
| Supabase | 核对实际项目 PostgreSQL 17.12、现有权限检查、RLS 与回执表。只有正式分支。两次事务只使用临时表、临时函数和合成记录，最后回滚 |
| 线上策略 | 在临时命名空间运行节点策略，拒绝越界、重复、未配对、错执行人及旧编辑器误删。独立验证检查拒绝缺证据，允许有效回执一次，追加失败后再次拒绝 |
| 离线静态版 | 清空两个公开 Supabase 构建变量，浏览器只从本机静态文件取资源，禁止外部请求。相同设置用例通过 |
| 桌面集成 | 用 Chrome 和私有测试管道替代 WebView 传输。真实 Go 设置服务创建和验证两个目标，真实 Ego 读取临时回环页，与真实 SQLite 的 O-42 订单比对，显示“支付状态一致”。业务页只请求一次，旧绑定测试零新增读取 |
| 联网与离线构建 | 两次 Next.js 静态导出均生成 4 个页面。隔离副本基于 `db52563` 加本次功能文件，避免打包工作区里并行修改的无关功能。预览仅上传联网静态产物 |
| 正式环境边界 | 没有修改生产域名、用户账户、正式表或业务记录，没有应用生产迁移。未以真人登录状态联调云端团队与本机 Agent，不能把临时事务测试当作生产部署测试 |

## 3. 工程测试

| 范围 | 结果 |
| --- | --- |
| OpenSpecX / OpenSpec | 两条模块规则与两份变更严格校验，v1 契约 39 个结构样例 |
| 类型、生成、源文件 | MyGo 桥接重新生成，工作区及隔离副本类型检查通过，源文件上限检查通过 |
| 浏览器、单元 | 隔离副本离线 Vitest 共 692 项单元、400 项浏览器测试通过。另有 4 项 Windows Git 检查通过 |
| Go | 完整 Go 回归通过。新增能力、文件工具和驱动另跑竞态测试，包含四个子进程中断点、权限变化、目标锁、撤销及预算保持 |
| 模型路径 | 真实 CLI 接入代码与可控 Codex 替身验证 JSON 和 Code Mode 往返真实 SQLite。OpenAI HTTP 流和 Pi RPC 替身各覆盖允许、拒绝、零仓库和最小投影。未调用付费模型，未逐个验证所有第三方引擎 |
| 数据库 | 独立临时 SQLite、MySQL 8.4.13、PostgreSQL 17.12 的只读、参数绑定、重复数据、取消与权限变化测试通过。PostgreSQL 另验证 public 下无表达式的直接双列投影视图，要求同时设置 security_invoker 与 security_barrier。没有连接个人业务库 |
| 浏览器驱动 | Ego 静态隔离预览及真实只读比对通过。Playwright 1.65.2 在独立 Chrome 上完成本机测试页读取、填写、点击、回读、过期引用和跳转拒绝 |
| CUA / MCP | 本机 Cua Driver 0.73.7 的受限 stdio 握手、工具发现与权限拒绝通过。映射测试包含分页、版本漂移、未允许调用及第二个模拟服务。正式映射只注册 CUA，未开放自助安装服务或任意命令 |
| 交付 | PGlite 完整迁移、能力策略、交付回执、不可覆盖失败及旧流程回归通过。在已有团队上演练升级后回滚和再次应用，核对旧函数定义与 Bot 配置恢复。独立构建身份通过可信来源替身测试，普通 Bot 不具备签发权 |

### 发布矩阵

| 环境 | 实测边界 |
| --- | --- |
| 本机 macOS Apple 芯片 | 真实 Ego、Chrome、临时数据库、Go 桥接逻辑通过。WebView 传输与审批使用替身，独立 AppKit 窗口的真实 CUA 读值、后台点击和复查均通过 |
| Windows x64 | 根包测试程序和驱动交叉编译通过，4 项 Git 兼容规则通过。未真机操作 |
| Intel Mac | 未真机验证 |
| 浏览器 | 离线导出与 Vercel 预览只读导航通过。登录态、付费模型、第三方云端工作区未实测 |
| 迁移与停用 | 运行时权限回收、驱动消失与重新出现、配置保留、四个进程中断点、PGlite 回滚重放通过。未在正式库做回退 |

### 复测记录 · macOS 原生与跨工具交付

[Ego 联调与原生点击日志](evidence/native-multirepo.log) · [Playwright 替换复测日志](evidence/playwright-native-multirepo.log) · [原生操作用例](../../../internal/desktop/workflow/capability_native_darwin_test.go) · [多仓集成用例](../../../internal/desktop/workflow/capability_multirepo_test.go) · [测试数据及模型脚本](../../../internal/desktop/workflow/capability_multirepo_fixture_test.go)

| 过程 | 实测结果 |
| --- | --- |
| 应用权限 | 实际 CuaDriver.app 报告辅助功能和录屏均已允许。未修改系统设置。只使用控件树，未抓取用户屏幕 |
| 原生输入 | 在专用 AppKit 窗口读取 O-42 状态 paid，后台点击复选框后从 0 变为 1。拒绝重复使用旧引用，再读仍为 1 |
| 每轮在同一协作会话 | 先签署临时需求并取得租约，三项只读能力依次返回“已支付”、paid、paid，网页请求仅一次。比对一致后才允许运行两仓定位 |
| 后端与前端 | 依次对两仓执行 find_files 和 read_file，确定 backend.mjs、frontend.mjs。分别调用 EditWorkflow 修改独立副本，VerifyWorkflow 重放后执行隔离 node --test。两仓均有 AC1 通过记录，退出值为 0 |
| 防串仓和清理 | 核对两个不同产物、基准提交、摘要和实际差异，原仓库 HEAD、索引和工作树均未改变。释放授权与租约，临时仓库和测试窗口结束 |

两轮各自重新建立授权、临时应用和干净仓库。四个副本标识各不相同，同一仓库两次产出的变更摘要完全一致。摘要前缀如下，完整值与各自基准见原始日志。

| 网页实现 | 后端 AC1 | 前端 AC1 | 原仓库 |
| --- | --- | --- | --- |
| Ego | 通过 · 1820d9eb8f12 | 通过 · 1b8b003a964b | 未改变 |
| Playwright | 通过 · 1820d9eb8f12 | 通过 · 1b8b003a964b | 未改变 |

本机高负载下出现过启动超时和一次网页读取失败，当轮未下发仓库修改。拆分浏览器启动与后续操作时限后，在新的独立测试环境重跑通过。该结果不等于高负载稳定性保证。

这些结果证明本机执行链已连通。临时订单、受控模型响应与审批替身不构成对真实业务数据、第三方模型质量或生产构建的验收。

## 4. 未完成的验收条件

| 任务 | 当前限制 |
| --- | --- |
| 5.4、5.6 | 本机的 CuaDriver.app 已获授权。可选局部视觉识别、Windows 与 Intel Mac 真机矩阵未验。当前仅用窗口控件树，不能自动接管整机 |
| 7.5 | 已实现本地验收账本和云端约束。当前没有正式可信构建签发方，尚缺真实多仓修复、构建、签发到人工验收的完整链路。缺证明时保留未实测 |

## 5. 复测入口

### macOS 的权限归属与复测

以本机 Cua Driver 0.73.7 验证。CuaDriver.app 的辅助功能和屏幕录制均已开启。此次用例未截屏，也未申请或更改系统授权。此前 `mcp --direct` 检查的是调用方进程，不能据此推断已安装应用缺少权限。新版用 Launch Services 启动专用的受限应用实例，核对进程号、真实可执行文件和授权来源。通过私有套接字通信，结束时只关闭本次实例。

用户选择的应用标识要与系统登记的进程匹配。清单只授权这个进程的一个窗口，禁止全屏和剪贴板。操作还需最新控件引用和窗口目标。驱动仅报告已发送时，通过再次读取复选框的明确状态变化判定，不重复点击。Ego 和 CUA 单步另预留本机冷启动时间。

以下命令只用于已安装并授权 CuaDriver.app、有图形桌面、Ego、Node、Git 与 Apple 命令行开发工具的 Mac。测试会新建临时应用窗口、回环网页、SQLite 和两份 Git 仓库，执行结束后清理。模型和用户授权确认由脚本代替，工具与仓库验真实际运行。

```sh
RAILMARK_NATIVE_E2E=1 go test -count=1 -v -timeout 18m -run '^TestCapability(NativeCua|MultiRepoNativeE2E)$' ./internal/desktop/workflow
RAILMARK_NATIVE_E2E=1 RAILMARK_ORDER_BROWSER=playwright RAILMARK_PLAYWRIGHT_DIR="$PWD/node_modules/playwright" go test -count=1 -v -timeout 18m -run '^TestCapabilityMultiRepoNativeE2E$' ./internal/desktop/workflow
```

### 其余检查

```sh
npm run generate
npm run check:source
npm run typecheck
npm run test:unit -- --maxWorkers=2
npm run test:browser -- --maxWorkers=2
npm run audit:windows-git
go test -p 3 -count=1 -timeout 25m ./...
go test -race -count=1 ./internal/automation/capability/... ./internal/automation/agent
node tests/postgres/capability-policy.mjs "$PGLITE_ROOT"
node tests/postgres/cloud-workflow-records.mjs "$PGLITE_ROOT"
node tests/postgres/check.mjs "$PGLITE_ROOT"
NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='' npm run build:web
node tests/browser/capability-export.mjs out
node tests/browser/capability-export.mjs https://railmark-d2mkzkjtm-zhaojisens-projects.vercel.app
RAILMARK_OFFLINE_EXPORT="$PWD/out" go test -tags desktopintegration -count=1 -run '^TestCapabilityDesktopExport$' ./internal/desktop/workflow
RAILMARK_ORDER_BROWSER=ego go test -count=1 -run '^TestLocalOrderComparisonE2E$' ./internal/desktop/capabilities
RAILMARK_ORDER_BROWSER=playwright RAILMARK_PLAYWRIGHT_DIR="$PWD/node_modules/playwright" go test -count=1 -run '^TestLocalOrderComparisonE2E$' ./internal/desktop/capabilities
```

`PGLITE_ROOT` 指向已安装 `@electric-sql/pglite` 的独立工具目录。MySQL 与 PostgreSQL 实例测试读取 `RAILMARK_TEST_MYSQL_BIN`、`RAILMARK_TEST_POSTGRES_BIN` 两个服务程序目录，创建临时实例后退出。真实桌面动作不属于默认测试。
