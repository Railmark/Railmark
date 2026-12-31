# Railmark 需求讨论与版本重开验收记录

2026-12-17 · 分支 `codex/railmark-discussion` · [评论任务卡](../plans/2026-12-17-requirement-discussion.md) · [第三轮复审](2026-12-17-independent-round3.md)

**追加复验**　[Git 专项实施与验收](2026-12-17-git-stability.md) 已处理早期审查中的三项仓库匹配问题。追加后工程门禁为 47 个文件、203 项测试通过。下文保留评论阶段的基线和证据。

**交给独立复审的范围**　K 和 C1–C5 的工程实现、本地验收和数据库权限验证。真实 Supabase 双账号、Realtime 和撤权传播待验。所有操作都在本机、临时库或隔离浏览器上下文完成，没有部署、写生产库、推送 Git 或外发邀请。

## 基线和提交

从 `codex/railmark-discussion-preview` 的 `46aa02f` 建立本地分支。工作树有 157 个已跟踪文件变动，含 1 个删除，另有大量未跟踪的业务代码、文档和图片。核对了暂存区、差异、近期历史和工作树。独立样稿已在原分支提交，未改动。未收录原有 `.impeccable/`、`GEMINI.md` 和 `docs/review/baseline.txt`。工程运行时清空两个公开 Supabase 环境变量，构建和 Chrome 脚本均用无云模式。

| 提交 | 审查内容 |
|---|---|
| `0440a4a` | 上一阶段正式工作区、规划、人工交接、A–J、测试、迁移及已有锁文件更新 |
| `11fc5c5` | 已有 DESIGN、规划与历轮评审材料 |
| `9b0bc6e` | K 修复和第三轮复验用例 |
| `57d6994` | C1 追加评论和草稿恢复 |
| `a2cb39f` | C2–C3 回复、提及、消息和下一卡的失败用例 |
| `e4aca4e` | C4 引用、适用范围、验收条款与交接 |
| `5ac25a9` | C5 撤权、签署校验、窄屏与对比度复查、跨端回归 |
| `15de83d` | K6 补验实际侧栏右键入口及冻结期间的持久化状态 |
| `f0a413c` | UX 走查后补充必填提示与范围例外 |

审查 K 用 `git diff 11fc5c5 9b0bc6e`，评论整体用 `git diff 9b0bc6e HEAD`。以下迁移以最终分支为准，开发中的中间提交不用于升级。研发依据采用稳定 ID 和事件快照，操作人、权限、待办与知识来源分开。没有新增模型、机器人、自动签署、搜索服务或外部推送依赖。

## K 复现与通过条件

原始第三轮压缩包的 5 个 Chrome 场景先跑出 2 失败、3 通过。版本负责人兼研发接收人离队后，编辑器保留发布状态，排序命令保留失效负责人。SQLite 回读负责人 1 已停用，研发为 3。PGlite 编辑被拒，排序后负责人仍为 5，研发为 1。

修复后，失效负责人的侧栏入口打开同一版本表单，保存前保留冻结状态，管理员能另选负责人或留空待指派。旧命令回传同一个失效 ID 时清空该职责，新指定无效 ID 则拒绝。版本变动与交接恢复在一次 Web 加锁写入或一次数据库事务内完成。保留原签名、原答案和历史人员。研发接收人按原交接记录处理，不自动获得整版职责。

- [Chrome](../../tests/browser/owner-reopen.browser.test.tsx) 覆盖编辑、排序、签署后双方离队、替补再次离队、手工转交、重复排序和右键菜单实际选人。右键选择「移回进行中」后先回读冻结状态，再把整版指给本地管理员、研发交给小宁。
- [SQLite](../../internal/railmark/owner_reopen_audit_test.go) 重开后负责人为 0，研发为 3。[PGlite](../../tests/postgres/owner-reopen.mjs) 编辑和排序均重开，负责人为空，研发与原签署人保持为 1。
- A–J 用前两轮独立包在移除云配置的副本重放。初次副本漏带 PostCSS 配置，标题按钮被未布局的页头挡住。补入原配置后 4 文件 17 个浏览器场景、2 个 Go 原例、2 个独立 SQL 脚本、双标签及新建空间草稿脚本通过，未修改归档断言。千条需求预加载后三次挂载中位数为需求池 62 ms、业务范围 33 ms、人员矩阵 47 ms。这组数值只反映旧规划视图。

## C1–C5 实测

| 卡片 | 从页面到存储的行为 | 证据和边界 |
|---|---|---|
| C1 | 主项与子任务分别保存。评论只追加，作者和时间由存储端给出。云端使用成员 ID 和当时姓名。无云及桌面用空间内的本地身份 0，显示「本地记录」。工作日志和系统活动保持原类型，作者无法核实时单列未知 | Chrome 首次测试缺少输入框。实现后刷新恢复，模拟写成功后丢响应，原 ID 重试只有一条。SQLite 关库重开、PGlite 重复请求和伪造作者均校验通过 |
| C2 | 选择回复对象后单独保留草稿。回复的回复仍归同一根，同时保留实际对象。输入 @ 按编号、小队、岗位和姓名搜索。选择候选才绑定 ID | 浏览器选中第二个同名成员，主输入草稿仍在。SQLite、Web 和 PostgreSQL 拒绝跨需求挂接。云端排除无效、未认领和非人类接收人。本地提及仅作记录 |
| C3 | 站内消息按账号读取，事件按团队、接收人、评论去重。定位成功才标已读，也可明确将本需求提醒全部标读。消息与交接待办分别更新 | PGlite 验证回复加提及只提醒一次、不提醒自己、只能读写本人状态。Chrome 用模拟接口在断线后补回两条，打开第二条后焦点落在原文且只余一条未读。撤权后清空标题、正文和提醒。真实跨端推送待验 |
| C4 | 从一条评论发起并勾选更多引用，整理问题、范围和建议。可选当前验收条件的一行。子项来源归主项签署。一次只允许一轮在途，草稿可留待下一轮。答案沿用暂存、退回、重提、确认、转交和继续 | 原实现忽略错误来源，新增验证后拒绝。浏览器验证取消不建待办，回复「同意」不签名，双向定位，移版和转交后保留来源。PGlite 验证改写引用、错误签署人及重复提交。SQLite 另测签署中篡改范围。历史依据变化时保留旧版，验收条款保留当时原文，不自动修改需求 |
| C5 | 桌面旧库、同号需求、浏览器双标签、成员撤权、冻结、重开和取消 | 临时旧库升级后可写入与重开。Desk 服务切换本地库拒绝旧空间写入。Web 两标签并发追加，分别刷新均读到四条。320 宽度发出第五条后从结论返回第二条并验证实际焦点。PGlite 模拟离队后原账号无法读取评论或消息，原作者 ID 保留 |

**隔离与恢复**　草稿用 sessionStorage，按环境、团队、云账号、需求与回复目标分开。刷新或切回同一标签页可恢复，关闭标签页后不保证保留。发送失败保留正文，正文变更生成新操作 ID。评论数据独立于业务修订、签署快照和日志。Web 写入使用现有 Web Locks，SQLite 走按空间选择的 Desk 服务。云端 RPC 复核登录账号、团队成员、人类身份和需求归属，表启用 RLS，禁止普通客户端直接改写。订阅只刷新讨论和消息，重连重新读取，未读以服务端为准。

## 从讨论到正式结论

1. 进入「退款失败允许重试」，在需求内容下发出「每笔退款最多额外重试 3 次，跨境订单也适用吗？」。回复时输入 @，选交易小队的小林。查看[同名候选](discussion/mention.png)和[回复](discussion/reply.png)。此时没有正式结论。
2. 点击「转为待确认事项」，勾选第二条原话。问题写「国内零售每笔退款的额外重试上限是多少？」，适用范围选国内零售，建议最多额外三次。选中验收条款后[核对两条引用](discussion/quote.png)。取消或暂离不建待办，确认提交才进入产品队列。
3. 暂存答案，刷新后读回。退回要求补齐不适用的渠道，研发将范围改为「国内零售订单，不含跨境渠道」并重提。产品[核对第 2 版](discussion/confirm.png)后最终确认「每笔最多额外重试 3 次，首次不计入」。
4. 研发继续，点击评论的「查看正式结论」，再从「引用评论 2」[回到原话](discussion/return-320.png)。交接事件中只有一次最终确认。跨境仍留在讨论中。完整重放见 [Chrome 脚本](../../tests/browser/discussion-e2e.mjs)。

## 浏览器与设计复核

| Chrome 视口 | 详情 | 讨论 |
|---|---|---|
| 1440 × 900 | [浅](discussion/detail-1440-light.png) / [深](discussion/detail-1440-dark.png) | [浅](discussion/thread-1440-light.png) / [深](discussion/thread-1440-dark.png) |
| 1280 × 720 | [浅](discussion/detail-1280-light.png) / [深](discussion/detail-1280-dark.png) | [浅](discussion/thread-1280-light.png) / [深](discussion/thread-1280-dark.png) |
| 390 × 844 | [浅](discussion/detail-390-light.png) / [深](discussion/detail-390-dark.png) | [浅](discussion/thread-390-light.png) / [深](discussion/thread-390-dark.png) |
| 320 × 700 | [浅](discussion/detail-320-light.png) / [深](discussion/detail-320-dark.png) | [浅](discussion/thread-320-light.png) / [深](discussion/thread-320-dark.png) |

使用 Chrome 操作独立样稿的 verify 和 radius-audit 脚本，1440、390 宽度走通身份切换、消息、退回与重试。正式应用保留 D 稿工作区外壳、队列、中央结论、时间线和侧栏。复用 HeroUI 输入、按钮、选人和对话框。新建评论行、回复编辑、提及列表、引用整理、来源链接和站内消息组件。未引入新依赖。无云模式不显示云端铃铛或演示身份，交接展示实际本地记录。

Oil UI Pro 独立评审发现深色链接对比度低、首条引用随复选框变淡、提及跨行和摘要重复。已改用主题强调文字色，次操作使用弱化文字色。必引项只读，保留正文对比度。姓名和编号一起换行，相同摘要不重复展示。复核[390 弹窗](discussion/quote-390.png)及[320 弹窗](discussion/quote-320.png)，底部操作固定，正文可滚动。shoot 两端未发现横向溢出、控制台错误或图片加载失败。

Oil Motion Effect 在 1440 和 390 检查点击引用和 Esc 关闭。按下反馈使用项目的 90 ms 变量，焦点底色使用 160 ms 和既有 ease-workspace 曲线。修复直接卸载造成的退场缺失，检测到进入 8 个动画、退出 2 个，无硬错误。[手机退出逐帧图](discussion/exit-390.png)反映调整后的退场。静态扫描仍提示既有组件库的 transition: all 和尺寸过渡，未全局改写。

## 文件与升级

- 版本入口涉及 `components/editors/version-editor.tsx`、`components/workspace/sidebar/sidebar-version-list.tsx`、`lib/planning/{lifecycle,handoff-ownership}.ts` 和 `internal/store/sqlite/reopen.go`。
- 界面见 [discussion 目录](../../components/workspace/discussion/)、[需求详情](../../components/workspace/requirement/requirement-detail.tsx)、同目录的 header、activity、handoff-editor、handoff-panel、handoff-review、handoff-result，及 shell 下 workspace-app、workspace-toolbar。
- 数据层见 [评论适配](../../lib/discussion/)、`lib/workspace-{adapter,store}.ts`、`lib/cloud/{use-cloud-realtime,web-workspace-store,workspace-mapper}.ts` 和 `lib/planning/{types,questions,handoff,web}.ts`。桌面由 `internal/desktop/spaces.go` 暴露接口，生成 `lib/mygo.ts`。SQLite 初始化见 `internal/store/sqlite/planning.go`，读写与校验见 `internal/railmark/{discussion,handoff_source}.go`。
- PostgreSQL 增量依次为 [003 重开负责人](../../supabase/migrations/202612170003_reopen_owner.sql)、[004 评论及访问权](../../supabase/migrations/202612170004_discussion.sql)、[005 个人消息](../../supabase/migrations/202612170005_inbox.sql)、[006 问题引用](../../supabase/migrations/202612170006_decision_sources.sql)。SQLite 旧库打开时增建评论表、索引和重开触发器。既有日志不转评论，不补发通知。Web 旧快照继续读取，评论另存同空间专属键。
- 回退需保留新表与快照，禁止用旧写端覆盖带来源的交接。先在副本恢复迁移前备份、核对历史和增量，再决定客户端回退范围。K 和评论可分开审查。

Oil UX 独立走查完成桌面讨论和多条引用，发现表单没有指明哪些内容必填。已在问题和范围处标注必填，研发建议标注选填，范围输入提示写清例外。独立走查在填写时中断。实施侧另用 Chrome 从提出问题走到接收结论，再从原评论查回签署依据。交接前取消未生成待办，暂存后刷新能继续，退回补充沿用同一问题 ID，修订后旧答案未自动生效。窄屏关闭整理弹窗后再次从原评论进入，草稿仍在。引用条款与业务结论均需人工核对。

## 门禁与复跑

| 项目 | 开发前 | 最终结果 |
|---|---|---|
| `npm run generate` | 4 份绑定已是最新 | 4 份一致，新增 Desk.discussion 已生成 |
| `npm run ci` | 39 文件 173 项通过 | 42 文件 187 项通过，含 9 个重开场景、5 个讨论场景。类型、源码长度、Go 通过，最长 300 行 |
| `go test -count=1 ./...` | 通过 | 通过，含临时 SQLite 升级、错误签署人及同号空间切换 |
| `npm run build:web` | 4/4 | 4/4 |
| `git diff --check` | 通过 | 通过，另核对提交区间 |
| PostgreSQL | K 用原 15 份迁移复现 | 5 套 PGlite 脚本均从旧库夹具重放 19 份迁移通过 |
| 完整构建 Chrome | 离线样稿通过 | 双标签、离开草稿和评论端到端脚本通过。归档用例与项目用例有交集，不累加 |

中途全量 CI 曾因 Web 删除保护直接访问全局 localStorage 失败，改回 window.localStorage 后原用例通过。受限环境中的一次 Turbopack 编译停滞，仅终止本次进程后在本地禁用云配置重跑成功。测试过程没有删除或放宽断言。

**复跑命令**　从仓库根目录运行。PG_CHECK_DIR 指向安装了 @electric-sql/pglite 0.6.3 的临时依赖目录。Chrome 脚本只使用本机回环服务和独立浏览器存储。重放会重新生成截图。

```sh
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=''
npm run generate
npm run ci
go test -count=1 ./...
npm run build:web
git diff --check
npm run test:browser -- owner-reopen discussion
for test in tests/postgres/*.mjs
do
  node "$test" "$PG_CHECK_DIR" || exit 1
done
node tests/browser/independent-tabs.mjs
node tests/browser/draft-recheck.mjs
node tests/browser/discussion-e2e.mjs
```

定向断言见 [Desk 服务](../../internal/desktop/spaces_test.go)、[SQLite](../../internal/railmark/discussion_test.go)、[Web 行为](../../tests/browser/discussion.browser.test.tsx)、[消息与撤权](../../tests/browser/discussion-inbox.browser.test.tsx)和 [PostgreSQL](../../tests/postgres/discussion.mjs)。[门禁摘录](discussion/results.txt)收录实际输出，[本轮文件清单](discussion/files.txt)以 `11fc5c5` 为比较起点。

## 未验证的环境和风险

1. 没有确认可用的隔离 Supabase 环境。两个真实账号的登录、独立浏览器的 Realtime 送达、断网补齐和撤权传播延迟均待复验。数据库使用模拟 JWT，浏览器消息测试使用模拟 RPC。真实云端与主计划任务 18 仍待独立签收。
2. 桌面验证覆盖 MyGo 绑定生成、Desk 方法、SQLite 事务、旧库升级及重开。未执行原生窗口全流程、系统托盘操作。窄屏为 Chrome 视口，未覆盖真机输入法、系统软键盘和安全区。
3. Web 并发验证在具有 Web Locks 的 Chrome 中完成。未验证缺少该能力的浏览器。评论按单条需求全量回读，消息按本人回读，未对超长讨论或高频大团队做压力验证。Web 本地持久化仍受浏览器配额限制。
4. 旧评审提到的 Git 非默认端口、多副本歧义和失效手动绑定已在[追加专项](2026-12-17-git-stability.md)复验，原始四项全部通过。独立包仍观察到既有表单的 PressResponder 警告。未开发 RAG、自动化决策或新聊天系统。
