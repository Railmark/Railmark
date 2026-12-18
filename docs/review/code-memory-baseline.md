# 桌面代码上下文接入基线

2026-12-17，在独立工作树 code-memory/Railmark 从 master 7ffc0a08fc3c6d3300e36f52e6c1900cd05f7d89 开始。origin/master 同点，本地没有 main。保留原目录未跟踪的设计、审查与示例文件，未切换 Windows 工作树。

- 已读 AGENTS、Next 16.4.6 静态导出指南、方向、交接和讨论三份项目文档。保持现有静态导出和 MyGo 入口。
- 基线命令 `go test ./internal/automation/... ./internal/railmark .` 通过。现有 RunRequirementAutomation 校验需求与交付，RunCode 在绑定分支创建分离副本，AgentEdit 接收固定七字段任务 JSON。无交接出处、问题修订、预定位代码或记忆检索。Codex 仅有 railmark_files，Claude 仅有 Read、Grep、Glob、Edit、Write。
- 复用桌面名册的 profile、团队及注册库 UUID。签署依据来自已提交的 planning_events 和 liveSource。后者不含子项状态，读取时另查引用有效性。本地记录不能证明云端身份。
- 两个外部能力默认关闭。只对合成仓库和合成问题联调，配置、密钥、工具和索引留在版本控制之外。
