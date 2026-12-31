---
name: /openspecx-bot_capabilities
id: openspecx-bot_capabilities-proposal
category: OpenSpec
description: 按 Railmark 本机能力规则起草或更新 Bot 工具接入提案
---

# Bot 本机能力提案

1. 阅读 `AGENTS.md`、`openspec/config.yaml`、`openspec/RULE.md` 和 `.cursor/rule/bot_capabilities-RULE.md`。核对 `internal/automation` 与实际调用处，区分现有能力和计划。
2. 用 `openspec list` 和 `openspec list --specs` 查重。确认本次是新增能力、为已有能力增加实现，还是扩大动作权限。复用已有语义，换驱动不另造能力名。
3. 在 `openspec/changes/<change-id>/` 编写中文提案、设计、规格增量和分阶段任务。列出必要组件、命名、检测与绑定、作用范围、失败处理、数据去向及测试方式。
4. 写出正常场景、拒绝后零调用、撤权和跨目标的反例。涉及多个工具时说明每步的来源及证据边界。遵循现有只读、计费和验收规则。
5. 运行 `openspecx validate .cursor/rule/bot_capabilities-RULE.md --strict` 与 `openspec validate <change-id> --strict`。区分提案校验和运行验证。

提案阶段保留实现任务为未完成，不将检测或模拟结果作为真实工具已接入的依据。
