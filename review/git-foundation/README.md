# Railmark Git 第一阶段独立复审入口

本地分支 `codex/git-delivery-foundation`。应用代码和自动化验收截至 `e77b32d`。起点为远端 main 的 `d42ffa5`，已包含从审查基线 `53e1977` 后合入的项目 Git 工作区和主题更新。原工作树中的文件仅只读核对，没有合并 main、推送分支、发版、部署或写入任何托管仓库。

[技术选型](selection.md) · [依赖维护信息与合成 SSH 传输](baseline.txt) · [修改文件](files.txt) · [并行重叠文件](parallel.txt) · [测试证据](results.txt)

## 审查顺序与提交

| 卡片 | 核心逻辑 | 界面接线 | 验收重点 |
|---|---|---|---|
| G0 | 2522932 | — | 按实际主线与安装版本确定复用方案。没有新增运行时依赖 |
| G1 | e254e1c | 658fbb7 | 需求入口由 SQLite 回读指定分组的绑定。项目入口只推实际检出分支。单次确认包含来源、工作区、仓库、目标和准确提交 |
| G2 | 31f891d | 58c6dba | SCP 与 URI 的传输语义、桌面资料作用域，旧偏好要求重新核对 |
| G3 | 42f3d02 | 63353a7 | 发布与版本汇总共用 checkRelease，检查失败按目录和原因合并，保留每条明细 |
| G4 | 1845130 | 3c91f53 | 文件选择、Git 原生索引、暂存区 Diff 和整个暂存区的本地提交 |
| G5 | e77b32d | 2d34b8e | 真实 bare 流程、云端同号拒写、版本页刷新、窄屏与失败恢复 |

每组 UI 提交独立于服务改动。复审可使用 `git diff d42ffa5..e77b32d`，按提交看差异时请同时核对调用方和服务端，不单独上线中间提交。当前工作树已绑定实施会话，交叉核对时可从该分支另建只读副本。

## 复现、修复和安全边界

### G1 推送与比较链接

在临时仓库新建 feature/a，切到 feature/b 并提交。旧的通用票据三次都能写远端，分别写入 feature/a、origin/feature/a、feature/b。Chrome 中也复现了需求绑定不符仍发起 applyGit。修复后普通票据无法直接推送，替换目标、重放、切工作区、检出/HEAD 变化或改派需求后拒绝。拒绝用例对比 bare 的实际引用。测试没有触碰开发者真实远端。

- [业务确认](../../internal/desktop/git/push.go) 与 [交付回读](../../internal/railmark/git_delivery_context.go) 以资料、空间、项目、目录、需求、分组、修订、实际分支和提交建立授权。项目预览只允许同名。需求冻结、取消、缺失或未绑定不可用。云端缺少可复核的服务端授权，桌面保留只读，禁用本次推送、暂存和提交，绝不查询同号本地需求。
- [实际推送](../../internal/gitops/push.go) 由原生 Git 校验引用，使用已确认的对象 ID 和单个完整目标。保留唯一 origin、推送地址、镜像、工作区、冲突和上游检查。没有 -u，不写跟踪设置，不自动带标签、强推或重试。签名推送或 pre-push hook 交给外部客户端。
- 留空使用同名，普通 feature/a 和 refs/heads/feature/a 均指向 feature/a，refs/remotes/origin/feature/a 解释为 origin 上的 feature/a。历史 origin/feature/a 必须选跟踪引用或保留字面分支名。新编辑器提供完整引用选择。其他远端的完整引用、删除、通配和强制语义拒绝。无法确认远程跟踪引用时隐藏比较链接。已确认异名时按远端分支生成链接。合入目标、当前上游和推送目标独立。
- [Go 失败与真实引用检查](../../internal/desktop/git/push_test.go) · [浏览器入口](../../tests/browser/git-intent.browser.test.tsx) · [比较分支](../../tests/unit/git-push.unit.test.ts) · [窄屏推送预览](push-narrow.png)

### G2 仓库绑定与资料

通过一次性的本地 GIT_SSH 参数记录程序和 git ls-remote 核对传输，没有实际连接服务器。原始中文 SCP 绝对路径与百分号字面路径在旧键中相同，但合成传输表明二者不同。现保留 SCP 原字面，SSH URI 仅解码一次。绝对中文与等价 URI 匹配，SCP 字面 %E9… 仅与 %25E9… 形式的 URI 匹配，登录相对路径另算。旧测试里将中文 SCP 强制改成 percent 字面的期望与实测传输相反，现改成分别断言两条精确字符串、持久化回读和不能互相绑定。没有批量修改旧数据，旧地址已丢失的意图必须人工核对。

旧偏好未区分同一云账号的多份本机资料。v3 键增加 MyGo 返回的个人空间 UUID，旧 v1/v2 绑定不授予权限。资料变动使缓存及旧票据失效。原生应用当前每个进程只允许一个资料，A → B → A 使用模拟资料启动接口。真实跨进程重启仍待验证。[身份作用域](../../lib/cloud/local-git-bridge.ts) · [跨资料断言](../../tests/unit/git-profile.unit.test.ts)

### G3 发布核查

原用例分别出现同目录同原因两条失败、未提交项目指标缺失和五条交付算五个项目。现在是一次失败且保留两条明细、一个有改动项目、两个未合入项目且保留五条未合入。已取消需求剔除，子任务归入父项筛选。只有工作区改动时不重复计其他异常，独立失败和上游风险保留。检查中切换团队会丢弃结果。未核实分支、失效绑定、缺少本机能力不会显示通过。按本机已有引用比较，时间标签显示同步情况，可人工接受风险。不推定 PR、CI、部署结果。

使用 [#1](https://github.com/Railmark/Railmark/pull/1)、[#2](https://github.com/Railmark/Railmark/pull/2)、[#3](https://github.com/Railmark/Railmark/pull/3) 的业务场景，在新接口实现，未直接套用旧补丁。[分类与汇总](../../lib/release-check.ts) · [去重测试](../../tests/unit/git-release-facts.unit.test.ts) · [版本页](../../components/workspace/version/version-view.tsx)

### G4 暂存、提交与恢复

旧服务没有 StagePaths、PrepareCommit，两个入口都找不到文件暂存控件。现在可单文件或多选，默认不选择，取消暂存保留工作区原文。Stash 文案使用“储藏”。重命名按 Git --no-renames 的删除和新增两条路径展示，需同时选择两端。初始分支没有 HEAD 时，由 git mktree 生成原生空树作为 git restore --staged 的来源。所有索引操作使用 --literal-pathspecs 与 NUL 分隔输入，拒绝目录、无效路径、重复和不属于当前文件列表的输入。

提交前列出所有已暂存文件，包括 IDE 的暂存项。git write-tree 核实暂存树，git read-tree 在独立临时索引重建已确认的树，git commit 使用该索引。提交后核对实际 HEAD、父提交和树，回读剩余文件。临时索引由 Git 创建，未手工解析或修改 .git。命令失败保留输入并要求重新核对，不自动再提交。已核对后再次变化的索引、同大小同时间戳内容替换、冲突和并发写入均被拒绝。原切分支、合并和推送保护继续有效。

要求本地 Git 身份已配置。检测到签名要求、相关 hooks、外部过滤器或 LFS 时按能力拒绝操作，交受信任的外部客户端。后台不替用户配置全局身份。工作区并发保护覆盖 Railmark 进程。其他 IDE 与外部 Git 可独立运行，遇到中断先核对实际历史。大工作树的内容指纹计算会产生额外读取，尚未做大型二进制仓库压测。

[写入与互斥](../../internal/desktop/git/write.go) · [索引授权](../../internal/desktop/git/index.go) · [精确文件范围](../../internal/gitops/index.go) · [提交树](../../internal/gitops/commit.go) · [原生测试](../../internal/desktop/git/index_test.go) · [键盘、双份 Diff 与失败重试](../../tests/browser/git-index.browser.test.tsx)

### G5 真实链路与并行交接

[原生流程](../../internal/desktop/git/roundtrip_test.go) 创建临时个人资料、SQLite 交付、本机仓库与 bare origin。IDE 已暂存 ide.txt，选择 review me.txt，核对并提交两份。later.txt 保持未跟踪，首次推送被保护拒绝。显式储藏后重新预览并确认推送，核实 bare 所有引用和 OID，再恢复 later.txt。[集成用例](../../tests/git-flow/delivery.integration.ts) 将 Go 实测快照及比较结果送入前端真实发布判定。桥接使用脱敏 JSON，原生窗口点击与远端写入分别验证。结果应为一个未合入项目、一个有未提交改动的项目、需要人工确认。

[项目工作区与双份差异](project-diff-light.png) · [需求入口和键盘操作](delivery-dark.png) · [本地提交](commit-light.png) · [窄屏长分支](commit-narrow-dark.png) · [失效后保留输入](commit-failure.png)

并行 UI 开发期间，主目录继续变化。重叠文件见 [parallel.txt](parallel.txt)，仅供集成时定位，未将并行源码纳入本分支。

- 项目入口沿用 ProjectGit → GitPanelContent 的 projectId、directoryId、path 与 name。需求入口额外保留 requirementId、delivery 的 group、branch、pushTarget。不要把浏览提交时选中的引用当作检出来源。
- 两处共用 useGitPanel、GitReviewContext、GitIndexProvider 和 GitWorktreeFileList。保持现有 Diff 与 worktree 标签页。任何变更后须重新签发原生票据，刷新 Git 及该目录相关的版本指标。若 UI 改用独立路由，保留切换目录时按项目、路径、绑定身份重建上下文的行为。
- 未验证并行会话尚未提交的界面与本分支合并效果。后续平台层可按授权供应商读取 PR、流水线、部署凭据。Bot 不能自动获取用户的写入确认。

## 最终门禁与未验边界

| 验证 | 结果 |
|---|---|
| 生成与构建 | MyGo 四项生成结果一致。Next.js 静态构建 4/4，源码最长 300 行，类型检查通过 |
| npm run ci | 72 个文件的 298 项测试通过。单独的 Windows 边界检查 4 项通过。另行关闭 Go 测试缓存后全套通过 |
| Git 专项 | 11 个文件 37 项单元和 4 个文件 9 项 Chromium 交互通过。与 CI 有重叠，未重复计数 |
| 原生 Git | macOS，Apple Git 2.50.1。25 项 Go 顶层专项通过。桌面服务、gitops 和 railmark 的专项竞态检测通过 |
| 集成 | 临时 SQLite、原生 Git、本地 bare 和发布判定联测通过。该用例独立于默认 CI |
| Windows | 桌面服务、gitops 和 railmark 的测试程序交叉编译为 Windows x64 PE32+。没有执行 Git for Windows 或原生 Windows 窗口 |

本次集成运行将 `feature/退款` 的提交 `9eab90902b97cd20adc06b36b67154943ab27ada` 写入临时 bare 的 `refs/heads/review/退款`。远端该引用与本地提交逐字一致，main 保持初始提交，未创建其他分支。提交没有改变上游设置，Git 默认推送目标仍待核对。发布核查另记录了恢复的 later.txt 和一个尚未合入 main 的提交。每次复跑会创建全新的临时仓库，提交 ID 可以不同。

[测试证据](results.txt) 的 red 分段是实施前按场景筛选的失败记录，后续分段是实施后通过结果。Chromium 用模拟团队和桌面桥接检查 1280 × 720、840 × 590 和 390 × 844 三种视口，包括浅色、深色、键盘、失败重试与长分支。原生 Git 测试独立验证实际文件、索引和引用。仍需在真实桌面窗口复核跨资料重启、Windows 路径和 Git 版本差异、并行新版 UI 集成。真实云端双账号撤权与托管平台网络写入未测。

## 复跑

在独立工作树根目录安装锁定依赖。真实 Git 写入用例自动创建临时仓库及独立身份。Windows 交叉编译可用 GOOS=windows、GOARCH=amd64、CGO_ENABLED=0 分别执行 go test -c，输出到仓库外。

```sh
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=''
npm run generate
npm run ci
go test -count=1 ./...
go test -race -count=1 -run 'TestG1|TestG4|TestGitGuard|TestGitDeliveryRoundTrip|TestGitCatalogWorktrees|TestPullRechecksScopeAfterFetch' ./internal/desktop/git ./internal/gitops ./internal/railmark
npm run build:web
npm run test:unit -- git ssh-boundary windows-remotes
npm run test:browser -- git-binding project-git git-intent git-index
go test -count=1 -v -run 'TestG[14]|TestGit|Test.*Branch|Test.*Worktree|Test.*Stash|Test.*Remote|TestPull' ./internal/desktop/git ./internal/gitops ./internal/railmark
node_modules/.bin/vitest run --config tests/git-flow/vitest.config.ts
git diff --check d42ffa5..HEAD
```
