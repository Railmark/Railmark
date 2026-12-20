# Railmark

[English](./README.md) | 简体中文

Railmark 是面向 macOS 的**本地版本、需求与 Git 工作台**，提供 Windows x64 候选构建（Go + MyGo + SQLite），并配套**可选的云端团队与多 Bot 控制面**（Next.js 静态导出 + Vercel + Supabase）。产品聚焦版本排期、需求交付、本地 Git 分支核对与本地 CLI Bot 编排——刻意不做聊天室与 Wiki。

Railmark 启动时按电脑的首选语言顺序匹配简体中文或英文，网页版使用浏览器语言。中文各地区均显示简体中文，没有匹配项时使用英文。更改语言后请重新启动客户端或刷新网页。已保存的工作区内容保留原文。

---

## 核心能力

### 1. 版本规划、需求与子需求追踪
- 以 **版本（Version）** 为单位拆解 **需求（Requirement）** 与 **子需求（Sub-issue）**，维护问题编号、状态、优先级与负责人。
- 在 **前端** 与 **后端** 交付分组中关联一个或多个项目仓库，维护预期开发分支、目标合入分支与推进日志。
- 发版前一键执行 **发布核查（Release Check）**，提前暴露分支不一致、未提交改动或跨版本重复绑定风险。

### 2. 本地 Git 检查与分支生命周期
- 从任意项目行或需求交付项直接打开 Git 面板：查看当前分支、工作区改动、Stash、上游跟踪状态、提交历史与 Diff（`react-diff-view`）。
- 导入本地目录时自动探测仓库 Remote、默认基准分支、分支前缀与默认校验命令。
- 自动高亮当前分支与预期开发分支不符、以及跨版本重复绑定等异常。

### 3. 原子化小团队、成员与 Bot 编排
- **多对多原子化组织（`组织与 Bot`）**：支持在同一团队内自由创建 **小团队（Squad）**、管理 **真实/占位成员**（支持先占坑指派、后扫码/链接认领）并配置多类 **Bot 机器**。
- **零摩擦邀请认领**：生成 `?invite=<token>` 专属邀请链接，支持在邮箱或 OAuth 登录跳转后自动保留凭证并一键认领席位。
- **多引擎 Bot 精细配置**：支持 `codex`、`claude`、`opencode`、`gemini`、`cursor`、`grok` 与 `custom` 引擎，可配角色预设、模型覆盖、思考强度（`off` / `low` / `medium` / `high` / `xhigh`）、自定义命令与内置/自定义 Skills。
- **可视化编排画布**：基于 `@xyflow/react` 编排「触发器 → Bot 执行 → 人工验收」流转节点。

### 4. AI 文档导入与本地 CLI 自动化
- 新建需求时点击标题栏 **AI 解析文档**，读取钉钉文档、网页链接或粘贴正文，使用 Codex 或 Claude Code 生成草稿；预览后点击 **填入空白字段** 返回表单，选择版本与本地项目即可创建需求。
- **钉钉在线文字文档**（`alidocs.dingtalk.com/i/nodes/…`）：需安装 [钉钉 DWS](https://github.com/DingTalk-Real-AI/dingtalk-workspace-cli)，在终端执行 `dws auth login --device` 完成登录，并通过 `dws auth status` 核对当前组织（账号需具备文档查看权限）。
- **需登录的网页链接**（如云效需求）：优先通过沙箱外的 **Ego Lite**（`ego-browser`）读取——每次新开临时任务空间等待页面渲染后提取正文并自动关闭，直接复用你在 Ego Lite 中的登录态，无需配置令牌；若页面要求登录，会直接提示先在 Ego Lite 中登录而不再转交 CLI。
- **公开网页兜底**：当 Ego Lite 未安装或未能读取时，再交给 **AI 设置** 中选定的 CLI 读取公开网页（Codex 加载 `~/.codex/config.toml` 中的 MCP 服务器并开启联网搜索、不开放 shell；Claude Code 加载用户配置与 MCP，仅开放内置 `WebFetch` 与 `WebSearch`）。两种方式都失败时会分别给出错误原因，也可改用 **粘贴正文**。
- **启动与环境诊断**：顶部 **网页读取** 设置页会展示 Ego Lite 就绪状态、安装指引与「重新检测」；**AI 设置** 会自动检测本机 CLI（默认使用已登录的 [Codex CLI](https://learn.chatgpt.com/docs/non-interactive-mode)，[Claude Code](https://code.claude.com/docs/en/settings) 沿用用户配置与 `ANTHROPIC_*` 网关；从 Finder 启动时也会检测 Homebrew、`~/.local/bin` 与 ChatGPT.app 自带的 Codex）。
- **独立副本 CLI 代码自动化**：需求保存后，从详情页打开 **CLI 自动化**，选择已绑定本地开发分支的关联项目即可在独立副本中执行修改；结果页展示基准提交与变更文件，并支持在系统文件管理器中打开副本核查，测试、提交与推送均由你核查后自主执行。

### 5. 三种运行模式
- **桌面端（本地模式）**：原生 MyGo 桌面外壳，数据存储在本地 SQLite，提供完整的本地 Git 与 CLI 自动化能力。
- **云端团队模式（Supabase）**：通过 Supabase Auth、Postgres 与 RLS 同步团队、小团队、成员、Bot、编排流、版本、项目、需求与日志。
- **Web 预览模式（Vercel / 浏览器）**：纯静态 Next.js 导出产物，未登录时使用浏览器 `localStorage` 本地存储兜底运行，登录后可无缝切换至云端团队。

---

## 技术栈

- **前端**：Next.js 16（`output: 'export'`）、React 19、TypeScript、HeroUI v3（`@heroui/react`、`@heroui/styles`）、Tailwind CSS v4 + SCSS Modules、Zustand 5、`@xyflow/react`、`react-diff-view`、`react-markdown`
- **桌面端与本地后端**：Go（`>= 1.27.3`）、`github.com/egoist/mygo`、SQLite（`modernc.org/sqlite`）、本机 `git`
- **云端控制面**：Supabase（`@supabase/supabase-js`、Postgres + Auth + RLS）、Vercel 静态托管
- **测试与工程规范**：Vitest 5（`unit` 单元测试 + `@vitest/browser-playwright` 真实 Chromium 浏览器测试）、`go test`、单文件 300 行上限校验

---

## 快速开始

### 环境要求
- **Web 模式**：Node.js `>= 22`、npm
- **macOS 桌面端**：macOS（Apple Silicon / Darwin）、Go `>= 1.27.3`、Node.js `>= 22.6`、本机 `git`
- **Windows x64 候选版**：目标为 Windows 10/11，需要 WebView2 Runtime，本地 Git 操作需要 Git for Windows。正式验收待完成，详见 [Windows 构建与安装](docs/windows.md)和[验证矩阵](docs/review/windows-support/compatibility-matrix.md)。

### Web 本地开发（浏览器 / 云端模式）

```sh
npm ci
cp .env.example .env.local   # 可选：填入 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm run dev:web
```

启动后访问 `http://127.0.0.1:3419`。不配置 `.env.local` 时会自动降级为浏览器本地存储模式运行。

### 桌面端开发（完整本地 Git 与 CLI 能力）

```sh
npm ci
npm run generate
npm run dev
```

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run dev` | 启动 MyGo 桌面端开发模式 |
| `npm run dev:web` | 在 `127.0.0.1:3419` 启动 Next.js 开发服务 |
| `npm run generate` | 重新生成 MyGo TypeScript 绑定文件（`lib/mygo*.ts`） |
| `npm run build` | 打包 Apple Silicon macOS DMG 安装镜像（`build/darwin-arm64/`） |
| `npm run build:mac` | 沿用现有 macOS 构建入口 |
| `npm run build:windows` | 构建静态资源和 x64 桌面程序 |
| `npm run package:windows` | 在 `dist/windows/x64/` 生成应用、NSIS 安装包、ZIP、元数据和 SHA-256 |
| `npm run verify:windows` | 复核程序内嵌提交、PE 资源、压缩包和摘要 |
| `npm run audit:windows-git` | 独立核对 SSH 路径身份和发布检查 |
| `npm run package:windows:test` | 在 dist/windows/test-x64/ 单独生成离线、未签名的测试包，只在一次性系统用户下使用 |
| `npm run test:desktop-profile` | 在正式静态页面与临时 Desk、SQLite 之间回放桌面资料恢复 |
| `npm run test:windows` | 在无云静态导出上运行 Chromium 布局与交互回归 |
| `npm run build:web` | 导出前端静态产物到 `out/` |
| `npm run check:source` | 检查全部源码文件是否满足 `<= 300` 行限制 |
| `npm run typecheck` | 执行 `tsc --noEmit` 类型检查 |
| `npm run test` | 运行 Vitest 单元测试与 Chromium 浏览器测试 |
| `npm run ci` | 依次执行 `check:source`、`typecheck`、`audit:windows-git`、`test` 与 `go test ./...` |

---

## 云端部署（Supabase + Vercel）

### 1. 环境变量
复制 `.env.example` 为 `.env.local`（或在 Vercel 项目环境变量中配置相同键值）：

```ini
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
```

### 2. Supabase 数据库与鉴权配置
按文件名顺序执行 `supabase/migrations/` 下的全部 SQL 迁移：
1. `202612100001_teams_actors_workflows.sql`
2. `202612100002_workspace_cloud_tables.sql`
3. `202612100003_squads_atomic_composition.sql`
4. `202612100004_advisor_fixes.sql`
5. `202612100005_cloud_hardening.sql`
6. `202612100006_hardening_indexes.sql`
7. `202612130001_bot_config_and_engines.sql`

进入 **Supabase Dashboard → Authentication → URL Configuration**：
- **Site URL**：`https://your-app.vercel.app`
- **Redirect URLs**：
  - `https://your-app.vercel.app`
  - `https://your-app.vercel.app/**`
  - `http://127.0.0.1:3419`
  - `http://127.0.0.1:3419/**`

如需开启 **GitHub / Google OAuth**，在 **Authentication → Providers** 填入对应应用的 Client ID / Secret，并将 OAuth 回调地址设为：

```text
https://your-project-ref.supabase.co/auth/v1/callback
```

### 3. Vercel 部署参数
- **Framework Preset**：`Next.js`
- **Install Command**：`npm ci`
- **Build Command**：`npm run build:web`
- **Output Directory**：保持默认（`.next`，即使 `next.config.ts` 使用了 `output: 'export'` 也应保留默认，以便 `@vercel/next` 读取 `routes-manifest.json` 并正确发布静态导出页面）
- **访问保护**：若希望同事无需登录 Vercel 即可直接打开 `?invite=<token>` 邀请链接，请关闭 Vercel SSO Protection（或绑定自定义域名）；业务数据隔离由 Supabase Auth + RLS 保障。

---

## 打包与 CI

- **本地打包 Windows**　在安装 NSIS 后依次执行 `npm ci`、`npm run generate`、`npm run package:windows`。核对可信来源的摘要后，以当前用户运行安装程序。覆盖前请退出 Railmark 并完整备份 Data。升级时选择“恢复旧版工作区”可从数字旧库复制迁移。WebView 资料丢失后请选择原资料，“新建空白资料”会另建独立数据库。卸载默认保留数据。
- **本地打包 macOS 安装包**：
  ```sh
  npm run build
  ```
  Apple Silicon 安装镜像生成在 `build/darwin-arm64/`。打开 DMG 后将 `Railmark.app` 拖入「应用程序」即可。
- **GitHub Actions（`.github/workflows/ci.yml`）**：
  - 每次 `push` 和 `pull_request` 会在 `ubuntu-latest` 上运行 `npm run ci` 与 `npm run build:web`（本地 `npm run ci` 不包含前端构建，不会覆盖本机 `out/`）。
  - Windows 同步执行原生检查。手动打开 **Actions → CI → Run workflow**，选择 `windows-x64`（默认）、`macos-arm64` 或 `both`。成功后在该次运行下载相应的 `railmark-windows-x64-unsigned-candidate` 或 `railmark-darwin-arm64` 附件。工作流不发布 Release。

---

## 目录结构

```text
├── app/                     # Next.js App Router 入口与全局样式
├── components/
│   ├── automation/          # AI 文档解析、CLI 自动化、Ego Lite 环境诊断
│   ├── editors/             # 版本、需求与项目编辑抽屉/表单
│   ├── ui/                  # HeroUI v3 薄封装基础组件
│   └── workspace/           # 概览、版本、需求、项目、Git 面板、组织与 Bot 管理页面
├── internal/
│   ├── model/               # 共享领域结构体与值工具
│   ├── gitops/              # 纯本地 Git 检查、Diff、Stash 与分支生命周期
│   ├── store/               # SQLite 持久化分包（sqlite、workspace、settings、version、project、requirement）
│   ├── railmark/            # Store 薄组合门面与跨领域集成测试
│   └── automation/          # 门面与 cli、bot、document、workspace 子包
├── lib/
│   ├── cloud/               # Supabase 客户端、云端仓库、邀请会话、Bot 目录与模型配置
│   └── ...                  # 统一工作台适配器、Store、Git 工具与 MyGo 生成绑定
├── scripts/                 # 源码单文件 300 行长度校验脚本
├── styles/                  # 全局 SCSS tokens、主题、动效与基础样式
├── supabase/migrations/     # 按序执行的 Postgres + RLS 云端迁移脚本
└── tests/                   # Vitest 单元测试与 Chromium 浏览器集成测试
```

---

## 界面与工程规范

- **HeroUI v3 官方主题优先**：按钮、表单、表格、标签、菜单、弹窗与抽屉优先直接组合 HeroUI v3 原生组件（`Card`、`Tabs`、`Chip`、`Checkbox`、`Button`、`ListBox`、`Table` 等）及其官方圆角与状态；页面专注布局与信息层级。Git Diff、拖拽分割面板与流程图保留各自领域组件。
- **单文件 300 行上限**：所有 `.go`、`.ts`、`.tsx`、`.jsx`、`.mjs`、`.css`、`.scss`、`.sql` 文件均受 `npm run check:source` 校验，超过 300 行将直接拦截 CI；前端按模块拆分组件与 `.module.scss`。
