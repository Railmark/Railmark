# Railmark Windows 实施与独立复验交接

2026-12-17 · `codex/railmark-windows-support` · [计划](../plans/2026-12-17-windows-support.md) · [操作说明](../windows.md) · [验证矩阵与截图](windows-support/compatibility-matrix.md)

**结论**　macOS 已构建 Windows x64 未签名候选包，可进入隔离 Windows 验收。还不能确认用户能在 Windows 上完成安装及日常操作。本地独立探针仍复现 L、M，正式试点需等并行修复合入并复验。没有触发远程任务、推送、发布、部署、写入生产库或发邀请。

## 基线和依据

- 检查原工作区的分支、暂存与未暂存差异、工作树、近期记录及 origin 后执行 `git fetch origin master`。本地与远端均为 `37206d85a7f415bb7154d877cc7751400f861ac5`。四项既有未跟踪内容为 .impeccable/、GEMINI.md、独立讨论评审和 baseline.txt，留在原目录。另建同级 Railmark-windows Worktree。
- [初始门禁](windows-support/results/base.txt)在无云配置下通过，47 文件、203 项前端测试。Go 1.27.3、Node 24.18.0、Next.js 16.4.6。核对了安装包中的 static-exports、Sass、environment-variables 说明，以及 AGENTS、设计规范、两份 README、配置、方向和讨论与 Git 评审。
- `go env`、`go list -m all`、`go tool mygo version`、CLI 总帮助及 build 帮助确认 MyGo 和 mygo-runtime 均为 0.9.1，modernc SQLite 1.62.0。以该版本模块内 [框架说明](https://github.com/egoist/mygo/blob/v0.9.1/docs/README.md)、[窗口](https://github.com/egoist/mygo/blob/v0.9.1/docs/windows.md)、[原生接口](https://github.com/egoist/mygo/blob/v0.9.1/docs/native.md)、[应用生命周期](https://github.com/egoist/mygo/blob/v0.9.1/docs/app.md)和 [CLI 源码](https://github.com/egoist/mygo/tree/v0.9.1/cmd/mygo) 为准。未升级或迁移框架。
- 代码与测试截至 `c291590`。见 [90 个文件的差异清单](windows-support/results/files.txt)和[按实施顺序的 18 项提交](windows-support/results/commits.txt)。文档与证据另行提交。审查分支使用 `git log --reverse --oneline 37206d8..HEAD` 和 `git diff 37206d8..HEAD`。

## 工程范围

| 任务 | 实施与复核结果 |
|---|---|
| WIN-01 | [原始编译失败](windows-support/results/cross-before.txt)涉及 Setpgid、Kill、Stat_t。进程、查找、身份和目录使用平台文件。Windows x64 应用和测试目标已交叉编译，Linux amd64 编译通过，macOS ARM64 原门禁和打包通过 |
| WIN-02 | 保留 npm run build，新增 build:mac、build:windows、package:windows、verify:windows。mygo.config.ts 读取 package.json。PE 校验机器类型、GUI 子系统、版本、公司、图标及 PerMonitorV2。主程序嵌入静态页面和托盘图，安装器复用多尺寸图标。生成便携 ZIP、build.json 和 SHA256SUMS.txt |
| WIN-03 | CI 保留 Ubuntu 检查与 macos-15 包。windows-2025 在普通 PR 和 push 执行原生检查，手动选择目标才打包。内容只读，附件按文件列出。含 Git for Windows、NSIS、Chromium、WebView2 预检及隔离安装验证。actionlint 1.7.12 通过，未实际运行 Runner |
| WIN-04 | Windows 使用原生边框、主屏工作区尺寸上限、840 × 590 最小尺寸和 workspace 状态键。保留 macOS 隐藏标题栏和红黄绿位置。Windows 使用单实例锁，恢复并聚焦原窗口，托盘新增退出。启动前检查 WebView2，捕获特定创建错误，首次导航失败或 45 秒超时提示修复。原生行为待验 |
| WIN-05 | Windows 使用 LocalAppData 下独立 Data 与 WebView2 目录，macOS 保持 MyGo UserData。关闭后清理失效 Store，迁移沿用原有事务和错误信息。已有提供商密钥文件在写入前设置当前用户 ACL，Unix 保留 0600。Web 维持标签页隔离，桌面本地空间选择跨会话保留。WebView 用户资料仍承载名册和偏好，备份不能仅复制 SQLite |
| WIN-06 | 规范化 Git 返回的根路径，精确比较登记路径，核对三个物理目录。保留授权票据、写入复核和拉取后再核对。支持原生 Git 查找、CRLF、UTF-8 Diff、嵌套重命名。Windows 路径不会作为网络远端自动匹配。L/M 另见下文 |
| WIN-07 | 沿用 HeroUI、D 稿、Geist 和 IBM Plex Mono，补充 Segoe UI、微软雅黑、Consolas 与 Emoji。修复传统滚动条空闲不可见、时间线多出 10 px 纵滚动和强制颜色焦点。15 组浏览器场景分别检查两种主题，未全局缩放或隐藏溢出 |
| WIN-08 | 识别 MyGo 的 win32、darwin 和浏览器平台。同步工具栏、编辑器、评论提示和无障碍名称。过滤组合输入、229 键码、重复和 AltGr。保留普通文本编辑，没有新增全局 Ctrl + S。实测键盘进入需求、关闭抽屉再定位评论 |
| WIN-09 | 复用 MyGo Dialog、Shell、Clipboard、Theme 和托盘。原生 EXE 严格匹配，过滤无效 PATH，子进程无控制台，取消时调用系统 taskkill /T /F，失败则终止直接进程并限制管道等待。受策略限制时不能保证所有后代进程都结束。未扩展 Bot、编辑器或通知能力 |
| WIN-10 | 已完成本地 Go、静态页面、跨目标编译、产物验证和独立走查。窗口、设备、真实协作、真实 LFS 与签名状态见[矩阵](windows-support/compatibility-matrix.md)。测试用 CLI 包仅由测试引用 |

## 构建产物

Windows 构建使用 MyGo 的 `-platform windows/amd64 -skip-installer` 和 NSIS 3.11。默认模板的卸载会递归删除安装目录；这里限制删除范围、检查快捷方式归属、拒绝降级、保留数据库并在替换失败时尝试恢复原文件。静默安装不建桌面快捷方式。没有采用强杀运行中应用的升级方式。安装、失败恢复、同版本覆盖和卸载还需原生验证。

本地无云产物在 `dist/windows/x64/`，仅供复验，未纳入 Git。版本 0.1.2 沿用项目值，发布者按仓库组织名使用 Wipclub，无签名证书。见 [build.json](windows-support/results/build.json)、[摘要](windows-support/results/SHA256SUMS.txt)与[打包日志](windows-support/results/package-final.txt)。

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| Railmark.exe | 38,322,176 | `7d68df6c5fdb40b678e02c8c2393db01dd7530da48df07cb2813657a8cd3e09a` |
| Railmark-0.1.2-windows-x64-setup.exe | 9,738,574 | `7a8e8b910bd471ba9c792d67a06e46954a77fa9818b9209835300d9be2848549` |
| Railmark-0.1.2-windows-x64.zip | 12,943,529 | `9e75be93b0c3d75ac90f011b1e7d0648d550defb6284de811f968a6657e5e64a` |

Go 内嵌提交为 `c2915901763a93a87fae3c18a97c4cde14ff23c0`，`vcs.modified=true`。构建前工作树有 Next 自动把 next-env.d.ts 的 dev/types 改成 types 的差异，编译时还观察到 MyGo 生成的临时 .syso。已清理本工作树的生成差异。该包不作为干净 Runner 的发行凭证。重新构建有时间等差异，需用当次摘要核对。NSIS 引导程序为 x86 Unicode，所安装的是 x64 GUI 程序。

## Git 安全与交叉影响

使用临时仓库、克隆、裸远端、Worktree 和本地测试身份。UTF-8 开头文件名原先会在组装路径参数时拆断多字节字符。第一轮修订的排除规则误伤父子路径间改名，经真实仓库复现，已用完整字符的精确通配表达式替代，并测试双向重命名。严格查找避免 PATH 中的 git.exe.cmd 等双重扩展名。

Windows 用 [FILE_ID_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_id_info) 的卷序列号和 128 位文件 ID，结合登记随机值、项目、根路径、gitdir、common dir 与脱敏远端。目录身份获取失败时不给身份。Unix 保留原哈希输入。原 Git 专项保留多副本、失效不回落、重导入、分支漂移、冲突中止、票据复用、拉取后撤权和发布缺口检查。

**合并阻断**　`npm run audit:windows-git` 是独立的集成探针，不在已有 npm run ci 内。[4 项均失败](windows-support/results/lm.txt)。L 的两个方向仍把自建服务器绝对 SCP 路径与相对路径视为同一候选。M 仍把空开发分支、已配置但无法核实的上游标为通过。保留失败断言，待另一实施分支修复后合跑。没有改动 git-remote、git-resolution、release-check、签署判定、评论响应排序或修订链接业务规则。合并时重点复核 git_catalog、gitops/exec、service_git_guard、composer 与 sources 的重叠。N–P 仍由并行任务验收。

## 开发环境门禁

| 检查 | 实际结果 |
|---|---|
| [generate、ci、go test -count=1 ./...、build:web](windows-support/results/final-ci.txt) | 四份绑定一致，最长 300 行，类型检查通过，50 文件 216 项通过，Go 全量二次非缓存通过，静态导出 4/4 |
| [Windows、K、Git、讨论与交接专项](windows-support/results/targeted.txt) | Chromium 14 文件 58 项，Git 单元 6 文件 27 项。与全量重叠，不累加 |
| [定向 Go 竞态](windows-support/results/race.txt) | 主包、railmark、gitops 均通过。涵盖票据、空间重开、评论、Unicode、分支操作和拉取复核 |
| [PGlite](windows-support/results/postgres.txt) | 临时安装 0.6.3，tests/postgres 下 5 个 mjs 各回放 20 个迁移。模拟身份，无生产 URL |
| [浏览器整条路径](windows-support/results/matrix-final.txt)、[双标签与草稿](windows-support/results/tabs.txt) | 无云静态导出通过。补提、退回、确认、继续、引用回跳、并发追加、切换和刷新均复测 |
| [交叉编译](windows-support/results/platform.txt) | 设置 GOOS=windows、GOARCH=amd64、CGO_ENABLED=0 执行 go build ./... 和 go test -c -o /dev/null ./...。Linux amd64 编译通过。另有 [Windows ARM64 MyGo GUI](windows-support/results/arm64.txt)，仅编译 |
| [安装包](windows-support/results/package-final.txt) | npm run package:windows、verify:windows、shasum -a 256 -c 通过。旧元数据与 EXE 不符时[校验失败](windows-support/results/reject-stale.txt) |
| [macOS](windows-support/results/mac.txt) | npm run build:mac 生成 ARM64 应用和 10,847,744 字节 DMG。codesign --verify --deep --strict 和 hdiutil verify 通过。未公证、未实测桌面完整流程 |
| 工作流与差异 | actionlint 1.7.12、Node 脚本语法、git diff --check 通过。未在本机执行 PowerShell、GitHub Actions 或 Windows EXE |

## 独立评审与修订

### Oil UI Pro 和动效

独立看图保留队列选中态、中央结论、属性、横向时间线、抽屉和评论圆角。320 宽的个别结论末尾会单字落行，未压缩字距。初次提及图沿用了 macOS 提示，已统一模拟平台重新截取。shoot.mjs 检查三个首页无控制台错误、页面横向溢出或图片加载失败。既有卡片分组提示按设计保留。自动 Tab 扫描在整页末端记录 BODY，未据此宣称原生键盘导航合格。

[桌面动效复查](windows-support/results/final-motion.txt)、[手机检查](windows-support/results/motion-390x844.txt)、[搜索逐帧](windows-support/screenshots/search-frames.png)最终均无工具 error。首次桌面检查发现新建业务线直接消失和工作空间菜单在减少动态时仍缩放，已保留卸载前的 HeroUI 离场，并改为减少动态时只淡入淡出。沿用原有曲线，未新增全局动画。见[业务线离场](windows-support/screenshots/direction-exit.png)、[导航抽屉](windows-support/screenshots/navigation-frames.png)。HeroUI 的 transition: all、尺寸动画等静态提示保留。移动检查把设置页的标签指示器识别为弹层，实际设置 Esc 另由脚本检查。

### Oil UX

独立走查在 840 × 590 从 RM-100 追溯退回与确认，区分两个同名成员，刷新后恢复回复和普通草稿。发现属性抽屉遮住目标评论，以及从队列和搜索进入需求后焦点落到 BODY。已在抽屉退出后定位评论，切换空间后放弃旧动作，详情在焦点丢失时再聚焦标题。[新增键盘测试](../../tests/browser/windows-focus.mjs)和[复测](windows-support/results/ux.txt)确认评论在视口内，标题后的 Tab 到编辑入口。

### Standards

独立评审未发现硬性界面规范违例。已修正双重扩展名、重命名、快捷方式归属、构建来源核对和 README 的平台说明。三个静态测试入口仍有重复的本地服务代码，保留现有独立运行方式。

### Spec

独立评审指出部分安装失败后登记不一致、同名快捷方式可能被删除、构建来源可能误记。已补卸载器备份与回退、快捷方式归属和目标核对、内嵌 revision 与清单对照。原生安装脚本还需在一次性 Runner 实跑，旧注册表模拟不能代替真实历史包升级。

## 回退和下一步

按[提交记录](windows-support/results/commits.txt)在独立分支按依赖逆序回退，保留绑定客户端与 Go 服务同版。用户先完全退出、备份数据和 WebView 资料，在副本验证旧客户端可读性和增量后再切换。严禁以清库恢复。没有发布或生产数据库变更需要回滚。

下一轮按[设备清单](windows-support/compatibility-matrix.md)执行真实 Windows 及 Runner 验收，验证旧版升级、账号和设备隔离，再与 L–P 分支联合复验。未覆盖的实际系统行为不可仅凭交叉编译勾选。
