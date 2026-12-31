# Implementation

## Scope

基线为 `db52563`。收件箱位于「我的工作」内，顶部铃铛直达同一页签。「我的工作」和收件箱复用有效处理人的判断。已读回执不改变审批、交接或签署状态。界面沿用现有组件与主题。

桌面端从「工作区设置 → 协作与通知」开启系统通知。测试通知须由用户主动发起。客户端以首次同步和重连完成时的数据为基线，主进程合并随后 3 秒内的有效事件。系统只接收通用文案和不透明标识。窗口前台、应用完全退出或未授权时，从站内查看。

## My work navigation

入口调整后的 [Vercel 预览](https://railmark-hzyco2mbu-zhaojisens-projects.vercel.app/) 仍使用原 QA 项目。侧栏「我的工作」默认进入「工作事项」，同级「收件箱」显示未读数。顶部铃铛与桌面摘要均可直达收件箱。两页独立保留筛选，详情返回会恢复来源页签和焦点。

- 当前工作区的类型检查、46 项浏览器回归和 12 项模型测试通过，覆盖页签切换、搜索词保留、未读与待处理独立计数、无席位账号、键盘切换和详情返回。
- 预览页面在 1320 像素中文桌面和 390 像素英文窄屏验证导航与铃铛直达，未见横向溢出或页面异常。本次只改动入口，未重复建库或执行迁移。
- 已更新两端离线构建和独立补丁，复验桌面 SQLite 资料重启。以下双账号和全量回归记录对应入口调整前的实现。

## Online verification

2026 年 12 月 31 日使用 [原版 Vercel 预览](https://railmark-ayw9kzs3v-zhaojisens-projects.vercel.app/) 和 [Railmark Inbox QA](https://supabase.com/dashboard/project/mpyxnoombsulvemdwifz) 独立测试。预览基于本变更构建。测试库与本地源代码配置的生产库分开，在新库按顺序应用 64 份基础迁移和 3 份收件箱迁移。保留测试环境供复查，项目创建报价为每月 0 美元，占用一个免费项目名额。

| 场景 | 实际观察 |
| --- | --- |
| 两个专用账号登录、评论与提及 | 直接回复并重复提及、重试同一提交，接收人只得到一条提醒，作者没有自提醒。订阅收到评论和个人交接更新 |
| 浏览器读取、独立客户端核对 | 2 条未读、1 项待处理。打开评论后未读减至 1，全部标读后未读为 0，待处理仍为 1。重新登录的客户端读到两条回执，交接状态仍为待产品确认 |
| 产品退回和研发重提 | 两个浏览器上下文中责任归属同步改变，研发收到一条退回提醒，重新提交产生第 2 版 |
| 断网补齐 | QA 账号断网时保留已有的 3 条未读，另一个账号追加评论，重连后增加 1 条未读，待处理仍为 1。断线时页面提示计数尚未同步 |
| 确认并接手 | 产品确认，研发继续，两端待处理清零。重新查询云端，提交、退回、重提、确认、接手依次保留，4 条交接事件均已读 |
| 移除成员 | 失权账号的两项收件箱调用均返回 42501，工作区不可读，页面清除旧记录 |

以上为真实云端、两个浏览器上下文和客户端 API 的联测。改派与权限隔离还通过了 PostgreSQL 和浏览器自动化测试。线上联测分阶段完成，首次订阅等待和一次休眠打断的测试均已复验。没有将测试构建提升为正式部署。

## Local verification

- [模型](../../../tests/unit/inbox-model.test.ts)、[收件箱页面](../../../tests/browser/inbox-page.browser.test.tsx)及[定位](../../../tests/browser/inbox-navigation.browser.test.tsx)覆盖跨来源去重、改派转回、归属变化、只读历史、批量快照与键盘焦点。提交与退回同毫秒时，用同版次中排除草稿后的事件序号区分，避免打开错误记录。
- [本地 Web](../../../tests/browser/inbox-local.browser.test.ts)与 [SQLite](../../../internal/railmark/inbox_test.go)覆盖持久化及空间隔离。Chrome 两个标签页各并发写入 20 条，重载后双方均有 40 条事件、40 条回执。未启用 Web Locks 的浏览器沿用本地工作区现有降级行为。
- PGlite 上的 `check`、`discussion`、`owner-reopen`、`independent-review`、`lifecycle-check`、`cloud-workflow-records`、`write-convergence` 共 7 组脚本通过。覆盖新旧评论接口、群回执、审核事务、交接重开、成员失权与重复迁移。
- [桌面设置与分发](../../../tests/browser/inbox-desktop.browser.test.tsx)使用模拟 WebView。Go 原生通知用例（`TestNotification*`）使用替身和可控时钟，7 组测试各重复 10 次通过。Windows x64 交叉编译通过。macOS 26.7 arm64 上以独立应用包启动隐藏的 MyGo 窗口，实际检测到系统通知支持，页面就绪、空队列同步和清理通过。
- 当前工作区运行 `npm run test:unit -- inbox-model` 和 `npm run test:browser -- inbox --maxWorkers=1`，12 项模型测试和 20 项浏览器测试通过。包含旧数据库缺少审核接口时继续查看评论、标读、接口恢复后保留读状态的回归用例。`npm run typecheck`、`git diff --check` 与 OpenSpec 严格校验通过。
- 仅合入本变更的独立副本在关闭云端配置时通过 `npm run build:web` 与 `npm run test:desktop-profile`。后者使用受控浏览器模拟 WebView，通过真实 Go 服务读取本地 SQLite，验证本人评论不提醒自己、重启重读、资料切换及缓存损坏后恢复。
- 在独立副本中使用同一份离线前端生成 macOS arm64 应用和 Windows x64 桌面程序。macOS 本地签名通过 `codesign --verify --deep --strict`，Windows 输出为 PE32+ x86-64 GUI 程序。两个 ZIP 均已通过完整性检查，保存在本机 `dist/inbox-qa/`。它们保留 Railmark 应用标识，可能打开已有资料，建议选用空白测试资料。两份构建均未配置云端连接。

## Regression checks

工作区还包含同时开发的开工预览和桌面目录调整。首次前端回归时，[开工预览用例](../../../tests/browser/kickoff-crew.browser.test.tsx)出现 `ResizeObserver` 警告。该用例单独复测通过，随后工作区复跑的前端 216 个文件、1,166 项测试全部通过，Windows Git 检查通过。未调整开工界面及其测试阈值。

目录调整期间的一轮 CI 在 `internal/desktop/workflow/capability.go` 遇到同名变量的编译错误。该变量修正后，单独复跑 `go test -timeout 25m ./...`，有测试的 32 个包全部通过。迁移后的桌面通知和本地收件箱定向测试、桌面资料重启测试与 Windows 编译均再次通过。重新生成的 Tracker 客户端与工作区文件一致。

单独基于 `db52563` 加入当前收件箱变更后，`npm run ci` 整体通过，包括前端 204 个文件的 1,101 项测试、Windows Git 检查与 22 个 Go 包。随后补充的旧版接口兼容测试包含在上述 20 项浏览器专项测试中。线上联测使用独立 QA 脚本。[仓库双账号脚本](../../../tests/postgres/supabase-team-flow.mjs)已添加同类断言并经语法检查，未使用生产管理密钥执行。

独立补丁 `dist/inbox-qa/Railmark-inbox-db52563.patch` 与测试包均以 `db52563` 为基线，不包含同期开发的其他功能和桌面目录迁移。补丁可在该基线通过 `git apply --check`。当前工作区已经包含这些修改，无需重复应用。

## Release checks

生产环境尚未应用这三份迁移。部署时先按顺序应用 [个人消息](../../../supabase/migrations/202612310001_personal_inbox.sql)、[协作记录](../../../supabase/migrations/202612310002_inbox_collab.sql)和[交接记录](../../../supabase/migrations/202612310003_inbox_handoff.sql)，再发布客户端。原评论接口仍然可用。需要回退时先关闭系统提醒，再回退客户端，保留历史记录。

仍需在安装包上验证真实权限弹窗、系统静默、最小化和隐藏、系统通知点击唤起、完全退出后重开，以及 Web 与原生桌面之间的通知次数和已读同步。没有代用户修改通知授权或系统专注模式。
