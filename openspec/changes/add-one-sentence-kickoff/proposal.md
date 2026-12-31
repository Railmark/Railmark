# Proposal

## Why

第一次使用 Railmark 的人往往能说清想解决的问题，却未必知道要先建哪些 Bot、怎样选人和接流程。让同一个外层 AI Controller 从第一句话开始整理需求，带着已确认的验收项走到一次明确的开工确认，可以减少重复问答，也让用户知道何时才会真正分派或运行。

## What Changes

- **首次启动先绑定 Agent。** 用户在「工作区设置 → AI 设置」选择并绑定一个可用于需求澄清的 Agent，完成后即可输入第一句话。绑定有效时再次启动直接复用。无需先邀请同事、创建团队 Bot、选择模板或绑定仓库。
- 绑定只为外层 Controller 提供对话能力，不授予仓库读取、源码外发或执行任务的权限。后续没有可用执行 Bot 时，仍可选择人工交接。
- 新需求沿用创建入口，已有需求从详情继续。Controller 用 `grill-me` 逐项澄清影响规则、范围或验收的取舍，保留原文、已确认项、待确认项和推断。退出后从同一份草稿继续。
- 只有项目已绑定、有读取权限且现状影响决定时，才按需只读查证。先给业务结论，再展开文件和版本依据。缺少证据不阻断对话，外部模型接收源码需要单独授权。
- 人确认需求后，第一次「下一步」保留已有负责人，按缺口推荐可用成员。第二次根据需求、人员和项目推荐已有 Bot 编排流，说明理由。用户可改选。
- 仅当推荐不合适或没有可用流程，并且用户主动选择「让 AI 新建流程」，才起草本需求的流程及缺少的 Bot。复用交付画布，按对话局部修改并显示差异。
- **两次「下一步」、接受推荐、关闭预览都不会分派、创建正式 Bot 或启动执行。** 最终预览列出实际影响，人确认后由 Railmark 校验并开工。单人或环境不足时提供人工路径，保留强制审核。
- 需求专用配置与记录留在本需求。具备权限者可另存为团队资产，默认设置保持不变。

### 首版非目标

到首次交接或启动结果为止。沿用后续执行、验收和发布，不新增编排引擎，不生成或推荐业务流程图、全仓架构图，不自动创建团队公共资产。本次只定义首次启动和绑定的行为，不设计界面样式。

## Capabilities

### New Capabilities

- `requirement-kickoff` — 从一句话形成可恢复的需求草稿，经人员和流程选择、预览、最终确认，进入人工或 Bot 交付。详见 [AC1–AC6](specs/requirement-kickoff/spec.md)。

### Modified Capabilities

## Impact

依据[原计划](https://chatgpt.com/space/page_a7b2d420abe08191a875a6e2f2672b87)与 [main 基线 6685f6a](https://github.com/Railmark/Railmark/tree/6685f6aeb3502245c2cf26872aa86207e97f5c23) 核对。按后续产品补充修订 AC1，首次启动必须绑定 Agent，原计划的「无需进入设置」适用于完成绑定后的单人开工。保留 AC1–AC6 编号。初始化前没有已发布的 OpenSpec 规格。

| 复用点 | 代码里已有 | 本次要补 |
| --- | --- | --- |
| 首次启动与 Agent | `workspace-app.tsx` 启动时调用 `detectAutomation`，`ai-settings-page.tsx` 已有直连配置、本地 Runner 检测和默认工具选择 | 首次绑定要求、澄清能力验证、有效绑定复用、失效后接续草稿 |
| 需求草稿 | `components/editors/use-requirement-draft.ts` 管理字段和项目，`pool-compose-draft.ts` 在会话内暂存，`internal/desktop/workflow/automation.go` 可从文档生成草稿 | 首句接入、跨次恢复、逐条决策与版本、确认门槛 |
| 项目查证 | `internal/automation/workspace/` 有分支核对、受控文件工具和 TokenSave 定位。云端签署前起草不能带仓库目标 | 澄清期单独授权、结论与证据关联、外发边界 |
| 团队成员 | `lib/collab/node-assignments.ts` 和 `lib/orchestration/registry.ts` 有候选过滤及职责分离检查 | 区分现任与建议，只补缺口，解释原因并允许替换 |
| Bot 草稿 | `lib/bot-assist-client.ts` 可生成草案，`bot-studio-drafts.ts` 转换配置。现有保存写入团队 | 需求私有身份、可见性、按缺口起草和独立另存权限 |
| 工作流画布 | `workflow-editor-state.ts` 编辑节点和边，`flow-preview.tsx` 展示交付预览，`lib/collab/flow-plan.ts` 编译并恢复快照 | 在需求副本上推荐、比较、局部修改，隔离默认值 |
| 运行入口 | `CollabLaunch` 调用 `lib/collab/store.ts` 的 `launch`，会保存会话，并对新会话异步调度 | 分离预览与开工，补人工首步、跨重试去重和真实启动回执 |

涉及需求池、需求详情、团队与协作模块、桌面桥接和现有存储适配器。[设计](design.md)说明状态、权限及启动契约。草稿保存位置、专用资产落地方式、是否迁移和启动回执来源仍待确认，按[任务清单](tasks.md)的 P0 验证后决定。
