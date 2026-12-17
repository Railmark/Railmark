# Railmark 第三轮稳定性修订

2026-12-17 · 交回独立复审 · 任务 18 保持待签收

依据 [第二轮独立复审](2026-12-17-recheck.md) 与 [上轮修订](2026-12-17-stability.md)。开始时 HEAD 为 `5de2c98`，155 项修改、1 项删除、142 个未跟踪文件。保留工作区已有修改、原始报告和并行更新的路线文档。未部署，未连接或修改生产数据库。

## 复现与修订

先将独立复验包原样放入排除环境文件的临时副本，运行原始浏览器、SQLite、PGlite 与静态构建脚本。6 个新浏览器场景中普通交接通过，其余 5 个失败。SQLite 接受了旧标题签署。PGlite 中两条研发待办无法被接替人接收，主标题变更仍可签。完整 Web 应用新建团队时未触发确认，返回只剩旧标题。

### G · 离队与未结束交接

- **原因**　旧逻辑先排除了已完成、已发布的需求，把交付归属与未完结的确认职责一起跳过。重开时没有检查接收人。
- **改动**　[离队预览](../../components/workspace/team/departure-preview.ts) 分列当前职责和冻结交接。[本地生命周期](../../lib/planning/lifecycle.ts) 保留已完成需求的原负责人，单独转移未结束的产品确认或研发接收职责。[接收资格与恢复](../../lib/planning/handoff-ownership.ts) 和 [待办派生](../../lib/planning/handoff-tasks.ts) 校验团队、成员类型和启用状态，云端还需已认领。详情、筛选和个人待办共用该判断。
- **冻结与恢复**　冻结期间保持需求和原交接事件不变。Web 和 SQLite 从本地离队资料读取指定接替人，PostgreSQL 从同一团队的离队命令取值。重开时只核对最后一轮未结束交接。原指定接替人失效或未指定时进入待转交，不沿离队链自行选人。管理员指定后恢复原阶段。若签署依据已改变，原有重提校验仍生效。
- **证据**　[已完成需求](stability-round3/G-done.png) 和 [冻结后重开](stability-round3/G-released.png) 均由 #108 转给 #109，接替人收到 1 条待办。浏览器覆盖研发接替、接替人再次离队、手动恢复、重复重开和禁用身份。SQLite 验证关库重开、有效和无效接替人、无接替者、禁止停用人员继续和禁止改写答案。PGlite 中普通、已完成、冻结三条经有效接替人接收，留空时先转交再继续，原签署人、答案及历史归属均有断言。

### J · 主标题属于签署依据

- **原因**　原快照仅含正文、范围、验收条件和子项。仅靠标题表达的业务对象改变后，依据仍相等。
- **改动**　[统一编码](../../lib/planning/handoff.ts)、[SQLite 提交校验](../../internal/railmark/handoff_source.go) 和 [PostgreSQL 增量迁移](../../supabase/migrations/202612170002_handoff_lifecycle.sql) 均纳入主标题。[差异视图](../../components/workspace/requirement/handoff-diff.tsx) 明示两版标题。
- **选择与兼容**　所有实际保存的标题变化均需核对，包括纯措辞修改。没有引入自动语义判断。旧快照缺标题时标明「旧稿未记录标题」，在途稿须重提，已结束稿保留为历史。日志、日期和排期不参与标题比较。
- **证据**　[国内改为跨境](stability-round3/J-title.png) 后旧答案仍可供核对，无法签署。Web 重读为 product，Go 和内存 SQL 均明确报标题等签署依据变更。历史数据没有回填。

### I · 新建和切换空间共用离开检查

- **原因**　新建路径直接创建并切换空间，旧工作区卸载后丢失未保存输入。
- **改动**　[团队状态](../../lib/cloud/team-store.ts) 在创建本地团队、调用云端接口和递增选择代次之前执行与切换入口相同的检查。[侧栏](../../components/workspace/team/team-switcher.tsx) 在拒绝时关闭创建框并保留当前工作区。
- **证据**　原始 Chrome 脚本从 0 次提示变为 1 次，[取消后原稿仍在](stability-round3/I-cancel.png)。新增用例核对标题、答案、勾选项、退回原因和团队数，接受后只创建一个空间。模拟云端取消时创建函数 0 次调用。双标签原有空间隔离测试仍通过。

### H · 已继续的历史结论

- **原因**　旧界面只比较活动待办，研发继续后遗漏最后签署依据与当前稿的比较。
- **改动**　[交接面板](../../components/workspace/requirement/handoff-panel.tsx)、[时间线](../../components/workspace/requirement/handoff-timeline.tsx) 和 [结论区](../../components/workspace/requirement/handoff-result.tsx) 独立判断历史适用性。旧内容和签署信息保持可读，时间线与结论区使用历史标识，显示原稿和当前值，不自动发起新一轮。
- **证据**　[历史范围与当前范围](stability-round3/H-history.png)。重新加载后可读「仅限国内」「仅限跨境」和原始答案「国内三次」，待办数为 0，事件仍只有提交、确认、继续。PGlite 逐条比对范围变更前后的完整历史。

## 工程门禁与独立复验

| 检查 | 本次结果 |
| --- | --- |
| `npm run generate` | 四份 MyGo 绑定哈希无变化 |
| `npm run ci` | 源码最长 300 行，类型检查通过，39 文件 173 项通过，Go 回归通过 |
| `go test -count=1 ./...` | 非缓存全量通过，另有 7 项定向 Go 测试通过 |
| `npm run build:web`、`git diff --check` | 静态生成 4/4，差异检查通过，已恢复构建引起的 next-env.d.ts 变化 |
| 两轮独立包原样重放 | 17 个浏览器场景通过。原始标题、旧库、两套 SQL、建空间与双标签脚本通过 |
| 项目定向回归 | 6 文件 29 项通过，包含本轮 14 项新增测试。与全量及独立包存在重叠，不累加 |
| PGlite 0.6.3 | 3 套项目脚本各运行 15 份迁移，通过。使用模拟身份和内存数据库 |

独立复跑时使用无线上配置的副本。浏览器用例位于 [交叉场景](../../tests/browser/independent-lifecycle.browser.test.tsx)、[离队与恢复](../../tests/browser/handoff-departure.browser.test.tsx)、[空间保护](../../tests/browser/workspace-leave.browser.test.tsx)。Web 构建后运行 `node tests/browser/draft-recheck.mjs` 和 `node tests/browser/independent-tabs.mjs`。分别使用 `node tests/postgres/check.mjs "$PG_CHECK_DIR"`、`node tests/postgres/independent-review.mjs "$PG_CHECK_DIR"` 和 `node tests/postgres/lifecycle-check.mjs "$PG_CHECK_DIR"` 回放内存 SQL，变量指向安装 PGlite 的目录。

上轮 A–F 原场景保持通过。旧库修订仍为 1 → 2，拒绝旧稿后状态为 testing。千条需求抽样的需求池、范围、人员矩阵挂载中位数依次为 67、34、49 毫秒，额外读取和写入均为 0。原测试中为正常交接补齐身份及标题夹具，保留断言，另测缺失身份、标题和不可代签。

## 未验证范围与回退

- **真实云端**　未验证隔离 Supabase 双账号、Realtime 断网重连及撤权传播。模拟身份通过不代表以上通过。任务 18 仍待独立复审。
- **原生环境**　仅在临时副本使用独立包的诊断补丁。本机 MyGo 隐藏窗口工作台透明度为 1，动画为 none，截图与独立参考图 SHA-256 一致。直接发送新建需求事件后出现标题输入框。未注册实体托盘，未验证真实菜单点击、前台输入和原生全流程。诊断补丁没有进入正式源码。
- **迁移和回退**　新增迁移仅在内存库执行。SQLite 重开触发器随本地初始化建立。回退应同步处理客户端、触发器和签署协议，保留已记录的历史、接替意向和问题来源，不可用现值补写历史或放开旧稿签署。
- **独立包另列事项**　Git 目录匹配对照仍是 1 通过、3 失败，涉及非默认端口、多副本、失效手动绑定。第一阶段新建表单仍有一条 PressResponder 警告。本轮没有修改该模块，亦未扩展评论、RAG、Bot 或自动化编排。
