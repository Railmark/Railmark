# Proposal

## Why

用户要让同一个 Bot 完成“检查订单 O-42 的网页和本地库状态，复现客户端问题，必要时退回研发，修好后重测”。对于每一步，用户关心能访问什么、会改变什么、证据来自哪里。今天 Ego、仓库副本和离线验证各有入口，缺少统一的目标、授权和结果约定。

## What Changes

- 增加「能力中心」。设备检测工具，用户绑定网页、只读数据源、窗口和项目。Bot 声明可申请范围，节点选择本次所需的子集。
- 保留现有模型调度、Skill 和交付流程。Go 宿主统一检查授权、选择实现、限制数据去向并记录每步结果。MCP 作为可替换的接入方式。
- 首轮 **P0–P3** 以 Ego 和数据库直查跑通同一订单的只读核对。**P4** 加入授权窗口观察、网页和桌面交互。**P5** 组合仓库、MCP 和多个数据来源。**P6** 增加独立核验、返修复测与人工验收。
- 支持暂停、接管、停止和中断恢复。不能确认是否已生效的动作先核实。操作记录默认留本机，只有获准信息能进入模型、下游节点和团队记录。
- 范围外包括无人确认的真实业务提交、通用 Shell、任意 SQL、数据库写入、任意 MCP 服务器执行和自动发布。

## Capabilities

### New Capabilities

| 规格 | 用户能做什么 |
| --- | --- |
| [bot-local-capabilities](specs/bot-local-capabilities/spec.md) | AC1–AC7，分清网页、数据源与窗口观察，按来源核对 |
| [bot-capability-access](specs/bot-capability-access/spec.md) | AC8–AC11，管理目标、分配能力、预览权限和撤权 |
| [bot-capability-adapters](specs/bot-capability-adapters/spec.md) | AC12–AC15，在不同模型、MCP 实现与已有仓库工具间保持同一约束 |
| [bot-interaction-control](specs/bot-interaction-control/spec.md) | AC16–AC19，控制网页和窗口，逐次确认、暂停和接手 |
| [bot-capability-workflows](specs/bot-capability-workflows/spec.md) | AC20–AC22，跨来源协作，处理依赖、并发和中断 |
| [bot-capability-evidence](specs/bot-capability-evidence/spec.md) | AC23–AC26，复核证据、退回研发、重测和最终验收 |

### Modified Capabilities

仓库目前没有已归档的基础规格。现有「一句话开工」可在预览中显示所需能力，预览本身不执行任务。通知只作提醒，不授予本机权限。

## Impact

开发涉及自动化设置、Bot 编辑、流程节点、Go 执行器、设备存储、团队配置和验证回执。分阶段兼容旧版本。无新配置时原功能保持可用。实现与验收结果见[执行记录](implementation.md)，未完成的集成仍保留在[任务清单](tasks.md)。

## Paradigm Compliance

遵循 [OpenSpecX 模块规则](../../../.cursor/rule/bot_capabilities-RULE.md)。`db.read` 是能力，`sqlite` 是实现，`orders-test` 是逻辑目标。目录、执行器、适配器、操作日志、一致性测试和交付核验的职责见[架构设计](design.md)。

| 阅读入口 | 适用读者 |
| --- | --- |
| [P0–P6 路线与验收](roadmap.md) · [分阶段任务](tasks.md) | 排期、实施、验收 |
| [产品流程与状态](experience.md) | 产品、设计、前端 |
| [架构与数据边界](design.md) · [调用契约](protocol.md) | 桌面、模型、工具接入 |
| [验证与发布](verification.md) | 测试、交付、云端协作 |
