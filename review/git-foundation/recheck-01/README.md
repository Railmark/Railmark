# Railmark Git 第一阶段复审修复 01

复审基线 `1bad127`，本轮代码截至 `09aa89347127d26939524257245e56de811ecc24`。本地分支 `codex/git-delivery-foundation`，独立工作树 `$HOME/.codex/worktrees/git-delivery-foundation/Railmark`。仅本地提交。未修改 main 工作区、合并其他会话、推送到托管平台、建 PR、打标签、部署或发布。

[原选型](../selection.md) · [本轮变更清单](files.txt) · [提交记录](commits.txt) · [失败探针](before.txt) · [修复后独立复跑](after.txt) · [真实 Git 对象](native.txt) · [工程门禁](gates.txt) · [并行重叠](overlap.txt)

## 复审结果

使用 macOS arm64、Apple Git 2.50.1、Go 1.27.3、Node 24.18.0。沿用受控的 Git 命令执行环境、工作区锁、MyGo 生成器、SQLite 绑定和已有 UI。零新增依赖，无数据库迁移。Git 处理索引、路径、属性、身份、引用和提交，Railmark 限定用户确认的操作范围。

| 问题 | 核心提交 | 界面 | 独立复现与复核 |
|---|---|---|---|
| R1 暂存范围 | 7dfa177 | 沿用文件列表 | 单选 a/one 连带删除 a，IDE 独有对象 7abe9378 消失。现在拒绝，前后模式 100644 和完整对象 ID 一致，额外覆盖 100755 |
| R2 过滤器 | db53bd7、600ea35 | 8ab078f、f230ddd、5a4bf05 | 原来读到 sample binary body 原文提交，配置过滤器后又无法浏览。现在无写票据，HEAD、索引和原文不变，可读分支和历史。导入预览不执行过滤器 |
| R3 历史 SCP | 09f73ed | 757bbac | 原来自动选中百分号字面仓库。现在授权目录为空，确认后只登记指定目录 |
| R4 提交身份 | e477bea | 0ccb6a9 | 原预览 Railmark Test，实际 Other Author。现在分别显示作者和提交者，按 git show 核对两者 |
| R5 比较入口 | 9772623、09aa893 | fad5d77 | 原来远端记录较旧仍构造 main...review/a。现在两个入口均核对实际提交，点击时发现变化撤下链接 |
| R6 交接 | 本目录的提交 | — | 可用 `git log -1 -- review/git-foundation/recheck-01` 定位 |

### R1

[精确选择](../../../internal/gitops/index.go) 先通过 write-tree、read-tree 和 GIT_INDEX_FILE 在临时目录重建索引，用 ls-files --stage -z 验证模式、对象和路径，再按完全相同的字面 NUL 路径执行 add 或 restore。对原树运行 diff --cached --no-renames，要求差异路径与选择集合相等。真实写入前复核原票据、内容和整个索引。预演可以产生未引用的 Git 对象，不移动 HEAD，不先改真实暂存内容再回滚。

[路径替换测试](../../../internal/desktop/git/selection_test.go) 覆盖文件变目录、反向替换、混合多选、取消暂存、IDE 模式与内容以及复核回调期间外部暂存。[已有专项](../../../internal/desktop/git/index_test.go) 继续覆盖首次提交、部分暂存、删除、重命名、工作树和特殊路径。无法准确预演的目录替换交给受信任的 Git 客户端。

### R2

原实现以是否安装过滤器作为是否检查属性的依据。现在用 ls-files 枚举跟踪、未跟踪和 IDE 已暂存路径，交给 check-attr --stdin -z 分别检查工作区与 --cached。暂存属性有变化时额外用 --source=HEAD 复核原规则。缺少对应能力时拒绝写入。提交预览和执行也会检查。没有自动配置 LFS 或处理指针文件。

[过滤器用例](../../../internal/desktop/git/filters_test.go) 包含未配置、已配置、自定义、IDE 预暂存、新增、修改、删除属性。另用无害测试过滤器在临时仓库写标记，证实旧 CountDirty 会在导入预览调用 clean，新版返回未检查且不产生标记。[安全读取](../../../internal/gitops/inspect.go) 使用 symbolic-ref、rev-parse、for-each-ref 与不启用签名展示、外部 Diff 和文本转换的 log。ReviewGit 继续拒绝授权，界面另取带异常的只读快照，发布核查仍能看到异常。

### R3

旧版曾用 URL.pathname 保存 SCP 中文路径，历史字符串与新录入的字面百分号路径可能逐字相同。云端没有来源字段。保留 [原生 URL 与已有限定 SCP 处理](../../../lib/cloud/git-remote.ts)，不重写历史值、不批量解码。SSH URI 仍解码一次。对无法辨别的 SCP 转义外观，新增 [needsConfirmation](../../../lib/cloud/git-resolution.ts) 并保留原有 unmatched / stale 状态供既有统计使用。个人明确关闭时继续关闭。

核对界面同时展示候选目录与地址，即使字面相同也要二次确认。新录入的歧义地址首次绑定同样需要确认。确认结果只在原有本机资料、账号、团队、项目作用域保存，同时核对地址、目录、身份和路径。恢复自动匹配不会解除这项核对。旧资料标识不全的偏好仍需复核。未确认不会进入 configureGit 的授权集合。[存储回归](../../../tests/unit/git-scp-review.unit.test.ts) · [浏览器回归](../../../tests/browser/git-binding.browser.test.tsx)

### R4

[提交策略](../../../internal/gitops/commit.go) 使用与 commit 相同的受控环境和 user.useConfigOnly=true，通过 git var GIT_AUTHOR_IDENT、GIT_COMMITTER_IDENT 解析身份，仅去除时间尾部。两者与暂存树一起绑定到单次确认。执行前复核，执行后 git show 核实提交、父对象、树和两项身份。遇到不确定结果要求核对历史。[真实提交测试](../../../internal/desktop/git/identity_test.go) · [浅色预览](commit-light.png) · [深色窄窗口](commit-narrow-dark.png)

### R5

[原生比较查询](../../../internal/desktop/git/comparison.go) 通过已登记项目、目录、路径、工作区和 origin 地址核对仓库。需求入口另回读 SQLite 的分组、绑定与推送目标。项目入口限当前同名分支。使用 symbolic-ref、rev-parse 和 for-each-ref 验证本地源、HEAD 与目标跟踪引用对应同一提交。只接受标准 origin 映射，无跟踪记录、别名、历史歧义、检出不符、领先、落后、分叉、换远端或其他交付提交均隐藏入口。

[两处界面](../../../components/workspace/git/use-git-comparisons.ts) 复用同一查询和链接判断。查看以及点击时都仅读取本地证据，链接标明本机跟踪记录。远端在最后同步后发生的变化无法离线确认。不会自动拉取、推送或请求平台。[bare 回归](../../../internal/desktop/git/comparison_test.go) · [两个界面与点击前复查](../../../tests/browser/git-intent.browser.test.tsx)

## R6 门禁

[失败探针](before.txt) 记录基线失败和开发阶段按名称筛选的红灯用例，其中 skipped 是未被该轮名称过滤器选中的其他测试。最终完整运行和独立复跑无跳过。

| 命令组 | 实测 |
|---|---|
| generate、check:source、typecheck | 4 个客户端保持一致，源码最长 300 行，类型检查通过 |
| audit:windows-git | 4 项通过 |
| Git 单元与 Chromium 专项 | 12 文件 40 项、4 文件 13 项通过 |
| npm run ci | 73 文件 305 项通过，Go 和 Windows 边界检查通过。专项与全量有重叠 |
| build:web | 静态构建 4/4 |
| go test -count=1 ./... | 关闭缓存全套通过 |
| Go -race | 3 个包，20 个顶层用例通过，含原保护、分支操作与临时 worktree |
| Git 交付集成 | 1 项通过，临时 SQLite、原生 Git、bare 与前端发布判定 |
| 独立复跑 | 基线 Go 4 失败、TS 2 失败。修复后 Go 6/6、TS 3/3 通过，无跳过 |
| Windows amd64 | 3 份 PE32+ 测试程序交叉编译通过，未在 Windows 执行 |
| diff --check | 通过 |

原生流程一次实测将 `feature/退款` 的 `a5dec6e09d83e1fbbdd921d46cc329f5f715aa1e` 写入临时 bare 的 `refs/heads/review/退款`。两端 OID 一致，main 保持原提交。提交包含 ide.txt 和 review me.txt，未选中的 later.txt 最终仍为未跟踪。每次运行的临时提交时间不同，验收比对同一轮两端对象。浏览器使用模拟桌面桥接，实际 Git 写入通过隔离的 Go 测试验证。

### 复跑命令

在独立工作树根目录使用项目锁定的依赖。复审记录只读取临时仓库的对象和分支。无需连接在线 Git 服务或配置真实云端凭据。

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
go test -race -count=1 -v -run 'TestR[1245]|TestG[14]|TestGitGuard|TestGitDeliveryRoundTrip|TestGitCatalogWorktrees|TestPullRechecksScopeAfterFetch' ./internal/desktop/git ./internal/gitops ./internal/railmark
out=$(mktemp -d)
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$out/desktop.exe" ./internal/desktop/git
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$out/gitops.exe" ./internal/gitops
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$out/railmark.exe" ./internal/railmark
file "$out"/*.exe
git diff --check 1bad127..HEAD
```

### 复跑外部审查探针

独立材料与原始解析器保留在审查目录。这里只保存 [Go 探针强化差异](probe.patch)，将 LFS 的 Skip 换为拒绝断言，增加只读历史与过期跟踪记录断言。外部 TS 三项保持原样。基线失败记录来自 `git archive 1bad127` 的临时副本，复现基线时直接拷贝原探针，省略应用补丁。下面在新的临时目录复跑修复版。

```sh
set -e
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=''
audit=$HOME/.codex/visualizations/2026/12/16/01a27f58-4533-7280-ad1a-7c229f92f73e/Railmark-Git-review-1bad127
copy=$(mktemp -d)
git archive HEAD | tar -x -C "$copy"
ln -s "$PWD/node_modules" "$copy/node_modules"
cp "$audit/independent_test.go" "$copy/"
cp "$audit"/tests/unit/*.ts "$copy/tests/unit/"
cd "$copy"
patch -p0 < review/git-foundation/recheck-01/probe.patch
go test -count=1 -v -run '^TestIndependent' .
npm run test:unit -- independent.unit.test.ts
```

## 并行集成与边界

用 main 的共同基线 d42ffa5、本分支全部源码和 main 当前磁盘内容执行 git merge-file -p 只读预演。共 24 个重叠文件，15 个文件产生 30 处冲突。[逐项记录](overlap.txt) 首列为冲突数，0 只代表文本可合并。没有对 main 做检出、写入或暂存。

1. 先对照 Go 和生成接口，保留 Comparison、CommitPreview.committer 和写入复核。生成文件通过 npm run generate 更新。
2. 保留 UI 会话的组件布局和多语言资源，把现有文案迁入相应翻译。重点复核 git-panel-extra-actions、git-summary-dialog、cloud-local-bind-card、git-metadata 与导入预览。两个入口保留 useGitComparisons，禁用写入时仍能查看历史。保留新旧绑定核对、版本发布统计和作用域失效逻辑。
3. 合并由后续会话负责。整合后重跑上述门禁，额外检查双入口文案、窄屏与不同语言的操作可达性。

尚未验证 Windows 真机、真实多资料进程重启、双账号云端撤权、真实托管远端及并行 UI 整合。未做大型工作树压测，属性枚举和候选索引带来额外 I/O。真实索引由 Git 自身加锁，Railmark 复核与 Git 进程取得锁之间仍有极短的外部写入窗口，不提供跨客户端的原子事务。外部客户端持续操作时请先停止并发写入并重新核对。自定义 fetch 映射、不能安全验证的属性和有歧义的地址采用保守限制。
