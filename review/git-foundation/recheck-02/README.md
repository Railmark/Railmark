# Railmark Git 第一阶段第三轮复审交接

本地分支 `codex/git-delivery-foundation`，原工作树 `$HOME/.codex/worktrees/git-delivery-foundation/Railmark`。审查基线 `e2f1e8f`，最终业务与测试提交 `f089ec30dee410e153b3885db42bab18af405408`。F 仅封存证据。可运行 `git log -1 --format=%H -- review/git-foundation/recheck-02` 读取包含此报告的最终提交 SHA，复审时也可用该值另建隔离副本。

[提交](commits.txt) · [本轮 33 个变更文件](files.txt) · [修复前](before.txt) · [修复后](after.txt) · [原生 Git](native.txt) · [全部门禁](gates.txt) · [UI 冲突预演](overlap.txt) · [二次确认截图](address-review.png)

## 七项独立失败逐项复跑

对 e2f1e8f 和本轮代码分别 git archive 到临时目录。第二轮审查目录中的 followup_test.go、independent_test.go 及配套 TS、浏览器文件均原样复制，没有编辑原件。第一轮沿用第二轮审查人提供的加强断言版 Go 探针。实云配置为空，仓库写入使用临时目录、独立测试身份和本地 bare。浏览器里的团队与 MyGo 调用使用测试替身，未向实际托管站点发送请求。

| 任务与用例 | 基线 | 修复后 |
|---|---|---|
| A 单元，HTTPS 中文与字面 SCP | 选到编码字面路径 | 目录 1，中文路径 |
| A Chromium，桥接登记 | configureGit 收到 2 / repo1 | 只收到 1 / repo0 |
| B TestRecheckTargetAttributes | 检出 assets 并把 original 转成 ORIGINAL | 进入 switch 前拒绝，仍在 main，无新增工作区文件 |
| C Chromium，off 之后重新选择 | 首次点击便变为 manual 并登记目录 2 | 首次点击仍是 off，授权为空 |
| D 单元，完整合入引用 | 比较路径包含 refs/remotes/origin/main | 路径为 compare/main...review/a |
| D 单元，GitLab SCP 百分号 | 解码一次后指向中文项目 | HTTP 路径以 %25E9 开始，解码一次后仍为字面 %E9 |
| E TestRecheckIntentToAdd | 暂存 wanted 报错，要求刷新 | draft 保持意向添加，wanted 独立暂存 |

第二轮 2 个 Go、3 个单元、2 个 Chromium 探针全部通过。第一轮 6 个 Go 和 3 个单元全部通过，无跳过。重复的详细输出用于记录参数，未重复计数。

## A 仓库地址与目录授权

7d8bc8e。旧逻辑把 HTTP 的编码展示路径与 SSH 的传输路径直接比较。[统一解析](../../../lib/cloud/git-remote.ts) 沿用 URL API 和已有 SCP 入口。持久化与展示仍使用脱敏网络地址。身份比较使用分段后的路径，URI 每段解码一次，SCP 原样保留。编码分隔符无法确定边界时不自动匹配。GitHub 保留既有大小写兼容，企业路径区分大小写、端口、相对和绝对路径。历史 SCP 歧义继续要求确认，无数据库迁移。网页路径由解析出的段逐段编码。

[矩阵](../../../tests/unit/git-protocol.unit.test.ts) 直接检查 configureGit 的目录与身份，包括单候选、两种拼写共存、双重编码、同远端多副本、显式绑定、关闭和端口。账号、团队与资料切换另见 [偏好测试](../../../tests/unit/git-scp-review.unit.test.ts)。

## B 写入前检查目标树

5bccdbd。原来只检查当前索引和工作区，切换后才看到新属性。[集中检查](../../../internal/gitops/incoming.go) 通过 Git 解析提交，用 [ls-tree](https://git-scm.com/docs/git-ls-tree) 和 [ls-files](https://git-scm.com/docs/git-ls-files) 的 NUL 输出建立路径集合，再让 [check-attr](https://git-scm.com/docs/git-check-attr) 分别核对当前工作区、索引及各来源树的 filter。没有实现属性规则解析。拒绝时不先执行危险操作。继续使用原写入锁、票据与仓库核验。相关 hooks 或自定义合并驱动无法安全执行时转交外部客户端。

| 操作 | 工作区与核对对象 |
|---|---|
| 本地切换、远程跟踪检出 | 改写工作区。核对实际 refs/heads 或 refs/remotes 提交，执行前再解析同一引用。保留原生分支与跟踪设置 |
| 创建并切换、create-at | 改写工作区。解析实际合入起点、指定引用或 HEAD，传入已核对的 OID。只创建分支不检出时不写工作区 |
| merge | 改写工作区。核对两端与唯一合并基点，分叉且属性文件不同、基点不唯一或配置外部驱动时保守拒绝。交给原生 merge 使用已核对的来源 OID |
| pull | 先 fetch 再核对实际跟踪目标，只允许原生快进。拒绝时允许 fetch 已更新本机跟踪引用，不移动当前 HEAD、索引和工作区 |
| stash push、pop | 储藏可能恢复 HEAD。弹出另核对 stash、基点、索引父对象和可选未跟踪文件树，交叉检查各来源的路径和属性 |
| abort | 普通 merge 检查 HEAD、ORIG_HEAD 和自动储藏。涉及自动储藏或无法确定恢复链的 rebase、cherry-pick、revert 中止交给外部客户端 |
| 冲突预演 | 不更改工作区。merge-tree 前核查输入，禁用不可确认的外部驱动，仍保留历史和分支读取 |

[真实 Git 测试](../../../internal/desktop/git/tree_guard_test.go) 在临时仓库用无害过滤器生成标记并转换大小写。10 个场景检查标记未出现、HEAD、分支、索引模式及对象、文件原文、状态和储藏列表，包含目标移动与拉取后核验。正常分支、合并冲突及中止、储藏和工作树另由原回归覆盖。

## C 明确不绑定与二次确认

694c6ce、ba804cb。原来的 off 分支提前返回，丢失地址歧义。现在偏好与确认需求独立。本机桥接把确认绑定到项目、作用域、目录、地址及身份，使用一次后失效，落盘前重新读取目录。取消、切换团队或资料、目录被替换和恢复自动匹配都无法借用旧确认。[浏览器用例](../../../tests/browser/git-binding-confirm.browser.test.tsx) 验证取消、重选、团队切换、目录变化、确认和重新读取。[截图](address-review.png) 中仍保留“已选择不绑定”。

## D 比较链接

8ad0257、ff47c5c。原来网页链接重复解析远端并直接拼接 SCP 路径，分支处理也遗漏完整跟踪引用。现在 [链接生成](../../../lib/git-remote-links.ts) 与 A 共用地址解析，按命名空间只转换一次合入分支，保留异名发布目标。未知平台、无法确定网页端口的非默认 SSH 和编码分隔符不生成链接。SQLite 在回读交付时一并返回合入分支。[两个入口](../../../components/workspace/git/use-git-comparisons.ts) 仍验证对象及登记仓库并在点击时复查。远端证据仅来自本机跟踪引用。

[URL 测试](../../../tests/unit/git-compare-links.unit.test.ts) 覆盖 GitHub、Gitee、GitLab 子组与企业端口。真实 SQLite 测试保持提交不变，将 main 改为 release/v2，比较查询读到新目标。[两处点击测试](../../../tests/browser/git-intent.browser.test.tsx) 验证旧入口不会再打开。

## E 意向添加与特殊标志

f089ec3。write-tree 只描述可提交内容，因此 read-tree 不能恢复意向添加和独立索引标志。[原生索引适配](../../../internal/gitops/index_flags.go) 用 [git diff](https://git-scm.com/docs/git-diff) 的意向可见模式将实际索引与 write-tree 结果比较，用 add -N 在临时索引恢复占位。ls-files -v 读取标志，交由 [update-index](https://git-scm.com/docs/git-update-index) 恢复 assume-unchanged 和 skip-worktree。随后复核完整索引路径、模式、对象、标志及意向差异，保留原有父子路径保护和最终核验。预览与提交忽略未选占位，不直接访问索引二进制。

[专项测试](../../../internal/desktop/git/special_index_test.go) 通过暂存、取消暂存、重选、核对提交树和再次明确选择 draft 检查意向状态。覆盖首次提交、linked worktree 和隐藏标志，原有部分暂存、目录替换和外部修改测试继续运行。稀疏检出只限制暂存区变更与本地提交，提示使用受信任客户端。

## F 全量结果与复跑

环境为 macOS arm64、Apple Git 2.50.1、Go 1.27.3、Node 24.18.0。无新依赖和数据库迁移。没有修改用户全局配置，没有向托管远端推送或执行集成、发布、部署。

| 检查 | 结果 |
|---|---|
| MyGo 生成、源码长度和类型 | 通过，最长 300 行 |
| Windows 边界 | 4 项通过 |
| Git 单元、Chromium 专项 | 43 项和 16 项通过 |
| npm run ci | 首次 308 项通过、3 项 Diff 浏览器测试失败。错开独立副本后原命令重跑，76 文件 311 项及 Go 套件通过 |
| Web 静态构建 | 4/4 |
| Go 全量不使用缓存 | 通过 |
| Go 竞态检查 | 30 个顶层用例通过，包含两轮正式回归、分支与写入保护 |
| SQLite、本地 bare、发布核查 | 1 项集成通过，提交 d07b90b10463fc9a834c027d0256a62885b84f0c 与临时远端 review/退款 一致。later.txt 保留，临时 main 未改变 |
| Windows x64 | 三个测试程序交叉编译通过，未运行 Windows 实机 |
| git diff --check | 通过 |

首次全量 CI 与临时副本同时运行 Vitest 浏览器测试，两边通过同一依赖目录使用 Vite 缓存。Diff 组件出现 Invalid hook call，堆栈中 React 路径来自不同的相对根。错开后未改产品、依赖、测试输入和断言，整套通过。共享缓存干扰为推测原因。保留首次错误与重跑结果，不将专项和全套重复加总。

在独立工作树根目录执行，使用现有锁定依赖。与其他复审副本分时运行浏览器，或为每个副本独立安装依赖。

```sh
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=''
npm run generate
npm run check:source
npm run typecheck
npm run audit:windows-git
npm run test:unit -- git ssh-boundary windows-remotes
npm run test:browser -- git-binding project-git git-intent git-index
npm run ci
npm run build:web
go test -count=1 ./...
node_modules/.bin/vitest run --config tests/git-flow/vitest.config.ts
go test -race -count=1 -v -run 'TestRound3|TestR[1245]|TestG[14]|TestGitGuard|TestGitDeliveryRoundTrip|TestGitCatalogWorktrees|TestPullRechecksScopeAfterFetch|Test.*Branch|TestStash|TestGitExtra' ./internal/desktop/git ./internal/gitops ./internal/railmark
out=$(mktemp -d)
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$out/desktop.exe" ./internal/desktop/git
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$out/gitops.exe" ./internal/gitops
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$out/railmark.exe" ./internal/railmark
file "$out"/*.exe
git diff --check e2f1e8f..HEAD
```

独立探针在另一个临时副本串行复跑。复现原 7 项失败时将 HEAD 换为 e2f1e8f，只执行名字包含 Recheck 或 recheck2 的命令。测试文件不写回工作树。

```sh
set -e
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=''
audit=$HOME/.codex/visualizations/2026/12/16/01a27f58-4533-7280-ad1a-7c229f92f73e/Railmark-Git-review-e2f1e8f
copy=$(mktemp -d)
git archive HEAD | tar -x -C "$copy"
ln -s "$PWD/node_modules" "$copy/node_modules"
cp "$audit"/{independent_test,followup_test}.go "$copy/"
cp "$audit"/tests/unit/*.ts "$copy/tests/unit/"
cp "$audit"/tests/browser/*.tsx "$copy/tests/browser/"
cd "$copy"
go test -count=1 -v -run '^TestIndependent' .
npm run test:unit -- independent.unit.test.ts
go test -count=1 -v -run '^TestRecheck' .
npm run test:unit -- recheck2.unit.test.ts --reporter=verbose
npm run test:browser -- recheck2.browser.test.tsx --reporter=verbose
```

## 是否可合并

本分支达到提交独立复审的功能条件。**暂缓直接合并**。以 d42ffa5 为共同基线，按开发分支完整源码和 main 当前磁盘内容运行 git merge-file -p，只读比对出现 25 个重叠文件，15 个文件共 32 处文本冲突。未切换、暂存或改写 main 文件。[清单](overlap.txt) 首列是逐文件冲突数，0 仍需检查语义。

集成建议如下。

1. 先保留原生目标树检查、索引保护和 SQLite 授权回读。生成客户端用 npm run generate，确保 LocalComparison.base 存在。
2. 按 UI 会话的布局与国际化规范接回双入口。重点逐段核对 cloud-local-bind-card 的两步确认和 git-panel-extra-actions 的比较链接及写入确认。保留签发、消费、取消与失效路径。新增中文提示沿用当前分支既有写法，整合时迁入翻译资源。
3. 核对地址身份、发布统计和绑定目录授权，重跑两轮探针、浏览器和真实 Git 测试。等独立复审和冲突解决后再决定集成。

限制与待验项包括 Windows 实机、真实多账号撤权、真实平台网络、并行 UI 及多语言整合。没有大型仓库性能数据。原生 Git 需支持 check-attr --source 和意向可见性选项，不支持或无法确定时保守拒绝相关操作。暂不在应用内处理不确定的中止恢复链、外部驱动或稀疏检出的暂存与提交。进程内写入串行，OID 能固定的操作使用已核对对象。按名称执行的切换、跟踪和储藏操作在检查结束与 Git 获取锁之间仍有外部修改窗口。离线跟踪引用不代表服务器实时状态。
