# Module RULE Document Format

Railmark 使用 OpenSpecX 管理可跨变更复用的模块约定，具体功能和待办写入 `openspec/changes/`。本文件是格式说明。

[Bot 本机能力规则](../.cursor/rule/bot_capabilities-RULE.md)适用于 `internal/automation` 的本机工具接入。对应的 [Cursor 提案命令](../.cursor/commands/openspecx-bot_capabilities-proposal.md)可以复用这套约定。

[工作区设置规则](../.cursor/rule/workspace_settings-RULE.md)用于变更设置分类、作用范围和旧链接处理。配套[设置提案命令](../.cursor/commands/openspecx-workspace_settings-proposal.md)保留导航与平台核验要求。

## 文档结构

| 章节 | 内容 |
| --- | --- |
| `# Module Rules: 模块名` | 使用稳定的模块名称 |
| `## 范式概述` | 用 `**适用场景**:` 与 `**目标**:` 分别描述范围和目标，每项至少 50 字 |
| `## 核心约定` | 在 `### 必需组件` 中列出至少三项职责，区分已有代码和计划新增路径。在 `### 命名规范` 中列出组件类型、命名模式、示例三列，至少三种类型 |
| `## 实现检查清单` | 使用 `### Phase 1: 阶段名` 等标题，至少三个阶段，每阶段至少一条可核对的复选任务 |
| `## 参考示例` | 至少引用一个真实的模块文件 |

必需组件的格式为 `- [ ] **组件类型**:` 后跟反引号包围的相对路径、短横线和职责说明。参考示例的格式为 `- **用途**:` 后跟反引号包围的相对路径。

## 校验

对模块文件执行 `openspecx validate .cursor/rule/<规则名>-RULE.md --strict`。对关联的具体变更执行 `openspec validate <change-id> --strict`。
