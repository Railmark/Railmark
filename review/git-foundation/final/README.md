# Railmark Git 第一阶段冻结交接

**G7、G8 两项 P2 已修复，分支可交独立最终审查和隔离集成。** 主工作区的 UI 改动仍有文本冲突，需在集成分支解决后复验。

代码工作树为 `$HOME/.codex/worktrees/git-delivery-foundation/Railmark`，分支为 `codex/git-delivery-foundation`。审查基线是 `1b8c971`，最后一笔功能提交是 `22fef847e9aaf1a98a98fb48019c2aaa59fd5a50`。G9 的交接提交是冻结点，可通过 `git log -1 --format=%H -- review/git-foundation/final` 取得其完整 SHA。

[提交清单](commits.txt) · [本轮 19 个变更文件](files.txt) · [修复前](before.txt) · [独立复跑](after.txt) · [原生 Git 证据](native.txt) · [工程门禁](gates.txt) · [UI 集成说明](integration-notes.md)

## G7 已绑定的歧义 SCP 路径可以改选副本

已确认的目录 A 具备有效绑定，所以项目状态不再带 `needsConfirmation`。目录 B 地址相同，界面第一次点击就尝试保存，桥接因没有 B 的确认票据拒绝。原独立测试登记仍为目录 1 / `copy1`。

两端现在通过 `bindingReviewReason` 判断新候选是否需要确认。历史百分号地址仍逐目录确认。确认票据绑定项目、作用域、目录 ID、身份、路径及远端，桥接保存前重新读取目录并消费票据。UI 替换候选、取消、刷新、关闭和作用域变化会清除确认。选择或取消时目录 A 保持登记，确认后桥接只登记新目录。普通同远端副本仍可通过一次选择完成。同批 Chromium 测试覆盖 A → B → C、取消、确认、重载、票据重放、目录变化、团队与身份切换，以及此前关闭后重新绑定的行为。[Chromium 回归](../../../tests/browser/git-binding-copies.browser.test.tsx) · [切换副本截图](switch-checkout.png)

## G8 中止入口遵从本机 Git 能力

旧界面从 `inProgressOp` 推断任何冲突都可中止。原独立 Chromium 用例打开了“确认中止拣选”，原生 Go 对照则安全拒绝，HEAD、索引及冲突原文一致。

生成的 MyGo 快照现在由后端返回 `abortAllowed` 与 `abortIssue`。项目 Git 工作区与需求 Git 面板共用快照和票据。普通 Merge 通过现有恢复检查才提供中止确认。Merge 的自动储藏、未知恢复来源以及 Rebase、Cherry-pick、Revert 均引导使用受信任的外部 Git 客户端，保留历史和分支读取。执行时后端继续核对票据、仓库和恢复引用，并在锁内重新运行同一项原生预检。相关恢复引用进入票据指纹，发生变化后旧确认失效。实现仍调用 Git 原生命令。 [Git merge 文档](https://git-scm.com/docs/git-merge) · [无中止入口截图](abort-unavailable.png)

真实临时仓库验证普通 Merge 成功中止。拒绝用例复核 HEAD、当前分支、索引对象及模式、工作区原文、冲突状态、储藏列表和自动储藏引用，均保持一致。另核对冲突内容及 `ORIG_HEAD` 在确认发出后单独变化的情形。Chromium 分别操作两个入口，检查只读历史、可用中止、受限提示及旧票据拒绝后的重新读取。 [Go 回归](../../../internal/desktop/git/abort_test.go) · [Chromium 回归](../../../tests/browser/git-intent-abort.browser.test.tsx)

## 三轮独立复跑

将原件临时复制到从分支导出的副本，原件和断言保持原样。前两轮使用第二轮审查资料中的 16 项，第三轮两项 Chromium 和一项 Go 对照共 3 项。最终 19 项均通过，无跳过。

| 审查轮次 | Go | TypeScript | Chromium |
|---|---:|---:|---:|
| 第一轮 | 6 | 3 | — |
| 第二轮 | 2 | 3 | 2 |
| 第三轮 | 1 | — | 2 |

第三轮的两个界面用例在基线分别复现缺少副本确认和错误暴露拣选中止。修复后，副本确认出现且登记身份切换为 `copy2`，拣选没有可执行入口，原生拒绝仍保持。见 [基线与复跑](after.txt)。

## 门禁

| 检查 | 结果 |
|---|---|
| 生成、源码长度和类型检查 | 通过，最长 300 行 |
| Windows Git 边界 | 4 项通过 |
| Git 专项 | 43 项单测、31 项 Chromium 通过 |
| 完整 CI | 326 项前端和全量 Go 通过 |
| Go 无缓存全量 | 通过 |
| Go race | 31 个顶层用例通过 |
| 本地交付和 bare 集成 | 1 项通过，实际提交见 native.txt |
| Web 静态构建 | 4/4 |
| Windows x64 交叉编译 | 3 个 Go 测试程序通过 |
| git diff --check | 通过 |

本轮环境为 macOS arm64、Apple Git 2.50.1、Go 1.27.3 和 Node 24.18.0。实际 Git 写入使用隔离临时仓库和 bare 远端，浏览器使用现有 MyGo 测试替身，真实 Supabase 变量为空。完整 CI 与独立副本的浏览器测试串行运行，避免前一轮出现的共享 Vite 缓存干扰。 [门禁日志](gates.txt)

## 第一阶段交付范围

- 交付、项目及工作区身份核验。本机仓库目录匹配、多副本、手动与自动偏好、明确不绑定、历史 SCP 核对，以及账号、团队和桌面资料隔离。
- 分支与提交浏览、Diff、受保护的检出和拉取、合并与冲突预演、储藏恢复、普通 Merge 中止。对目标树过滤器、外部 hooks 和不确定的恢复路径保留防护。
- 逐文件暂存与取消暂存、意向添加保留、暂存树预览和本地提交。Git 原生解析作者及提交者。
- 需求绑定分支的确认推送、合入统计与发布核查。比较链接基于已核对的本机跟踪提交与实际交付目标。

第三轮原始 Chromium 探针仍出现基线已有的 Focusable 焦点转发提示，两项行为断言均通过。UI 集成时可一并核对。

Windows 实机、在线托管远端、真实云队伍及撤权传播、UI 与国际化集成、大型仓库性能尚待验证。稀疏检出、外部过滤器和未知恢复来源等继续依赖外部客户端。离线比较使用本机跟踪记录。进程内写入受锁和票据保护，外部 Git 客户端并发写入仍须重新核对。

零新增依赖或数据库迁移。本轮新增三个本地提交，功能开发在交接后冻结。

## 复跑命令

先在独立工作树执行门禁，浏览器步骤结束后再运行临时副本。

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
go test -race -count=1 -v -run 'TestG8|TestRound3|TestR[1245]|TestG[14]|TestGitGuard|TestGitDeliveryRoundTrip|TestGitCatalogWorktrees|TestPullRechecksScopeAfterFetch|Test.*Branch|TestStash|TestGitExtra' ./internal/desktop/git ./internal/gitops ./internal/railmark
rail_win=$(mktemp -d)
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$rail_win/desktop.exe" ./internal/desktop/git
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$rail_win/gitops.exe" ./internal/gitops
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$rail_win/railmark.exe" ./internal/railmark
file "$rail_win"/*.exe
git diff --check 1b8c971..HEAD
```

```sh
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=''
rail_audit="$HOME/.codex/visualizations/2026/12/16/01a27f58-4533-7280-ad1a-7c229f92f73e/Railmark-Git-review-e2f1e8f"
rail_final_audit="$HOME/.codex/visualizations/2026/12/16/01a27f58-4533-7280-ad1a-7c229f92f73e/Railmark-Git-review-1b8c971"
rail_probe=$(mktemp -d)
git archive HEAD | tar -x -C "$rail_probe"
ln -s "$PWD/node_modules" "$rail_probe/node_modules"
cp "$rail_audit"/{independent_test,followup_test}.go "$rail_final_audit/review3_abort_test.go" "$rail_probe/"
cp "$rail_audit"/tests/unit/*.ts "$rail_probe/tests/unit/"
cp "$rail_audit"/tests/browser/*.tsx "$rail_final_audit"/tests/browser/*.tsx "$rail_probe/tests/browser/"
cd "$rail_probe"
go test -count=1 -v -run '^(TestIndependent|TestRecheck|TestAudit3)' .
npm run test:unit -- independent.unit.test.ts recheck2.unit.test.ts
npm run test:browser -- recheck2 review3
```
