# Railmark 桌面自动化与需求记忆 · 独立审查交接报告

2026-12-17 · 实施会话自验，供下一会话独立复核。测试只用临时 Git 仓库、桌面资料和合成问答。未调用付费模型、生产服务或用户的真实编码器，未推送、合并、部署或切换默认分支。

## 审查起点

- 工作树 `/Users/zhaojisen/.codex/worktrees/code-memory/Railmark` 已关联本会话，分支 `codex/railmark-code-memory`。实施前主目录 HEAD、master、origin/master 均为 `7ffc0a08fc3c6d3300e36f52e6c1900cd05f7d89`，本地无 main。原目录及 Windows 工作树的独立变更保留。详见[隔离基线](code-memory-baseline.md)。
- 先看 [桌面入口](../../internal/desktop/workflow/code.go)、[签署回查](../../internal/railmark/code_snapshot.go)、[副本和执行器边界](../../internal/automation/workspace/prepare.go)及[输入包](../../internal/automation/evidence/context.go)。再看[实测场景](../../internal/desktop/workflow/code_integration_test.go)和[真实提交记录排序](../../internal/desktop/workflow/code_recall_test.go)。
- `git diff --check 7ffc0a0..HEAD` 通过。`git diff --name-only 7ffc0a0..HEAD -- app components styles DESIGN.md lib next-env.d.ts` 应为空。UI、静态应用代码、现有应用依赖清单和 MyGo 绑定保持原样。

| 卡 | 独立提交 | 失败与通过证据 |
| --- | --- | --- |
| 00 | `b12a621` | 初始 Go 自动化、业务存储和桌面包通过。记录既有七字段输入及工具权限 |
| 01 | `18d8166` | TestCodeHandoffAcrossExecutors 先在两个执行器均缺结论，后各一次。TestCodeRecheck 覆盖扩大范围、改验收、重提、暂存和退回。TestDiscussionSourceAfterUpgrade 覆盖取消子项 |
| 02 | `db4ff22` | 镜像、验证器和 CLI 用例先因缺少实现失败，后真实索引和调用边验证通过。TestTokenSaveMirror 拒绝越界、别名、链接和内容变化 |
| 03 | `d73454f` | 适配器用例先因接口缺失失败。首次短查询未命中，核实 OSS 阈值后明确传 0.05，并用含业务词的样本复测。TestReconcileAndReject、TestMem0OSS 和 TestOSSRecallChangesSelection 通过 |
| 04 | `05feef9` | 首测发现两个执行器缺少显式差异，分支移动后多发一次检索。现已逐请求检查，五种中途失效均停止。补测历史、相似问法、敏感文本和资源释放后，仓库脚本重放的 22 个顶层定向测试全部通过 |

## 执行边界与 UI 对接

继续调用 `Automation.runRequirementAutomation(requirementID, directoryID, group, branch, provider, progress)`。保留 `RunResult` 的目录、分支、基准提交、摘要和变更列表，沿用字符串进度通道与取消上下文。新增统计仅含来源类型、命中、采纳、排除、固定原因、字节和毫秒。无需接收密钥、检索原文或新事件。原有 CLI 摘要和变更文件仍按原合同返回。

1. Go 从当前桌面名册获取资料 UUID、团队和空间 UUID，核对已注册数据库 `desktop_space` 及本地角色。切换空间、关闭或保存资料会取消在途调用。当前 MyGo 签名无法分辨在切换后才首次到达、业务参数又完全相同的旧页面意图。已进入后端的请求含切走再切回均可拦截。云端同步和认证签署复用关闭。
2. 同一 SQLite 只读事务检查 `AutomationTarget`、当前签署快照、最近提交轮次、正式确认、问题原文及修订、当前引用和子项状态。本地代录只标本地，保留确认事件 ID、签署人 ID、轮次、适用范围和引用。转交或继续不会改写签署出处。历史仅携带最近八条事件的标识、动作和轮次。新提交覆盖此前轮次，不会注入历史答案。无签署、未决、冲突或无法核实的来源均不回填答案。
3. 当前资料和验收条件优先。数据 JSON 上限 32 KiB，另计固定指令。优先保留必答未决项和有效决定，整条裁剪，记录遗漏数。若当前必备字段已超过预算，停止启动并提示。相同问题按稳定 ID 核对原始修订与范围，重复召回按本地索引去重。相似文本仅给关联候选。代码和材料都以 JSON 数据传入，明确禁止把其中的命令当作操作授权。
4. `RunCode` 先创建原有分离副本，核实分支基准。`evidence.Code` 只返回已验证位置，`evidence.Memory` 只返回本地记录排序。`prepareEdit` 在启动前检查身份、需求、交付与分支，在回传结果前复查业务快照。Codex 仍隔离用户配置并只开放 railmark_files，Claude 仍限 Read、Grep、Glob、Edit、Write。没有新增模型工具、工作流引擎、审批、代签、自动继续或产品内 Git 提交。后续知识连接器可复用证据组装边界，执行器可沿用 editor 函数签名。

## 本地启用、停用与数据去向

仅在桌面数据目录内创建 `code-context.json`。它与 `railmark-catalog.sqlite3` 同级，macOS 由 MyGo PathUserData 确定，Windows 为 `%LOCALAPPDATA%\Railmark\Data`。使用非链接普通文件，最大 16 KiB，macOS 权限 0600，Windows 请限制为当前用户 ACL。以下占位符只示意格式，保持两个开关默认关闭。

```json
{
  "tokenSave": {
    "enabled": false,
    "binary": "/absolute/trusted/path/tokensave"
  },
  "mem0": {
    "enabled": false,
    "endpoint": "http://127.0.0.1:8000",
    "apiKey": "<仅在受控本地文件中填写>",
    "allowRemote": false
  }
}
```

每次新任务读取一次。可以只打开其中一项。关闭相应 enabled 或移走该文件即可停用，运行中的任务请用现有停止入口。未配置或配置不可读时两项均不访问外部服务。停用不会清空已有实例或删除本地映射。保留本地需求决定及原编辑路径。

### TokenSave

核实 [官方 v7.19.1 发布](https://github.com/tokensave-dev/tokensave-cli/releases/tag/v7.19.1)、[启动逻辑](https://github.com/tokensave-dev/tokensave-cli/blob/v7.19.1/src/main.rs)和实际 help。使用独立安装、用户信任且位于项目外的绝对路径，Windows 指向原生 exe。本轮 macOS arm64 归档 SHA-256 为 `59498b8082a0af59d960bc7ddc9a74b8d75bab38d8f0e86a05cb8c89d46f7a40`。

- 每次新建只含允许源码的临时镜像。独立 HOME、USERPROFILE、配置目录、缓存和状态库，空 PATH，关闭遥测、更新检查、安装维护、规则维护、自动跟踪与自动初始化。显式运行 `init --no-git-hook --cpu-usage low .`，然后运行 `tool search --json --format json --limit 4` 和 `tool callers --json`。解析外层 content 和内层 JSON，不执行仓库配置，不安装 MCP 或 hooks。
- Go、TS 和 TSX，最多检查 16,000 个目录项、复制 4,000 个文件共 24 MiB，每文件最多 256 KiB。排除隐藏路径、符号链接、凭据、私有配置、依赖及常见构建目录。每次最多四个搜索词、八条位置，单条源码行至多 300 字节，单次查询结果至多 256 KiB，总时限 12 秒。按镜像白名单、当前副本哈希、路径和实际行文本复核，调用关系还要求精确解析和已确认引用。任务结束、超时、取消均释放本次索引。
- 限制为代码图符号搜索和少量中英词对。没有通用自然语言向量模型。现在只能对可识别的退款重试字面量和明确的额外次数给出差异提示，不据静态片段推断运行时行为。跨行表达式、复杂配置、其他业务规则仍由人核对。

### Mem0 OSS

采用 [Mem0 Python 2.2.1](https://pypi.org/project/mem0ai/2.2.1/) 及[同标签 REST 服务](https://github.com/mem0ai/mem0/blob/v2.2.1/server/main.py)。核实了[自托管 REST](https://docs.mem0.ai/open-source/features/rest-api)、[写入语义](https://docs.mem0.ai/core-concepts/memory-operations/add)与[过滤语义](https://docs.mem0.ai/open-source/features/metadata-filtering)。本轮直接读取启动后的 OpenAPI 并实际收发以下请求。

| 操作 | 真实约定 |
| --- | --- |
| 新增 | `POST /memories`，X-API-Key，单条 user 消息、user_id、metadata.rm_owner、metadata.rm_source，`infer=false`。取 results 中的 UUID |
| 检索 | `POST /search`，查询使用受限需求标题，filters 同时携带 user_id 和 rm_owner，top_k 12。以远端 ID、来源键、归属、当前有效记录交叉检查。响应中的 memory 自由文本不进入模型 |
| 丢包核对 | `GET /memories?user_id=...&top_k=1000`，核对相同来源及 UUID |
| 定向删除 | `DELETE /memories/{memory_id}`，先验证映射和限定空间的列举结果。未调用全量删除或 reset |

只允许回环 IP 的 HTTP(S) 或显式开启 allowRemote 的可信 HTTPS 源地址。拒绝托管 mem0.ai、URL 认证、路径、查询参数、重定向和代理继承。密钥只从本地文件进入 Go 的 HTTP 请求头，CLI、Git 和进程清理子进程剔除 Mem0 环境变量。不要把配置存进项目。服务端默认可能调用外部嵌入和语言模型。启用前应由管理员确认端点、模型、日志、数据库和遥测的数据授权。`infer=false` 仍会向量化。测试进程设置 `MEM0_TELEMETRY=false`，禁止出站连接。

每次最多同步 32 条，每条最小问答及范围至多 2,048 字节。跳过明显代码、链接、联系方式和凭据模式。查询标题至多 512 字节。单请求 3 秒、总时限 6 秒。无业务库事务跨越网络。`code-memory-<hash>.sqlite3` 是受端点、资料、空间和团队隔离的投递记录，含需求号、来源摘要、远端 ID 和时间，不存问答或凭据。按需求再分区，来源键覆盖签署事件、轮次、问题 ID、修订和原文摘要，换 Bot 不换分区。

先在本机记录待写入状态，再发请求。响应丢失时按来源核对，未可见时至少等待 300 秒再考虑重投。过期项先由本地过滤，删除失败可下次重试。已取消或删除目标在同空间下一次启用记忆的任务中尝试清理。无任务、长期停用、端点变更、映射丢失或列举不完整可能留下远端数据。OSS 不保证幂等写入，超出可见性窗口仍可能重复存储，已验证的保证限于执行器输入去重。服务端历史库、备份和保留策略需另行管理。

## 实测结果与失败边界

macOS arm64、Go 1.27.3、Node 24.18.0、Next 16.4.6。下表为仓库脚本单次重放，TestJointLocalTools 按表中顺序运行，后两项共用同一投递映射。输入字节包含固定指令，墙钟时间包括本地 Git 与模拟 CLI。基线字节由 01 首个失败用例捕获的旧标准输入还原。无计费或 token 节省结论。

| 合成退款任务 | 输入字节 | 较原版 | 结论出现 / 多余重复 | 预定位 | 上下文耗时 / 整次 |
| --- | ---: | ---: | --- | --- | --- |
| 原版 7ffc0a0 | 660 | 0 | 0 / 0 | 无 | 未分项计时 |
| 两项关闭 | 1,348 | +688 | 1 / 0 | 无 | <1 / 129 ms |
| 仅 TokenSave | 1,770 | +1,110 | 1 / 0 | 正确定义和调用 | 137 / 260 ms |
| 仅 Mem0 | 1,348 | +688 | 1 / 0 | 无 | 49 / 176 ms |
| 同时开启 | 1,770 | +1,110 | 1 / 0 | 正确定义和调用 | 174 / 301 ms |

- **真实执行**　同名 Go 函数在两个临时库分别读取 5、8。`refund.go:2` 的 RefundRetry 被第 3 行 Process 调用，`pay.ts:1` 的 retryPayment 被第 2 行 submit 调用。三组符号及调用位置都匹配。更换提交后取到 7，旧值 5 未出现。零改动时无保留副本，原库配置和状态不变。模拟 Claude 改写后仅报告 `edit.ts ??`，基准提交正确。
- **真实存储和排序**　官方 REST 路由、鉴权、Mem0 核心与 Qdrant 本地向量库实际运行。按标签取服务端源码，测试依赖冻结在 [oss-requirements.txt](../../tests/code-memory/oss-requirements.txt)，含 FastAPI 0.168.1、Uvicorn 0.58.0 和 Qdrant 客户端 1.20.1。测试脚本把应用表换为 SQLite、向量化换为本地 512 维字符二元组哈希，不连接默认 PostgreSQL 或远程嵌入服务。新增、重复读取、过滤、按 ID 删除、重建均通过。独立的 23 条排序测试命中 1、采纳 1。桌面测试还实际提交了第二轮 23 个问题，关闭时最后一项超预算，启用后 history-22 连同原文及轮次出现一次，输入从 32,968 变为 33,108 字节，约 480 ms。更改验收后该批答案全部被拦截。
- **模拟执行器**　本地原生子进程代替 Codex 和 Claude，记录标准输入、参数与结果，走实际 MyGo 服务方法及 AgentEdit 进程路径。换人、改计划日后各见一次“国内每笔退款失败后，可额外手动重试 3 次”。扩大为国内、跨境后各 1,981 字节，跨境单列待确认，并列出代码 5 与额外 3 的差异。没有自动写入待办、签名、继续或验收变更。未验证真实模型回答、真实修改质量或是否会重问。
- **模拟异常**　回环 HTTP 服务注入伪造来源、跨资料同号返回、重复命中、写后断线、延迟可见、删除失败、重定向与超时。测试验证本地回查、重试与回退。切队再切回、用户取消、需求变化、交付变化、分支移动均阻止下一次请求和编辑器启动。路径越界、损坏响应、工具缺失和凭据过滤单独覆盖。
- **残余限制**　缺乏结构化范围时只标复核，保留原范围的扩展只识别显式分隔追加且其他签署字段不变。相关问法按文本近似提示，无法替代语义判断。敏感模式过滤无法识别所有自由文本和秘密。未验证真实云账号权限、企业资料、Windows 原生运行、生产模型质量、服务长时间故障或崩溃恢复后的远端物理去重。

## 重放

在独立工作树中运行。新开终端先将 D 设置为同一临时目录。以下下载仅用于审查机准备官方工具，示例为 macOS arm64。

```sh
export D="$(mktemp -d)"
curl -fLsS https://github.com/tokensave-dev/tokensave-cli/releases/download/v7.19.1/tokensave-v7.19.1-aarch64-macos.tar.gz -o "$D/ts.tgz"
echo "59498b8082a0af59d960bc7ddc9a74b8d75bab38d8f0e86a05cb8c89d46f7a40  $D/ts.tgz" | shasum -a 256 -c - && tar xzf "$D/ts.tgz" -C "$D"
curl -fLsS https://codeload.github.com/mem0ai/mem0/tar.gz/refs/tags/v2.2.1 -o "$D/memsrc.tgz"
tar xzf "$D/memsrc.tgz" -C "$D" mem0-2.2.1/server
uv venv --python 3.12 "$D/memenv"
uv pip install --python "$D/memenv/bin/python" -r tests/code-memory/oss-requirements.txt
mkdir "$D/replay"
echo "$D"
"$D/memenv/bin/python" tests/code-memory/run_local.py "$D/mem0-2.2.1/server" "$D/replay"
```

另一个终端设好同一 D 后运行。没有两个测试路径时，普通 CI 会跳过真实联测。测试结束后在服务终端按 Ctrl+C，临时凭据和服务数据随进程清理，OpenAPI 留在临时输出目录。测试启动器仅用于隔离合成数据。

```sh
RAILMARK_TEST_MEM0_FILE="$D/replay/mem-client.json" RAILMARK_TEST_TOKENSAVE="$D/tokensave" \
go test -count=1 -v -run 'TestJoint|TestCode|TestTokenSave|TestMem0|TestOSS|TestReconcile|TestSeparate|TestRelated|TestDifference|TestMemoryTimeout|TestServiceSecrets|TestDiscussion' ./internal/desktop/... ./internal/automation/... ./internal/platform ./internal/railmark
go test -race -count=1 -run 'TestCode|TestMem0|TestMemory|TestJournal|TestReconcile|TestSeparate|TestServiceSecrets|TestTokenSave|TestDiscussion|TestDifference|TestRelated|TestGitGuard|TestCheckout' ./internal/desktop/... ./internal/automation/{mem0,evidence,workspace} ./internal/railmark ./internal/platform
go vet ./internal/automation/... ./internal/railmark ./internal/gitops ./internal/platform .
export NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='' NEXT_TELEMETRY_DISABLED=1
npm run generate && npm run ci && npm run build:web
for arch in amd64 arm64; do
  mkdir -p "$D/windows-$arch"
  GOOS=windows GOARCH="$arch" CGO_ENABLED=0 go test -c -o "$D/windows-$arch/desktop.test.exe" ./internal/desktop/workflow
  GOOS=windows GOARCH="$arch" CGO_ENABLED=0 go test -c -o "$D/windows-$arch/" ./internal/automation/... ./internal/railmark ./internal/platform ./internal/gitops
done
```

最终生成检查显示四个 MyGo 文件均为最新。全量 CI 通过，前端 54 个文件共 223 项、Windows Git 审计 4 项和全部 Go 包通过，最长源码 300 行。首次 CI 的 team-bots 点击超时，原用例单跑 4 项及完整重跑均通过，没有调整 UI 或超时。竞态测试六个包通过，go vet 通过。Next 静态导出 4/4，已还原产生的 next-env.d.ts 路径差异。Windows 两个架构均成功交叉编译桌面与相关测试程序。
