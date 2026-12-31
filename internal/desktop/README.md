# 桌面端 Go 代码

根目录的 [main.go](../../main.go) 负责嵌入图标、处理文件服务启动参数和注册 MyGo 服务。新增桌面功能时，按职责把实现和测试放在同一个包里。

| 目录 | 职责 |
| --- | --- |
| [desktop](.) | 应用生命周期、窗口、托盘、通知、本地资料和工作区，提供 `Desk` 和 `Tracker` 接口 |
| [git](git/) | `GitOps` 接口、仓库绑定、操作复核与写入保护 |
| [cloud](cloud/) | 云端会话、授权、签署证据和授权续期 |
| [workflow](workflow/) | `Automation` 接口、Agent 回合、工作流编排、交付副本与跨模块集成测试 |
| [capabilities](capabilities/) | 本机能力的配置、授权、调用范围与工具映射 |
| [dispatch](dispatch/) | 设备配对、团队任务领取、咨询和回执 |
| [desktoptest](desktoptest/) | 跨包测试共用的临时资料和 HTTP 测试工具 |

MyGo 会把已绑定服务的导出方法公开给前端。内部操作放在各模块自己的类型上。工作流和 Git 服务共享同一份工作区和仓库绑定，切换空间时会取消相关任务。

在项目根目录运行 `go test ./internal/desktop/...` 可测试桌面模块，运行 `go test ./...` 可覆盖全项目。修改桥接接口后运行 `npm run generate`。桌面资料集成测试使用 `out/` 下的静态页面，先运行 `npm run build:web`，再运行 `npm run test:desktop-profile`。
