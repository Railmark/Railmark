# Windows x64 构建、安装与排查

本分支提供 Windows 10/11 x64 候选构建。原生验收进度见[验证矩阵](review/windows-support/compatibility-matrix.md)。ARM64 仅做编译探测。

## 获取与安装

1. 在已有此工作流的分支上，用 GitHub Actions → CI → Run workflow 选择 `windows-x64` 或 `both`。运行成功后，从该次任务下载 `railmark-windows-x64-unsigned-candidate` 并解压。附件保留 14 天。macOS 使用独立附件。工作流未进入默认分支时，GitHub 可能不显示手动入口。
2. 在解压目录打开 PowerShell，用下面的命令核对全部文件。摘要应来自可信构建。摘要与程序一起被替换时，单靠本地校验不能证明发布者身份。
3. 确认已安装 [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。管理员可参照 [Microsoft 分发说明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)预装。用本地 Git 时，请安装 [Git for Windows](https://gitforwindows.org/) 并让 `git.exe` 可从 PATH 访问。
4. 运行 `Railmark-<版本>-windows-x64-setup.exe`，默认安装在 `%LOCALAPPDATA%\Programs\Railmark`，仅当前用户可用。选择独立、可写的应用目录。开始菜单提供入口，完成页可选桌面快捷方式。无证书版本可能被 SmartScreen 提醒或拦截，不要关闭保护。来源不明时停止安装，联系管理员取得认可的构建。
5. 也可解压内层 ZIP 后运行 `Railmark.exe`。便携程序仍使用当前用户的数据目录，与安装版共享数据。不要同时启动不同版本。

```powershell
Get-Content .\SHA256SUMS.txt | ForEach-Object {
  $expected, $name = $_ -split '  ', 2
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $name).Hash -ne $expected) {
    throw "Checksum mismatch for $name"
  }
}
```

## 使用与升级

- 系统标题栏负责移动、缩放、贴靠和关闭。重复启动请求唤起原窗口。关闭最后一个窗口或从托盘退出。按 Ctrl + K 搜索，Ctrl + 逗号打开设置，Ctrl + Enter 发送评论或提交已有快捷提交的表单。Enter 换行，提及列表打开时先选中候选。未新增全局保存快捷键。
- 升级前保存输入、退出应用，备份下表中的数据。运行新安装包，保留原安装路径。同版本会替换应用文件，较旧版本会被拒绝。程序或卸载器被占用时先退出占用进程再试。卸载请用系统设置中的“应用”，不会主动清理数据库、WebView2 用户资料或工作目录。
- 如果启动失败，先检查 WebView2 和日志。数据库迁移失败时停止反复尝试，完整复制数据目录，保留同名 WAL、SHM 文件和对应版本信息。仅在隔离副本中恢复、核对旧版本、评论和交接历史。不要删除数据库或直接用旧程序打开已迁移的原库。

| 路径 | 内容 |
|---|---|
| `%LOCALAPPDATA%\Railmark\Data` | 登记库 `railmark-catalog.sqlite3`、登记副本 `railmark-directory-copy.sqlite3`、按工作区 UUID 命名的 `.sqlite3`、`desktop.lock`、旧数字库、CLI 副本及本地配置。提供商配置可能含明文密钥，写入时设当前用户专属 ACL |
| `%LOCALAPPDATA%\Railmark\WebView2` | 默认 WebView2 用户资料，保存资料选择提示、主题、设备绑定与登录状态。清除后需重新选择原资料并核对 Git 绑定。评论草稿沿用会话存储，不保证关窗后保留 |
| `%APPDATA%\Railmark` | MyGo 窗口状态，启动失败时尝试写入 `logs\last-startup-error.log` |
| 用户临时目录 | 临时任务及 CLI 中间文件，不用于保存工作区 |

## 首次升级与资料恢复

1. 关闭所有实例后备份完整 Data 目录和 WebView2 资料。macOS 使用 MyGo 的 UserData 目录。登记副本只保护名册映射，无法代替业务库备份。
2. 原有 `railmark.sqlite3` 和 `railmark-team-<id>.sqlite3` 不会自动挂载。选择“恢复旧版工作区”会将旧库复制到新文件，在副本上完成迁移。人员和小队从 SQLite 恢复，团队按原编号显示。为避免错误归属，不从缺乏身份凭证的旧 WebView 名册导入名称、邀请或工作流。原始文件仍保留。
3. 浏览器资料被清除后，按团队列表、创建时间和标识选择原资料。选择“新建空白资料”会创建独立的个人空间。之后可在工作区设置的外观页选择“下次启动时选择本地资料”，保存并完全退出后再重开。
4. 若只有一份登记信息有效，选择“恢复登记”会校验全部对应数据库，再恢复名册。版本相同但内容冲突时，停止写入并核对成套备份。若检测到登记文件物理损坏，“保留损坏文件并重新检查”会把已确认损坏的登记文件移到 Data 下的 damaged-* 目录。有日志文件或占用时请先备份检查。两份映射都无法使用、UUID 文件丢失或身份不符时，不要手工换名或拼接其他人的名册。
5. 新版的数据库和原数字库不会同步。回退前保存新版副本和升级后增量，在另一份备份中测试旧客户端。不要在同一目录交替运行不同代的客户端，也不要删除锁文件尝试强行双开。

## 开发和打包

使用 Node.js 22.6+、npm、Go 1.27.3+、Git 和带 ZIP 支持的 bsdtar。Windows 打包需 NSIS 3.11+（CI 用 Chocolatey），macOS 可安装 `makensis`。Go 应用无需 CGO、MSVC 或额外 Windows SDK。Windows 的自动化测试使用 Git for Windows 的 sh 运行已有测试脚本，非默认位置可设置 `RAILMARK_TEST_SH` 指向其 usr/bin/sh.exe。业务进程只查找原生 EXE，单独的 npm CMD 包装脚本不会被视作可运行工具。

```sh
npm ci
npm run generate
npm run build:windows
npm run package:windows
npm run verify:windows
```

- `npm run ci` 和 `npm run package:windows` 都运行 `npm run audit:windows-git`，失败会阻止候选包生成。正式工作流只收集已通过检查的候选目录。
- 单独的 `npm run package:windows:test` 可在排障时生成离线未签名测试包，文件名带 test，build.json 标记 isolated-test，目录为 `dist/windows/test-x64/`。执行 `node scripts/windows/package.mjs --verify --test-only` 校验。仅输出目录与标记隔离，应用与安装器仍共享正常安装位置及本地资料。只在一次性用户或虚拟机运行，不进入发行附件。
- 在 Git 检出目录执行。仅需安装包可省去单独的 `build:windows`。开发运行 `npm run dev`，无云回归先构建 `npm run build:web`，再执行 `npm run test:windows` 和 `npm run test:desktop-profile`。Windows 和 Linux 测试先用 `npx playwright install --only-shell chromium`，macOS 脚本使用 Chrome。
- `mygo.config.ts` 读取 package.json 的 `version` 和 `author`。使用三段数字版本。执行 `go tool mygo build -platform windows/amd64 -skip-installer`，再用项目 NSIS 脚本打包。只分发 dist/windows/x64 下的应用、安装包、ZIP、build.json 和 SHA256SUMS.txt。不要用原始 MyGo 默认安装器替代，默认模板会递归删除用户选定目录。
- 发布用构建应从干净检出开始。构建工具会生成 Next 类型入口和临时 Windows 资源，Go 可能记录 `vcs.modified=true`。核对编译时的提交与原始工作树。校验命令检查摘要、ZIP 内容、源版本、PE 和元数据，CI 另比对 GITHUB_SHA。
- 未显式设置环境时 Windows 包默认为无云模式。构建云端模式时只向构建进程显式提供 `NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。Next 会把公开值编入静态资源。不要传入服务端密钥，禁止添加本地数据库和 .env 文件。桌面生产页使用 `http://mygo.localhost`，开发页与生产页使用不同来源。
- 可在可信 Windows 签名环境把 `RAILMARK_SIGN_TOOL` 指向签名工具的绝对 EXE 路径。它仅接收一个目标路径，自行处理凭据及时间戳，失败须返回非零。打包脚本对主程序、安装包使用 Get-AuthenticodeSignature 验证。卸载器未单独签名。当前工作流不接收签名凭据。

## Git 与平台边界

优先使用本地磁盘。导入前用 `git --version` 验证可执行文件。未找到时检查 PATH、Program Files 或当前用户 Programs 下的 Git\cmd，安装后重启应用。需要交互认证时先在终端完成 Git Credential Manager 或 SSH 配置。应用禁止终端提示，不代管凭据。

- 盘符、UNC 和 file URL 不用于云项目远端。多个克隆先选副本。目录移动、原地替换、远端变化或重新导入后请重新检查绑定。网络共享和长路径取决于 Git、底层文件系统和访问权限。无法核对卷与文件 ID 时停止写入，不建议把 SQLite 放到共享目录。
- 本地展示按 Git 工作树读取，保留仓库自身换行配置。部分操作原已禁用 hooks，含推送；依赖 LFS pre-push hook 的项目请用已配置 LFS 的外部 Git 客户端完成推送并核实对象。已被旧版去掉前导斜杠的自建 SSH 地址无法从字符串自动还原，请对照实际 origin 重新填写并核对绑定。未绑定开发分支或已配置但无法核实的上游均需人工处理。详见[稳定性整改报告](review/2026-12-17-windows-stability.md)。
