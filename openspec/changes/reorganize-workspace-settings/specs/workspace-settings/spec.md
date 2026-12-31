# Spec Delta

## Purpose

工作区设置按用户目的归类，让用户在桌面离线、团队账号或普通浏览器中看清配置范围与实际设备状态，并保留旧链接、现有偏好和无障碍操作。

## ADDED Requirements

### Requirement: S1 设置分类和直达

Railmark SHALL 展示外观与主题、协作与通知、AI 与模型和能力中心。

#### Scenario: 旧网页链接

- **WHEN** 打开 `#/settings/browser`
- **THEN** 选中能力中心并可查看原网页读取设置，AI 入口保留绑定和模型配置

#### Scenario: 导航退出

- **WHEN** 在四项间切换并使用返回或 Escape
- **THEN** 按原导航恢复工作区和焦点，不丢失既有保存值

### Requirement: S2 真实设备能力

Railmark SHALL 将检测、绑定、可操作范围与任务权限分别展示。

#### Scenario: 普通 Web

- **WHEN** 缺少桌面桥接
- **THEN** 说明需要桌面端，不能发放授权或将预览数据展示为成功检测

#### Scenario: 桌面目标

- **WHEN** 用户配置目标、验证连接或解除绑定
- **THEN** 只更新当前设备当前空间的绑定，撤销旧授权，隐藏凭据与原始业务数据

### Requirement: S3 作用域与兼容性

Railmark SHALL 区分设备偏好、流程设置和本次许可，保留已有通知、语言和 AI 设置。

#### Scenario: 仅浏览设置

- **WHEN** 用户在中英文环境进入各个分类
- **THEN** 无真实业务查询、输入或派工，能区分本机和团队适用范围，窄屏可访问所有分类
