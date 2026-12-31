# Railmark 本机 Git 绑定和发布检查复验

2026-12-17 · `codex/railmark-discussion` · [工程实施主报告](2026-12-17-discussion-implementation.md) · [门禁输出](git-stability/results.txt) · [代码文件清单](git-stability/files.txt)

**复验结论**　原始 4 项独立用例从 1 项通过变为 4 项通过。多副本须先选定，失效手动绑定保留原目录并停写。发布前逐条列出本地检查结果和缺口。进入独立验收前，仍需在真实桌面窗口与隔离的云账号之间验证会话切换。

## 基线和实施顺序

收到补充任务时，预览分支仍在 `46aa02f`。当前工作区已在 `da93869`，前阶段代码、K 和评论系统均已提交。仅存原有未跟踪的 `.impeccable/`、`GEMINI.md` 和 `docs/review/baseline.txt`。保留已完成的历史，在此基础上优先实现 Git 专项，再重放 K、A–J 和评论流程。没有重排提交、推送代码、接触生产库或发出邀请。Git 写入测试仅作用于自动创建的临时仓库、Worktree 和本地 bare remote。

| 提交 | 审查范围 |
|---|---|
| `8e2b6c7` | 地址规范化、凭据过滤、目录身份和原独立回归 |
| `2ae20d6` | 历史地址显示、协议区分、重导入和 PostgreSQL 验证 |
| `7ed09b6` | 六种绑定状态、索引与缓存、项目和 Git 面板、MyGo 操作复核 |
| `65447cc` | 逐项发布检查、模式隔离和浏览器流程 |
| `078255b` | 拉取后快进前再次核对、移动后重新绑定、操作后目录缓存失效 |
| `5737b9f` | 五轮独立采样及解析次数断言 |

最初从独立包复制原始 phase1-git.unit.test.ts 运行。非默认端口被抹去，两个副本选中了首个目录 11，手动目录 99 消失后也改指 11。手动选第二个副本原先已通过。保留原 4 项并补入边界场景，另在不带云配置的副本重新执行独立原文件。旧仓库测试曾要求企业路径 Team/Bridge 转成小写，现明确断言原大小写保留，并单独检查小写路径。GitHub 常用地址仍按不区分大小写匹配。

## 各项行为与证据

| 专项 | 实施及复验 |
|---|---|
| GIT-01 | [解析器](../../lib/cloud/git-remote.ts) 区分非默认端口及其协议，识别 HTTPS、HTTP、SSH、SCP，处理标准端口、尾斜杠、.git 和 GitHub 大小写。过滤 URL 凭据、查询参数、片段和本机路径。新建共享项目、历史映射、Web、桌面读取和比较链接均单独核对 |
| GIT-02 | [候选索引](../../lib/cloud/git-resolution.ts) 按远端收集全部有效目录，只有一个时才自动匹配。真实克隆与同仓库工作树的指纹互异。两个副本时不提供写操作，手动指定第二份后按该副本进入 Git |
| GIT-03 | 目录失效不回落。保留原路径、地址、登记身份和选择方式。移动或重新导入后可重新选择。主动停用自动匹配，或清除偏好恢复自动匹配，两种操作分开 |
| GIT-04 | [本机桥接](../../lib/cloud/local-git-bridge.ts) 的六态为未匹配、自动匹配、手动绑定、多候选待选择、绑定已失效、主动不绑定。偏好仅存于本机 WebView，键含环境、账号、团队、云项目和个人目录库。身份结合 SQLite 随机登记值、规范路径、设备与 inode、工作树 Git 目录、公共 Git 目录和脱敏远端。旧版仅有数字 ID 时要求重新选择 |
| GIT-05 | [MyGo 边界](../../internal/desktop/git/guard.go) 在检查时发出一次性凭证。写入前重新读取活动空间、绑定、实际目录、当前分支、HEAD、上游、本地及远程跟踪引用、配置、工作区状态和操作标记。切换、拉取、合并、创建、推送、暂存、恢复、中止、删除、同步都走受控入口。重复提交被拒绝。合并冲突后显式中止恢复原 HEAD。远端配置改变会中断旧请求 |
| GIT-06 | [发布检查](../../lib/release-check.ts) 分为未检查、检查失败、存在风险和检查通过。每条交付显示需求、项目、目录和原因。未配置基准、未绑定、明确不绑定、多副本或失效不能获通过。无本机能力时跳过 MyGo，云端只按已绑定目录核对，不把云端需求或版本编号交给 SQLite。沿用既有人工接受风险发布和 K 的重开规则 |
| GIT-07 | 每次目录采集建立索引和解析缓存。展示缓存最多 10 秒，操作后、明确修改偏好、切换身份时失效，重新检查、写入及发布检查会主动核验。批量同步共用一次目录清单，各目录由 Go 独立复核。500 个项目两轮同空间读取仅发出一次目录采集，切空间后重新采集 |
| GIT-08 | 在项目详情显示实际路径、远端和当前分支，交付行显示绑定状态，Git 面板显示操作目录、分支及所关联版本和需求。失败可仅重新读取本地状态，不自动重试写入 |
| GIT-09 | 下表给出临时仓库、存储、模式隔离和 UI 的复验入口。四项原始独立测试与项目 CI 有重叠，未累加 |

### 性能对照

50、200、500 个云项目各配相同数量的不同本地目录。倒序查找，五轮取中位数，毫秒。第一组从 `da93869` 取出旧地址解析函数并重放原有逐项查找。第二组用同一新解析器单独测查找方式的开销。两组对照均断言所有目标目录一致。

| 项目 / 目录 | 旧实现 → 新索引 | 相同新解析器，逐项查找 → 索引 | 规范化调用次数 |
|---|---|---|---|
| 50 | 0.492 → 0.096 ms | 1.337 → 0.072 ms | 1,325 → 50 |
| 200 | 5.531 → 0.258 ms | 19.775 → 0.254 ms | 20,300 → 200 |
| 500 | 34.301 → 0.613 ms | 120.224 → 0.706 ms | 125,750 → 500 |

计时含内存建索引和匹配，不含磁盘、Git 子进程、网络和 UI。首次读盘使用最多 4 个并发工作协程，每个有效目录检查根目录、远端及分支。未对 500 个真实磁盘仓库做冷启动测试。与 Go 竞态编译同时运行时，原单个基准用例 15 组采样曾超过 5 秒。保留五轮采样和原超时，按轮执行并新增旧算法解析次数断言，正式数字来自单独运行。

### 核对流程

1. 打开[多个副本的项目](git-stability/options-1440.png)，核对共同远端、两条绝对路径和当前分支。选择第二个目录并查看[手动绑定结果](git-stability/manual-1280.png)。当前分支为 feature/refund，需求分支为 main。
2. 在隔离夹具中移除第二个副本，点「重新检查」。[失效状态](git-stability/stale-390.png)仍有原路径，不能打开 Git 面板。选择[不绑定本机目录](git-stability/off-390.png)后，唯一副本也不会接管。点「恢复自动匹配」核对[唯一有效副本](git-stability/auto-320.png)。
3. [Git 面板](git-stability/panel-1280.png)中展开此目录的关联需求，核对目标版本。模拟一次失败，再点「重新核对本地状态」。验证写入口只调用一次。打开[部分仓库可用的发布检查](git-stability/partial-320.png)，一条显示本地检查通过，另一条仍为未检查。
4. Oil UI Pro 独立看图指出手动副本当前分支不够醒目，窄屏发布弹窗截图尚在入场。已把当前分支移到目录旁并标明需求分支，等待弹窗稳定后重新取证。Oil UX 按上述流程核对选择、失效、主动停用、恢复和重试。截图是正式组件的 Chrome 渲染，桌面服务和团队数据由测试夹具提供。

### 回归入口

| 场景 | 实测入口 |
|---|---|
| 1 地址和端口、2 多副本、3 指定第二份、4 手动绑定失效 | [原始四项及新增地址断言](../../tests/unit/phase1-git.unit.test.ts)、[真实仓库身份](../../internal/railmark/git_catalog_test.go) |
| 5 主动不绑定、6 移动重绑、7 账号及空间同号隔离 | [工作区与旧请求](../../tests/unit/git-bridge-guard.unit.test.ts)、[Chrome 操作](../../tests/browser/git-binding.browser.test.tsx) |
| 8 未提交改动、9 合并冲突与中止、11 重复操作和响应乱序 | [真实写入保护](../../internal/desktop/git/git_test.go)、[拉取后撤权](../../internal/gitops/guard_test.go)、[旧响应丢弃](../../tests/unit/git-bridge-guard.unit.test.ts) |
| 10 部分绑定、12 多 Worktree、重用同号目录 | [发布与重试](../../tests/browser/git-binding.browser.test.tsx)、[临时 bare 仓库、克隆和工作树](../../internal/railmark/git_catalog_test.go) |
| 性能、凭据与本机路径 | [匹配对照](../../tests/unit/git-resolution.unit.test.ts)、[目录缓存](../../tests/unit/git-bridge-cache.unit.test.ts)、[数据库写入](../../tests/postgres/git-remote.sql) |

## 迁移与未验环境

- SQLite 通过 [schema.sql](../../internal/store/sqlite/schema.sql) 增建 git_registrations，旧目录补登记值，删除目录时级联清理。Supabase 新增 [202612170007_project_remote.sql](../../supabase/migrations/202612170007_project_remote.sql)，清理既有标准网络 URL 的凭据及查询参数，限制后续写入。没有向云端同步本地绑定或绝对路径。
- 新的 MyGo 客户端和后端方法必须一起交付。旧版数字手动绑定不会自动激活。没有扩展自动提交、自动合并、自动推送、AI 编码或自动发布。
- 仍需真实桌面窗口与隔离 Supabase 双账号联调。真实认证、Realtime、撤权传播、真机输入法和托盘仍沿用主报告的未验状态。远端拉取和推送仅用本地临时仓库验证，没有连接真实企业 Git 服务。Git 检查读取本地跟踪记录，不能证明服务器上的分支从未变化。外部 Git 进程不受应用内互斥锁控制。

## 最终门禁

| 验证 | 结果 |
|---|---|
| npm run generate，npm run ci | 4 份绑定均为最新。47 个文件 203 项通过，类型检查和 300 行上限通过 |
| go test -count=1 ./...，定向 go test -race | 全量非缓存通过，桌面服务、gitops、railmark 三包定向竞态检查通过 |
| npm run build:web，git diff --check | 静态构建 4/4。工作树和本轮提交区间均通过空白检查 |
| PostgreSQL | 5 套 PGlite 脚本分别重放 20 份迁移。校验凭据过滤、拒收本地路径、K、评论和签署 |
| 归档独立回放 | 原 Git 4/4、A–J 浏览器 17/17、2 个 Go 场景及两套数据库脚本通过。此前的 PressResponder 警告仍见于独立表单夹具 |
| 完整应用 | Chrome 双标签切队、新建空间离开保护、讨论到正式决定和 4 个视口均通过。评论证据保持原阶段版本 |

除主报告的复跑步骤外，以下命令用于专项。Git 操作测试自行创建临时目录，使用本机 Git 和 Chrome，无需提供业务仓库。

```sh
npm run test:unit -- phase1-git local-git-bridge git-bridge git-resolution --reporter=verbose
npm run test:browser -- git-binding owner-reopen
go test -race -count=1 -run 'TestGitGuard|TestGitCatalogWorktrees|TestPullRechecksScopeAfterFetch|TestOperateGitBranch|TestStashPushListAndPop' ./internal/desktop/git ./internal/railmark ./internal/gitops
git diff --check da93869..HEAD
```
