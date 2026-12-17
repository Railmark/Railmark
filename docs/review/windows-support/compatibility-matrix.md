# Windows 验证矩阵

2026-12-17 · [稳定性整改及复验](../2026-12-17-windows-stability.md) · [首次实施报告](../2026-12-17-windows-implementation.md) · [安装与恢复](../../windows.md)

| 证据类别 | 本轮状态和范围 |
|---|---|
| 已通过真实 Windows 环境验证 | 暂无。开发机为 Apple Silicon macOS |
| 已通过 Windows 交叉编译 | [x64 全包与测试目标](../windows-stability/results/platform.txt)、[MyGo 应用与 NSIS](../windows-stability/results/final-pack.txt)、[ARM64 图形程序探测](results/arm64.txt) |
| 已通过 Windows Runner 验证 | 暂无。未推送或触发 Actions |
| 已通过 Chromium 浏览器模拟 | [视口与 DPR](../windows-stability/results/matrix.json)、主题、抽屉、焦点、组合输入、评论交接、Win32 快捷键、隐藏首屏 |
| 已通过开发环境单元和集成测试 | [CI](../windows-stability/results/final-ci.txt)、[竞态](../windows-stability/results/race.txt)、[Git 和 K 等定向测试](results/targeted.txt)、[PGlite](results/postgres.txt)、[多标签](results/tabs.txt) |
| 待真实 Windows 设备验证 | 下方设备清单，特别是多屏、输入法、WebView2、网络盘与安装生命周期 |
| 当前框架不支持 | MyGo 0.9.1 没有阻止 x64 构建的缺口。默认卸载策略不符合本项目保护要求，使用自有 NSIS 模板 |
| 受外部条件阻塞 | 签名证书、受控 Supabase 双账号、远端 Runner 和设备。ARM64 没有安装包或正式支持承诺 |
| 已修复 | [L/M 基线 4 项失败](results/lm.txt)，[本轮原断言 4 项通过](../windows-stability/results/w2-after.txt)，[旧实现无法出包](../windows-stability/results/blocked.txt) |

## 本轮短窗口模拟

8 组新增场景加上原来的 15 组，合计 46 次深浅主题测量。[测量结果](../windows-stability/results/matrix.json)中的竖向时间线超出量和检查区域横向超出量均为 0。屏幕尺寸除以系统倍率得到逻辑尺寸，假设任务栏占高 48 DIP，首开外框左右及上下各留 8 DIP，再估计框架占宽 16、高 48 DIP。真实窗口布局直接使用 MyGo WorkArea 和外框 DIPs，不重复扣任务栏和标题栏。下表的截图来自 macOS Chromium，不能确认 Windows 工作区、任务栏或边框实际尺寸。

| 屏幕及缩放 | CSS 客户区 | 详情 | 评论 | 待确认弹窗 |
|---|---|---|---|---|
| 1280x720 · 125% | 992 × 464 | [浅](../windows-stability/screenshots/1280x720-125-frame-light.jpg) / [深](../windows-stability/screenshots/1280x720-125-frame-dark.jpg) | [编辑](../windows-stability/screenshots/1280x720-125-frame-comment.jpg) | [表单](../windows-stability/screenshots/1280x720-125-frame-form.jpg) |
| 1366x768 · 125% | 1061 × 502 | [浅](../windows-stability/screenshots/1366x768-125-frame-light.jpg) / [深](../windows-stability/screenshots/1366x768-125-frame-dark.jpg) | [编辑](../windows-stability/screenshots/1366x768-125-frame-comment.jpg) | [表单](../windows-stability/screenshots/1366x768-125-frame-form.jpg) |
| 1366x768 · 150% | 879 × 400 | [浅](../windows-stability/screenshots/1366x768-150-frame-light.jpg) / [深](../windows-stability/screenshots/1366x768-150-frame-dark.jpg) | [编辑](../windows-stability/screenshots/1366x768-150-frame-comment.jpg) | [表单](../windows-stability/screenshots/1366x768-150-frame-form.jpg) |
| 1920x1080 · 150% | 1164 × 608 | [浅](../windows-stability/screenshots/1920x1080-150-frame-light.jpg) / [深](../windows-stability/screenshots/1920x1080-150-frame-dark.jpg) | [编辑](../windows-stability/screenshots/1920x1080-150-frame-comment.jpg) | [表单](../windows-stability/screenshots/1920x1080-150-frame-form.jpg) |
| 1920x1080 · 175% | 1065 × 505 | [浅](../windows-stability/screenshots/1920x1080-175-frame-light.jpg) / [深](../windows-stability/screenshots/1920x1080-175-frame-dark.jpg) | [编辑](../windows-stability/screenshots/1920x1080-175-frame-comment.jpg) | [表单](../windows-stability/screenshots/1920x1080-175-frame-form.jpg) |
| 1920x1080 · 200% | 928 × 428 | [浅](../windows-stability/screenshots/1920x1080-200-frame-light.jpg) / [深](../windows-stability/screenshots/1920x1080-200-frame-dark.jpg) | [编辑](../windows-stability/screenshots/1920x1080-200-frame-comment.jpg) | [表单](../windows-stability/screenshots/1920x1080-200-frame-form.jpg) |
| 2560x1440 · 150% | 1164 × 762 | [浅](../windows-stability/screenshots/2560x1440-150-frame-light.jpg) / [深](../windows-stability/screenshots/2560x1440-150-frame-dark.jpg) | [编辑](../windows-stability/screenshots/2560x1440-150-frame-comment.jpg) | [表单](../windows-stability/screenshots/2560x1440-150-frame-form.jpg) |
| 3840x2160 · 200% | 1164 × 762 | [浅](../windows-stability/screenshots/3840x2160-200-frame-light.jpg) / [深](../windows-stability/screenshots/3840x2160-200-frame-dark.jpg) | [编辑](../windows-stability/screenshots/3840x2160-200-frame-comment.jpg) | [表单](../windows-stability/screenshots/3840x2160-200-frame-form.jpg) |

[恢复资料选择](../windows-stability/screenshots/profile-selection.png) · [窄窗抽屉](../windows-stability/screenshots/1366x768-150-frame-drawer.jpg) · [桌面恢复回放](../windows-stability/results/final-ui.txt)

## 首轮浏览器模拟

实际使用 macOS Chrome、独立存储、Win32 平台提示、100% 浏览器缩放。按目标屏幕像素除以缩放率并取整设置 CSS 视口，设相应 DPR。未扣除任务栏和窗口边框。截图按 CSS 像素保存，因此无法比较 ClearType 与实际物理像素。脚本移除 Chromium 默认隐藏滚动条参数。此机详情主滚动区占用 11 CSS 像素。30 次详情采样中，页面、详情、主滚动区和存在的属性栏横向超出量都为 0，时间线纵向超出量为 0。列数按详情容器宽度计算，不包括全局侧栏。

| 目标或视口 | DPR | CSS 宽 × 高 | 详情列 | 浅色 | 深色 |
|---|---|---|---|---|---|
| 1366 × 768 · 100% | 1 | 1366 × 768 | 3 | [浅](screenshots/1366x768-100-light.jpg) | [深](screenshots/1366x768-100-dark.jpg) |
| 1920 × 1080 · 100% | 1 | 1920 × 1080 | 3 | [浅](screenshots/1920x1080-100-light.jpg) | [深](screenshots/1920x1080-100-dark.jpg) |
| 1920 × 1080 · 125% | 1.25 | 1536 × 864 | 3 | [浅](screenshots/1920x1080-125-light.jpg) | [深](screenshots/1920x1080-125-dark.jpg) |
| 1920 × 1080 · 150% | 1.5 | 1280 × 720 | 3 | [浅](screenshots/1920x1080-150-light.jpg) | [深](screenshots/1920x1080-150-dark.jpg) |
| 2560 × 1440 · 125% | 1.25 | 2048 × 1152 | 3 | [浅](screenshots/2560x1440-125-light.jpg) | [深](screenshots/2560x1440-125-dark.jpg) |
| 2560 × 1440 · 150% | 1.5 | 1707 × 960 | 3 | [浅](screenshots/2560x1440-150-light.jpg) | [深](screenshots/2560x1440-150-dark.jpg) |
| 3840 × 2160 · 175% | 1.75 | 2194 × 1234 | 3 | [浅](screenshots/3840x2160-175-light.jpg) | [深](screenshots/3840x2160-175-dark.jpg) |
| 3840 × 2160 · 200% | 2 | 1920 × 1080 | 3 | [浅](screenshots/3840x2160-200-light.jpg) | [深](screenshots/3840x2160-200-dark.jpg) |
| CSS | 1 | 1440 × 900 | 3 | [浅](screenshots/1440x900-css-light.jpg) | [深](screenshots/1440x900-css-dark.jpg) |
| CSS | 1 | 1280 × 720 | 3 | [浅](screenshots/1280x720-css-light.jpg) | [深](screenshots/1280x720-css-dark.jpg) |
| CSS | 1 | 1024 × 768 | 1 | [浅](screenshots/1024x768-css-light.jpg) | [深](screenshots/1024x768-css-dark.jpg) |
| CSS | 1 | 900 × 650 | 1 | [浅](screenshots/900x650-css-light.jpg) | [深](screenshots/900x650-css-dark.jpg) |
| CSS | 1 | 840 × 590 | 1 | [浅](screenshots/840x590-css-light.jpg) | [深](screenshots/840x590-css-dark.jpg) |
| CSS | 1 | 390 × 844 | 1 | [浅](screenshots/390x844-css-light.jpg) | [深](screenshots/390x844-css-dark.jpg) |
| CSS | 1 | 320 × 700 | 1 | [浅](screenshots/320x700-css-light.jpg) | [深](screenshots/320x700-css-dark.jpg) |

补充画面包括 [840 抽屉](screenshots/840x590-css-drawer.jpg)、[320 抽屉](screenshots/320x700-css-drawer.jpg)、[强制颜色](screenshots/840x590-css-contrast.jpg)、[同名提及](screenshots/mention.png)、[产品确认](screenshots/confirm.png)、[回到引用](screenshots/return-320.png)、[Git 面板](screenshots/panel-1280.png)和[混合发布结果](screenshots/partial-320.png)。Git 图来自正式组件配测试夹具。

## Windows 原生复验单

仅使用一次性测试账号、临时工作空间、临时目录及本地 bare 远端。每一行按设备、OS build、WebView2 和 Git 版本、应用摘要、结果与证据分别填写。以下全部待验。

| 范围 | 操作与通过条件 |
|---|---|
| Runner | 手动选择 windows-x64。检查四份绑定、类型、Go、Chromium、安装和实际页面桥接。确认附件仅有清单列出的五个文件，解压后重新计算摘要 |
| 安装 | 标准用户，含中文和空格的路径。安装、同版本重装、锁定程序和卸载器时重试、实际旧版本升级、拒绝降级。核对图标、版本、开始菜单、可选桌面入口。卸载后保留数据库、同名无关快捷方式和安装目录内无关文件 |
| 运行时 | 分别使用缺失、损坏及可用 WebView2。检查提示和启动日志，修复后重开。冷启动、快速连续启动、无效临时目录、便携与安装版争用同一 Data 目录、核对唯一业务库持有进程、最小化后再次启动、托盘左右键、关闭最后窗口、完全退出、异常重启 |
| 窗口 | 两个不同缩放显示器间拖动、拔除外屏、恢复位置、最大化与还原、边缘缩放、Alt + 空格、Snap。按首轮与本轮两张表的屏幕参数分别记录显示器、系统缩放、窗口客户区、DPR、浏览器缩放 |
| 数据 | 多空间分别写需求、版本、日志、评论、引用、交接，正常和异常退出后回读。检查登记库缺失与恢复、同修订分叉、WebView 名册损坏、历史编号复用、WAL、SHM、旧库迁移、文件占用、权限不足与备份恢复。更换 Windows 登录账号，确认无法交叉读取 |
| Git | 缺少 git.exe、中文路径、大小写、正反斜线、深层路径、软链接、Junction、UNC 与断网。两个克隆和一个 Worktree 复验歧义、替换、重绑、未提交、冲突、中止和超时后子进程。凭据与 LFS 仅在获准的隔离环境核对，不向业务远端写入 |
| 阅读与输入 | 业务线、需求池、版本列表、看板、日历、详情三栏、属性、确认、讨论、消息、人员矩阵、Git Diff、项目和设置。核对长标题、缩放、传统滚动条、列对齐、浮层边界、分栏拖动、焦点和主题切换 |
| 系统集成 | 真实中文输入法选词、换行、Ctrl + Enter、粘贴、右键、鼠标滚轮、触控板、文件拖放、目录选择、文件管理器、默认浏览器、剪贴板与本地 CLI。仅核验已有入口 |
| 云端 | 获得隔离环境后使用两个测试账号重放登录、断线重连、撤权、退出、消息清理与设备绑定。不得使用生产凭据或发邀请 |
