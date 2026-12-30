# Proposal

## Why

用户需要区分由哪个模型思考、设备能访问什么、Bot 可以申请哪些权限。原 AI 页同时承载网页读取，难以扩展本机数据源。设置应清晰区分个人偏好、流程偏好、模型和工具。

## What Changes

拆分“AI 与网页读取”，保留外观、协作、通知和旧链接。新增能力中心，在桌面管理本机目标与授权，在 Web 解释限制。优先实现内容和可用性，沿用现有样式。

## Capabilities

### New Capabilities

- `workspace-settings` — 设置分类、兼容导航、设备状态和作用范围。

### Modified Capabilities

无已归档规格。与 [Bot 能力架构](../standardize-bot-capabilities/design.md) 共用能力协议。

## Impact

修改设置页、路由、能力客户端、中文和英文文案与测试。既有模型绑定、通知及工作流入口保持有效。
