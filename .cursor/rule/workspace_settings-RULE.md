# Module Rules: 工作区设置

## 范式概述

**适用场景**: Railmark 工作区设置新增入口、迁移配置、调整导航或区分本机设备与团队共享的行为时使用。覆盖浏览器、桌面离线、登录团队及已有链接。
**目标**: 用户能够按意图找到外观、协作、AI 和工具能力，理解每项配置保存在哪里、对谁有效、何时需要再次确认。旧入口继续可用，浏览设置不会产生业务调用。

## 核心约定

### 必需组件

- [ ] **设置导航**: `components/workspace/shell/workspace-settings-page.tsx` - 单一分类定义，复用已有页头、返回和焦点管理。
- [ ] **路由**: `components/workspace/shell/use-ai-settings-route.ts` - 处理直达、历史导航、旧路径及退出时的焦点。
- [ ] **能力中心**: `components/automation/capability-center.tsx` - 按设备展示实际能力、绑定、授权与本机活动，无桥接时解释限制。
- [ ] **回归测试**: `tests/browser/workspace-settings.browser.test.tsx` - 验证在线和离线显示、兼容性、无意外操作及键盘访问。

### 命名规范

| 组件类型 | 命名模式 | 示例 |
| --- | --- | --- |
| 路由 | #/settings/分类 | `#/settings/capabilities` |
| React 组件 | PascalCase | `CapabilityCenter` |
| 文件 | 小写连字符 | `capability-center.tsx` |

## 实现检查清单

### Phase 1: 核对入口与保存范围

- [ ] 核对旧链接、作用域与桌面检测条件，禁止把检测结果当成授权。

### Phase 2: 接入设置与能力中心

- [ ] 保留既有功能，保证设置、Bot 上限、节点权限和本次许可各司其职。

### Phase 3: 验证平台与无障碍

- [ ] 检查中英文、返回、键盘、窄屏和桌面缺失时的行为，并记录在线与离线测试结果。

## 参考示例

- **已有路由**: `components/workspace/shell/use-ai-settings-route.ts`
- **已有设置**: `components/workspace/shell/workspace-settings-page.tsx`
