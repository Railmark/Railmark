<p align="center">
  <img src="./assets/readme/railmark.svg" alt="Railmark">
</p>

<p align="center"><strong>Railmark 是研发团队的桌面工作台，将版本规划、产品决策和本机 AI 研发串联在同一条需求上。</strong></p>

<p align="center">
  <strong><a href="https://github.com/Railmark/Railmark/releases/latest">下载 Railmark</a></strong> · <a href="./README.md">English</a>
</p>

![Railmark 版本工作台，展示发布风险、待办需求和业务线进度](./assets/readme/dashboard-zh.jpg)

在版本工作台查看发布风险、需求负责人和各业务线的完成进度。

## 安装桌面客户端

- **macOS** 使用 Apple 芯片的 Mac 下载 `*-arm64.dmg`，使用 Intel 芯片的 Mac 下载 `*-amd64.dmg`。打开 DMG，把 Railmark 拖到「应用程序」。
- **Windows 10 / 11 x64** 安装 WebView2 Runtime 和 Git for Windows，再运行候选版安装程序。详见 [Windows 安装指南](docs/windows.md)。

## 版本规划与产品决策

**一个版本能否按期发布？** 版本工作台把发布日期、业务线进度和成员负荷放在一起。临近发布时，团队可以直接查看仍未完成的高优先级需求，判断哪些任务需要调整排期。

![发布排期、风险版本和未完成需求](./assets/readme/schedule-zh.jpg)

AI 从文档和网页中提取需求，团队据此拆分任务、明确负责人和验收标准。讨论中需要产品确认的问题可以直接提交给负责人，结论和退回意见都保留在原需求下。

![需求池审阅页中的验收标准、负责人和关联项目](./assets/readme/plan-zh.jpg)

## 收件箱与桌面通知

在**我的工作 → 收件箱**查看消息，或点击顶部铃铛直达。可按「提及与回复」「审核与交接」「其他协作」筛选。铃铛显示未读数，**待我处理**保留需要你确认的事项。点击消息回到原评论、协作卡或交接版本，定位后才自动标记已读。「全部标为已读」涵盖当前筛选的所有页，不会批准审核、接手交接或清空群聊未读。

在 macOS 或 Windows 的**工作区设置 → 协作与通知 → 桌面通知**中主动开启并发送测试通知。默认提醒提及、回复和本人待办，审核结果可单独勾选。应用运行且窗口处于后台时，短时间内的多条提醒合并发送，系统只显示类别和数量。完全退出后请在下次启动时查看收件箱。

云团队的评论和审核回执可跨端同步。本地资料只保留本机可核实的事项。自托管升级时先按顺序应用 `supabase/migrations/202612310001` 至 `202612310003` 开头的三份迁移，再更新客户端。

## Bot 团队与自定义编排流

**同一条需求可以由多个 Bot 分工完成。** 团队可以沿用需求评审、编码和测试等角色模板，也可以自定义角色。每个 Bot 都有独立的指令和技能，可分别配置执行引擎、模型与推理强度。

需求评审的结论可以直接作为编码依据，测试 Bot 根据验收标准验证交付结果。团队在画布上编排这些步骤，指定每个节点读取哪些上游结果、何时由人审阅，以及退回后从哪一步重新开始。每个小团队都可以设置自己的默认编排流。

![编排画布中的需求分析、编码、测试、人工审阅与退回路径](./assets/readme/flow-zh.jpg)

## 多仓交付与发布验收

**一条需求可以横跨多个仓库。** 前后端各自绑定开发分支，Codex 或 Claude Code 在独立副本中并行开发。验收时，团队可以逐仓核对代码差异、提交历史和测试记录，预演合并冲突，检查分支偏差和未提交的改动。

![本地项目的版本交付进度、关联需求与分支](./assets/readme/delivery-zh.jpg)

桌面端通过 SQLite 保存本地数据，Git 操作和智能体执行都在本机完成。团队通过 Supabase 同步排期、需求、产品决策和编排进度。

## 安装与配置

<details>
<summary>Code Mode 与验收规则</summary>

在桌面端打开 **工作区设置 → 协作与通知 → 编排流设置**，选择编排流。

默认开启，兼容旧版 JSON。设置对本机当前账号和团队下该编排流的后续 Bot 调用生效，包括已有群。关闭后仅使用 JSON。

Bot 可通过受限调用描述任务依赖和验收场景。仓库读取遵循既有授权，写入和人工审批沿用原流程。

验收报告中的单项实测通过须有对应版本验收编号的验证器回执。Bot 的场景描述仅供核对，人工验收由用户决定。

</details>

<details>
<summary>从源码启动</summary>

### 环境要求（从源码开发）
- **macOS 桌面端**：macOS（Apple 芯片或 Intel 芯片）、Go `>= 1.27.3`、Node.js `>= 22.6`、本机 `git`
- **Windows x64 候选版**：Windows 10/11、WebView2 Runtime 与 Git for Windows；详见 [Windows 构建与安装](docs/windows.md) 和 [验证矩阵](docs/review/windows-support/compatibility-matrix.md)。

### 桌面端开发（完整本地 Git 与 CLI 能力）

```sh
npm ci
npm run generate
npm run dev
```

在 macOS 上，运行 `npm run build` 打包 Apple 芯片版，运行 `npm run build:mac:intel` 打包 Intel 版，或运行 `npm run build:mac:all` 同时打包两版。DMG 分别输出到 `build/darwin-arm64/` 和 `build/darwin-amd64/`。

</details>

<details>
<summary>自建 Supabase 与 Vercel 云端服务</summary>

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

</details>

[![Listed on Awesome MyGo](https://awesomemygo.dev/badge.svg)](https://awesomemygo.dev/apps/railmark) · [MyGo](https://github.com/egoist/mygo) · [Railmark 官网](https://railmark-website.vercel.app) · [头像署名与许可](public/avatar-credits.txt)
