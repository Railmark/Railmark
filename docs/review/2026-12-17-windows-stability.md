# Railmark Windows 稳定性整改与复验

2026-12-17 · `codex/railmark-windows-support` · [构建和恢复](../windows.md) · [验收矩阵](windows-support/compatibility-matrix.md) · [代码文件清单](windows-stability/results/files.txt)

**结论**　W1–W5 的本地整改已完成，可以交回独立复审。未在 Windows 设备或 GitHub Runner 运行，不能据此批准正式试点。Windows x64 候选包未签名。本轮没有远端推送、合并、发布、生产数据库变更或真实业务仓库操作。

## 基线

进入独立 Worktree 时 HEAD 为 `554cfa00402434220a98be11088772c980f1e3dc`，分支正确，工作树和暂存区干净。主工作树保持在 `37206d8`，原有四项未跟踪内容保留。核对了本地与远端分支、工作树和近期记录，没有可复用的 L/M 修订。阅读了独立审查包、原实施记录、计划、设计规范和 Next 16.4.6 的静态导出与客户端组件文档。复现使用该基线的临时导出和独立包 replay 夹具。

## W1 · 桌面资料与 SQLite 隔离

**复现**　[原 Desk 回放](windows-stability/results/w1-before.txt)中，新名册的团队 108、成员 115 读取了支付团队原需求和评论。浏览器名册从固定序号重建，原服务按数字直接打开数据库，并将调用方传来的名册覆盖到 local_actors 和 local_squads。SQLite 文件完好也无法证明团队身份。

**新模型**

- 每个本机资料有独立 UUID 和修订号，每个工作区另有 UUID。个人空间仍为业务编号 1。桌面新团队的数值 ID 来自 UUID 的安全整数部分，只承担界面关联。决定数据库归属的是资料中的映射和库内 desktop_space 登记。测试刻意让两份资料重复使用相同团队和成员编号。
- Windows 继续使用 LocalAppData 下的 Railmark/Data，macOS 使用 MyGo UserData。railmark-catalog.sqlite3 保存完整本机名册、团队、人员、小队、工作流、邀请及上次选中的工作区。railmark-directory-copy.sqlite3 保存登记副本。两份小库用 SQLite [ATTACH 事务](https://www.sqlite.org/lang_attach.html)一起提交，保持回滚日志模式。业务库仍按 UUID 分文件并使用 WAL。
- 登记时先独占新文件、完成初始化和身份写入，再提交资料映射。打开已有库时拒绝空键、未知键、替换、丢失或指向链接的文件。读取规划时核实当前空间和 UUID，人员、小队仅取自已登记的名册。WebView 只保存资料选择提示，选择失败可重试，缓存写满仍可进入。普通 Web 继续按标签页隔离，云端 Git 仍只连接当前资料的个人库。
- 资料更新比较修订号。快速切换串行落盘，异步读取晚到时检查空间代数并丢弃旧结果。改名和离职沿用原规划事务，按工作区缓存已提交的独立快照，避免后续名册更新重新启用离职人员。保留历史成员编号和同名成员，拒绝重复编号及跨空间错配。

**升级与恢复**

1. 首次启动有旧库时，明确选择恢复或另建。旧版个人库 railmark.sqlite3 和团队库 railmark-team-数字.sqlite3 通过只读连接及 [VACUUM INTO](https://www.sqlite.org/lang_vacuum.html)复制。迁移只在副本执行，保留需求、版本、评论、交接、签署、项目、目录和 Git 登记表。已有成功导入标记时重复恢复返回原资料。
2. 使用旧库中的人员、小队和历史引用，结合评论提及、规划记录及业务表预留已删除人员与小队编号。浏览器最多提示上次选择的编号，不据其给旧团队命名或导入邀请、工作流。旧团队名按编号显示。原 WebView 缓存和原库保留。旧版已经错误覆盖的关系无法自动反推，需核对历史备份。
3. 清空 WebView 后从[已有资料列表](windows-stability/screenshots/profile-selection.png)重连，或新建独立空白资料。在外观设置可选择下次启动切换本地资料。一个进程只附着一份资料。
4. 缺失、损坏或过时的登记信息需明确选择恢复，逐库验明身份并保留原记录。只在用户选择后将确认损坏的登记文件移入 damaged-* 备份目录。权限、占用和未处理日志不会被当成可删除数据。同修订内容分叉、两份均不可用或发现无映射业务库时，保留原文件，按成套备份核对。失败或中断可能遗留未登记副本，它们不会被自动挂载。

**回归**　[SQLite 与资料测试](windows-stability/results/spaces.txt)覆盖相同编号、同名、旧库出错重试、重复恢复、缺失文件、替换、登记损坏和版本分叉。[Desk 复测](windows-stability/results/native-unit.txt)覆盖晚到读取、跨团队评论和重开。新增浏览器回放曾发现新建团队丢失资料修订，[修复前记录](windows-stability/results/bridge-red.txt)显示身份校验拒绝了切换。修复后 [test:desktop-profile](windows-stability/results/final-ui.txt) 通过正式静态页面、测试管道和真实临时 Go Desk、SQLite 完成创建、保存需求和评论、重启、损坏缓存、隔离新团队和找回原评论。它模拟 MyGo 传输，不调用真实 WebView2。

## W2 · Git 与出包门禁

[原 4 项均失败](windows-stability/results/w2-before.txt)。SCP 冒号后的根斜杠被解析器丢弃。修复后保存和展示保留该斜杠，匹配和手动选择复核均区分登录目录相对地址与根路径。自建 ssh URL 按绝对路径绑定，保留已有端口、凭据过滤、GitHub 大小写和多副本规则。已被老版本保存成相对路径的资料无法可靠推断原意，需对照 origin 重新核实。

原发布检查把空分支的 HEAD 当作交付依据，也没有检查上游是否可核实。现在空开发分支显示未检查，已配置但状态未知的上游显示风险，保留人工接受风险发布。原独立文件未改，[4 项和 Git 专项均通过](windows-stability/results/w2-after.txt)。未更改 N、O、P 的签署规则、评论返回顺序或修订链接。

`npm run ci`、Windows 候选打包和手动 macOS 工作流均执行 Git 专项。把新门禁用于一次性基线副本，[命令在 4 个断言处失败](windows-stability/results/blocked.txt)，退出码 1，没有创建 build 或 dist。手动 Windows 上传还要求结构校验、布局、临时数据库和原生冒烟均成功。工作流只上传候选包，不发布正式版本。单独的 [测试包](windows-stability/results/test-only.txt)带 isolated-test 标记，离线、未签名，仅隔离输出，使用一次性系统账号运行。

## W3 · 原始路径

[独立脚本](windows-stability/results/w3-before.txt)复现两个付款文件在未跟踪、未暂存、已暂存三种状态下都显示了另一个文件。根因是预览在匹配前裁掉空白并替换分隔符。改为只校验 Git 原始相对路径，逐文件列出未跟踪内容，精确核对当前文件、目录边界和链接。拒绝编码错误、别名、路径遍历及过期差异。保留嵌套重命名和中文特殊字符测试。[原脚本已直接纳入 gitops 并通过](windows-stability/results/w3-after.txt)。

## W4 · 单实例与唤起

MyGo 0.9.1 的 [single_instance.go](https://github.com/egoist/mygo/blob/v0.9.1/single_instance.go) 无法监听时可能返回 true。[原依赖双进程测试](windows-stability/results/w4-before.txt)在 macOS 临时目录不存在时得到两个主实例。依赖行为本身未变。

Windows 改为启动前在同一 Data 目录用 [LockFileEx](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-lockfileex) 独占首字节。成功才继续，已有实例时通过该文件记录的 PID 发送命名事件，申请前台权限并恢复原窗口，失败走诊断并停止。锁文件常驻，是否持有取决于系统句柄。正常关闭数据库后释放，进程异常终止由系统回收。macOS 正常应用入口不启用这道 Windows 锁。

[临时进程回归](windows-stability/results/w4-after.txt)在 macOS 使用系统文件锁验证中文长路径、临时目录异常、连续竞争、异常退出和重启。Windows 代码交叉编译。工作流用便携程序唤起已最小化的安装版并检查同一窗口重新活跃。实际 Windows 前台权限、跨登录会话和唯一业务库持有 PID 仍需设备证明。

## W5 · 高缩放和焦点

[原公式](windows-stability/results/w5-before.txt)将最小高度固定为 590，三个样本分别超出 24、14、50 DIP。MyGo 的 WorkArea 已扣除任务栏，默认 Bounds 包括系统标题栏和边框。初始外框及最小尺寸按可用逻辑尺寸收缩，首次恢复和显示器变化时按实际覆盖显示器重新限定边界。过渡期间不干预最大化、全屏或普通拖动。见[八组矩形测试](windows-stability/results/w5-after.txt)与[截图矩阵](windows-support/compatibility-matrix.md)。

Oil UI Pro 独立看图发现 200% 模拟窗口下首屏渐隐遮住答案，低高度主滚动区已缩短至 6 px。保留字体、圆角、三栏降级和评论布局。Oil UX 在 879 × 400 走查确认引用跳转、同名提及、抽屉和草稿可用。弹窗内 Ctrl + K 会打开第二层并丢失输入焦点，[失败](windows-stability/results/modal-red.txt)后改为在对话框内不触发全局搜索和设置，[定向测试通过](windows-stability/results/modal-green.txt)。矩阵额外验证转确认表单保留键盘输入。Oil Motion Effect [逐帧检查](windows-stability/screenshots/search-motion.png)没有 error，原组件的 transition: all 和尺寸动画提示保留。

## 本地结果与候选包

| 命令或项目 | 结果 |
|---|---|
| [generate、ci、非缓存 Go、Web 构建](windows-stability/results/gates.txt) | 4 份绑定一致，静态导出 4/4。最长源码 300 行 |
| [最终 CI 与独立断言](windows-stability/results/final-ci.txt) | 54 文件 223 项，另有独立 Git 4/4。K、评论、交接、工作区、快捷键与绑定定向回归 13 文件 60 项，与全量不累加 |
| [Go race](windows-stability/results/race.txt) | 6 包通过，临时 HOME，core.autocrlf 和 core.ignorecase 均为 true |
| [交叉编译](windows-stability/results/platform.txt) | Windows amd64 应用、全包测试目标、go vet，Linux amd64 编译和本机 vet 均通过 |
| [PGlite 0.6.3](windows-stability/results/postgres.txt) | 5 套各 20 个迁移，临时库和模拟身份 |
| [网页与资料回放](windows-stability/results/final-ui.txt) | 23 组视口、46 次深浅测量，检查区域无横向超出及时间线纵滚动。[双标签和未保存草稿](windows-stability/results/ui.txt)通过 |
| [Windows 包](windows-stability/results/final-pack.txt) | x64 PE、资源、安装器结构、ZIP 解压比对、提交与摘要校验通过。actionlint 1.7.12 及 Node 脚本语法通过 |
| [macOS](windows-stability/results/mac.txt) | ARM64 应用和 DMG，codesign 与 hdiutil verify 均通过 |

0.1.2 未签名候选包的构建提交为 `93f3643`。Go 标记 modified=true，构建时存在 Next 自动生成的类型入口差异及 MyGo 临时资源。生成差异已清理。该记录仅供核对本地构建。文件位于 dist/windows/x64，二进制未纳入 Git。见 [build.json](windows-stability/results/build.json)和 [SHA256SUMS.txt](windows-stability/results/SHA256SUMS.txt)。

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| Railmark.exe | 38,404,608 | `a9f7de1292fd58a3cd21cbf0c890624724be651ba89eeb7662a2e12467471a0d` |
| Railmark-0.1.2-windows-x64-setup.exe | 9,768,396 | `a30fee573ff284d604c1fec81b092fdd38b356b8aee73445c49f98ddfaee8446` |
| Railmark-0.1.2-windows-x64.zip | 12,983,794 | `530f7b9b5234a7c0917fe0f3ed23e2fe83c4346955fe958bf144a338b95fe1e4` |

## 独立复验与回退

请在一次性检出内按[Windows 说明](../windows.md)准备依赖，保持无云配置，清空签名与远端构建相关环境变量。独立包原始脚本只在 554cfa0 临时副本运行。新接口已要求 UUID，当前分支使用下列回归，避免直接覆盖新测试。

```sh
npm ci
npm run generate
npm run ci
npm run audit:windows-git
go test -count=1 ./...
go test -race -count=1 ./internal/desktop/... ./internal/railmark ./internal/gitops ./internal/automation/workspace ./internal/spaces ./internal/instance
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o /dev/null ./...
npm run build:web
npm run test:desktop-profile
npm run test:windows
npm run package:windows
npm run verify:windows
npm run build:mac
git diff --check 554cfa0..HEAD
```

PGlite 另在临时目录安装 @electric-sql/pglite@0.6.3，依次执行 `node tests/postgres/<脚本>.mjs <临时目录>`。原生复验按[设备清单](windows-support/compatibility-matrix.md)在 Windows 10/11 隔离用户下执行。当前未实测安装、真实旧包升级、失败回退、卸载保留、WebView2 故障、Git for Windows、ACL、NTFS、托盘、多屏、真实输入法或 AltGr。Windows Runner 脚本的旧登记模拟不能替代真实旧包。云端双账号与撤权传播未验证。

回退前完全退出并备份 Data 和 WebView2，核对两份登记库、UUID 库和原数字库。旧程序无法读取新增 UUID 库，恢复以前版本请在隔离副本中使用匹配的旧版名册与旧库，另行保留升级后的增量。不得清库或在同一目录交错运行两代写端。代码按下表逆序评估回退，Go 和生成绑定必须同版。

## 提交与最终工作树

| 提交 | 范围 |
|---|---|
| 0360284 | W1 资料、工作区登记和旧库复制迁移 |
| cee83dc | W2 SSH 路径与发布证据 |
| 0818b82 | W2 出包门禁与隔离测试包 |
| b0c31e1 | W3 原始文件路径和独立回归 |
| af9a811 | W4 Windows 数据锁和唤起 |
| 7a83c34 | W5 DPI、工作区尺寸和窗口恢复 |
| 15f3a16 | W1 登记副本、历史编号及离职状态 |
| 97e3987 | W1 正式页面和临时桌面服务集成 |
| c41e547 | W5 低高度渐隐 |
| 93f3643 | W5 弹窗快捷键 |
| 7ae4827 | 构建与恢复说明、证据和矩阵 |
| 本报告提交 | docs(review) 记录 W1–W5 修复与独立复测入口 |

完整哈希可用 `git log --reverse --oneline 554cfa0..HEAD` 核对。最终 `git status --short --branch` 仅显示 `## codex/railmark-windows-support`，无暂存、未提交或未跟踪项。`git diff --check` 及提交区间检查均通过。
