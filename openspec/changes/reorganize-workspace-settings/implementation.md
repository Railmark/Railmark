# 设置验收

[打开线上预览的能力中心](https://railmark-d2mkzkjtm-zhaojisens-projects.vercel.app/#/settings/capabilities) · [完整记录](../standardize-bot-capabilities/implementation.md)

| 功能 | 结果 |
| --- | --- |
| 四个设置分类、浏览器旧链接、刷新、返回与 Escape | 断网静态版和 Vercel 预览均通过 |
| 语言、窄屏和键盘 | 浏览器自动化通过，包含 360 像素英文界面 |
| 本机管理 | 从导出页面经测试传输连接真实 Go 宿主，添加并验证 Ego 与 SQLite 目标，核对测试订单成功 |
| 切换空间、重绑、密码处理、撤权 | 浏览器替身和 Go 定向测试覆盖，未使用个人数据库 |
| 普通浏览器 | 仅展示工具说明，未开放本机执行 |

[本机核对截图](../standardize-bot-capabilities/evidence/local-comparison.png) · [线上设置截图](../standardize-bot-capabilities/evidence/preview-settings.png)

本轮保持现有组件风格，未进行视觉改版。桌面传输由测试管道模拟，真实原生系统授权不在这份设置验收结论内。
