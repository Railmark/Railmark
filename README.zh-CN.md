# Railmark

[English](./README.md) | 简体中文

Railmark 是面向 macOS 与 Windows x64（候选构建）的**本地优先版本、需求、审批与 Git 工作台**（Go + MyGo + SQLite），配套**轻量云端协同账本**（Next.js 静态导出 + Vercel + Supabase Auth / Postgres / Realtime）。产品聚焦版本排期、需求讨论、产品拍板交接、本地 Git 核对与本机智能体编排，不做聊天室和 Wiki。

在 `1.0.0` 版本中，云端与本机职责划分清晰：

| 边界 | 负责内容 | 不包含 |
| :--- | :--- | :--- |
| **轻量云端（Supabase）** | 账号与团队、需求讨论与站内通知、产品确认/审批交接、内置 Bot 流程状态（含 90 秒互斥执行租约与脱敏摘要） | 线上托管 Agent 算力、云端 LLM 推理、云端代码沙箱 |
| **开发者本机（桌面端）** | 全部 AI 编码智能体执行、本地 Git 仓库读写、分支与 Diff 核对、隔离副本修改 | 向云端上传源码全文、本机绝对路径或访问凭据 |

Railmark 启动时按电脑的首选语言顺序匹配简体中文或英文，网页版使用浏览器语言。中文各地区均显示简体中文，没有匹配项时使用英文。更改语言后请重新启动客户端或刷新网页；已保存的工作区内容保留原文。

---

## 核心能力

### 1. 全局需求池、规划与成员排期
- **需求池与多视图协作**：支持未排期与已排期分栏审阅队列、看板视图，以及带未排期停靠栏的日/周/月/时段日历。
- **业务线 × 版本目标矩阵**：按版本拆解需求与子需求，维护问题编号、状态、优先级、业务线归属与负责人。
- **成员分段排期与冲突检测**：按成员时间段分配跨版本投入，在负荷超过 `100%` 时自动标记冲突。

### 2. 讨论、`@` 通知与产品确认交接
- **需求讨论与通知**：支持需求评论、单层引用回复、`@` 已认领成员提醒，以及站内未读通知箱。
- **审批交接闭环**：可从讨论一键转为正式的产品待确认问题，按 `提交 → 确认/退回 → 继续推进` 流转，保留双向追溯链接与快照校验。

### 3. 原子化团队、内置 Bot 账本与本机 CLI 智能体
- **原子化组织与认领**：支持在同一团队内创建小团队（Squad）、管理真实成员与占位成员（先指派、后认领）。通过 `?invite=<token>` 专属链接，成员在邮箱或 OAuth 登录跳转后可一键认领席位。
- **可视化编排与云端 Bot 账本**：基于 `@xyflow/react` 编排「触发器 → Bot 执行 → 人工验收」节点。云端同步配置、节点进度、90 秒互斥执行租约、人工卡点身份校验与脱敏摘要。
- **多引擎本机 CLI**：支持 `codex`、`claude`、`gemini`、`cursor`、`opencode`、`grok` 与 `custom` 引擎，可配置角色预设、模型覆盖、思考强度（`off` / `low` / `medium` / `high` / `xhigh`）、自定义命令与内置/自定义 Skills。
- **AI 文档导入**：新建需求时点击 **AI 解析文档**，支持钉钉在线文字文档（`dws auth login --device`）、经 **Ego Lite**（`ego-browser`）读取的需登录网页（复用已有登录态）、公开网页兜底（通过 Codex 或 Claude Code，无 shell 权限）与粘贴正文。
- **隔离副本自动化**：需求保存后，可在关联了本地开发分支的项目中启动 **CLI 自动化**。修改在独立副本中执行，结果页展示基准提交与变更文件，测试、提交与推送由你在核查后自主执行。

### 4. 本地 Git 检查与发布核查
- **多仓交付绑定**：在前端与后端交付分组中关联一个或多个本地项目仓库，维护预期开发分支、目标合入分支与推进日志。
- **Git 面板与 Diff**：从任意项目行或需求交付项打开 Git 面板，查看当前分支、工作区改动、Stash、上游跟踪状态、提交历史与 Diff（`react-diff-view`）。
- **分支探测与发布核查**：导入目录时自动探测 Remote、基准分支、分支前缀与校验命令；发版前一键执行 **发布核查（Release Check）**，暴露分支漂移、未提交改动或跨版本重复绑定风险。

### 5. 运行模式
- **桌面端（本地模式）**：原生 MyGo 外壳，数据存于本地 SQLite，提供完整的本地 Git 与 CLI 自动化能力。
- **云端团队账本（Supabase）**：通过 Supabase Auth、Postgres 与 RLS 同步团队、需求、规划、讨论、通知、交接审批与 Bot 流程状态。
- **Web 预览（Vercel / 浏览器）**：静态 Next.js 导出产物；未登录时使用浏览器 `localStorage` 本地运行，登录后可切换至云端团队。

---

## 技术栈

- **前端**：Next.js 16（`output: 'export'`）、React 19、TypeScript、HeroUI v3（`@heroui/react`、`@heroui/styles`）、Tailwind CSS v4 + SCSS Modules、Zustand 5、`@xyflow/react`、`react-diff-view`、`react-markdown`
- **桌面端与本地后端**：Go（`>= 1.27.3`）、`github.com/egoist/mygo`、SQLite（`modernc.org/sqlite`）、本机 `git`
- **云端账本**：Supabase（`@supabase/supabase-js`、Postgres + Auth + RLS + Realtime）、Vercel 静态托管
- **测试与校验**：Vitest 5（单元测试 + `@vitest/browser-playwright` 真实 Chromium 浏览器测试）、`go test`、单文件 300 行上限校验

---

## 快速开始

### 直接使用官方版本（无需配置 `.env`）
如果你使用的是官方打包的桌面安装包（`.dmg` / `.exe`）或托管网页版（[Web App](https://railmark-lake.vercel.app)，[官网](https://railmark-website.vercel.app)），打开后直接使用 **GitHub、Google 或邮箱登录**即可使用云端协同，无需自行配置环境变量。

### 环境要求（从源码开发）
- **Web 模式**：Node.js `>= 22`、npm
- **macOS 桌面端**：macOS（Apple Silicon / Darwin）、Go `>= 1.27.3`、Node.js `>= 22.6`、本机 `git`
- **Windows x64 候选版**：Windows 10/11、WebView2 Runtime 与 Git for Windows；详见 [Windows 构建与安装](docs/windows.md) 和 [验证矩阵](docs/review/windows-support/compatibility-matrix.md)。

### Web 本地开发

```sh
npm ci
cp .env.example .env.local   # 可选：自建云端时填入 Supabase 参数
npm run dev:web
```

启动后访问 `http://127.0.0.1:3419`。不配置 `.env.local` 时会自动使用浏览器本地存储运行。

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
| `npm run package:windows:test` | 在 `dist/windows/test-x64/` 生成离线、未签名测试包，仅在一次性系统用户下使用 |
| `npm run test:desktop-profile` | 在正式静态页面与临时 Desk、SQLite 之间回放桌面资料恢复 |
| `npm run test:windows` | 在无云静态导出上运行 Chromium 布局与交互回归 |
| `npm run build:web` | 导出前端静态产物到 `out/` |
| `npm run check:source` | 检查全部源码文件是否满足 `<= 300` 行限制 |
| `npm run typecheck` | 执行 `tsc --noEmit` 类型检查 |
| `npm run test` | 运行 Vitest 单元测试与 Chromium 浏览器测试 |
| `npm run ci` | 依次执行 `check:source`、`typecheck`、`audit:windows-git`、`test` 与 `go test ./...` |

---

## 自建云端部署（Supabase + Vercel）

仅当你希望自建独立的云端账本时需要以下配置。

### 1. 环境变量
复制 `.env.example` 为 `.env.local`（或在 Vercel 项目环境变量中配置相同键值）：

```ini
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
```

### 2. Supabase 数据库与鉴权
关联你的 Supabase 项目后，推送 `supabase/migrations/` 下的全部迁移脚本：

```sh
pnpm dlx supabase db push
```

进入 **Supabase Dashboard → Authentication → URL Configuration**：
- **Site URL**：`https://your-app.vercel.app`
- **Redirect URLs**：填入 `https://your-app.vercel.app`、`https://your-app.vercel.app/**`、`http://127.0.0.1:3419` 和 `http://127.0.0.1:3419/**`

如需开启 **GitHub / Google OAuth**，在 **Authentication → Providers** 填入对应应用的 Client ID / Secret，并将回调地址设为 `https://your-project-ref.supabase.co/auth/v1/callback`。

### 3. Vercel 部署参数
- **Framework Preset**：`Next.js`
- **Install Command**：`npm ci`
- **Build Command**：`npm run build:web`
- **Output Directory**：保持默认（`.next`，即使开启了 `output: 'export'` 也保留默认，以便 `@vercel/next` 读取 `routes-manifest.json`）
- **访问保护**：若希望同事免登录 Vercel 直接打开 `?invite=<token>` 邀请链接，请关闭 Vercel SSO Protection（或绑定自定义域名）；业务数据隔离由 Supabase Auth + RLS 保障。

---

## 打包与 CI

- **本地打包 macOS**：运行 `npm run build`，在 `build/darwin-arm64/` 生成 Apple Silicon DMG 镜像，拖入「应用程序」即可。
- **本地打包 Windows**：安装 NSIS 后依次执行 `npm ci`、`npm run generate`、`npm run package:windows`。核对 SHA-256 后以当前用户安装。覆盖前请退出 Railmark 并完整备份 `%LOCALAPPDATA%\Railmark\Data`；卸载默认保留数据。
- **GitHub Actions（`.github/workflows/ci.yml`）**：
  - 每次 `push` 和 `pull_request` 在 `ubuntu-latest` 上运行离线 `npm run ci` 与 `npm run build:web`，同时在 Windows runner 执行原生检查。
  - 手动触发 **Actions → CI → Run workflow**（选择 `windows-x64`、`macos-arm64` 或 `both`）时，工作流从仓库 Secrets 读取 `NEXT_PUBLIC_SUPABASE_URL` 与 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 注入 `package-macos` 与 `package:windows`，构建产物上传至对应附件，不自动发布 Release。

---

## 目录结构

```text
├── app/                     # Next.js App Router 入口与全局样式
├── components/
│   ├── automation/          # AI 文档解析、CLI 自动化、Ego Lite 环境诊断
│   ├── editors/             # 版本、需求与项目编辑抽屉/表单
│   ├── ui/                  # HeroUI v3 薄封装基础组件
│   └── workspace/           # 概览、需求池、版本、项目、Git、组织、讨论与审批视图
├── internal/
│   ├── model/               # 共享领域结构体与值工具
│   ├── gitops/              # 纯本地 Git 检查、Diff、Stash 与分支生命周期
│   ├── store/               # SQLite 持久化分包
│   ├── railmark/            # Store 组合门面与跨领域集成测试
│   └── automation/          # CLI、Bot、文档解析与隔离工作区子包
├── lib/
│   ├── cloud/               # Supabase 客户端、云端仓库、租约账本与邀请会话
│   └── ...                  # 统一工作台适配器、Store、Git 工具与 MyGo 生成绑定
├── scripts/                 # 源码单文件 300 行长度校验与构建辅助脚本
├── styles/                  # 全局 SCSS tokens、主题、动效与基础样式
├── supabase/migrations/     # 按序执行的 Postgres + RLS 云端迁移脚本
└── tests/                   # Vitest 单元测试、Chromium 浏览器测试与 Postgres 回归
```

---

## 界面与工程规范

- **HeroUI v3 官方主题优先**：按钮、表单、表格、标签、菜单、弹窗与抽屉优先组合 HeroUI v3 原生组件及其默认圆角与状态；Git Diff、拖拽分割面板与流程图保留各自领域组件。
- **单文件 300 行上限**：所有 `.go`、`.ts`、`.tsx`、`.jsx`、`.mjs`、`.css`、`.scss`、`.sql` 文件均受 `npm run check:source` 校验，超过 300 行将直接拦截 CI；前端按模块拆分组件与 `.module.scss`。
