# Railmark

English | [简体中文](./README.zh-CN.md)

Railmark is a **desktop release, requirement, and Git workbench for macOS** with a **Windows x64 candidate build** (Go + MyGo + SQLite) paired with an **optional cloud team & multi-Bot control plane** (Next.js static export + Vercel + Supabase). It focuses on release planning, requirement delivery, local Git branch verification, and local CLI Bot orchestration—deliberately omitting chat rooms and wikis.

Railmark selects English or Simplified Chinese at launch using the system language list on desktop and browser preferences on the web. Other languages fall back to English. Restart the desktop app or refresh the page after changing your preferences. Saved workspace content keeps its original language.

---

## Core Features

### 1. Versions, Requirements & Sub-issues
- Plan releases by **Versions** and break work down into **Requirements** and **Sub-issues** (`NEXT` / issue keys, status, priority, assignee).
- Attach one or more project repositories under **Frontend** and **Backend** delivery groups to track delivery progress, expected feature branches, target merge branches, and execution logs.
- Run **Release Checks** before shipping to detect branch mismatches, uncommitted work, or duplicate bindings across versions.

### 2. Local Git Inspection & Branch Lifecycle
- Inspect local repositories directly from any project row or requirement delivery item: current branch, working tree status, stashes, upstream tracking, commit history, and unified file diffs (`react-diff-view`).
- Probe local directories on import to auto-detect repository remotes, default base branch, branch prefixes, and verification commands.
- Highlight branch drift and cross-version duplicate branch bindings automatically.

### 3. Atomic Teams, Squads, Members & Bots
- **Atomic many-to-many organization (`组织与 Bot`)**: compose **Squads**, **Human Members** (including placeholder members assignable before sign-up), and **Bot Actors** flexibly across teams.
- **Zero-friction invite claiming**: generate `?invite=<token>` invite links that persist across Email or OAuth sign-in redirects and let teammates claim placeholder seats in one click.
- **Multi-engine Bot configuration**: supports `codex`, `claude`, `opencode`, `gemini`, `cursor`, `grok`, and `custom` engines with role presets, model overrides, reasoning effort (`off` / `low` / `medium` / `high` / `xhigh`), custom commands, and built-in/custom skills.
- **Visual workflow canvas**: design trigger → Bot → review pipelines on an interactive node graph (`@xyflow/react`).

### 4. AI Document Import & Local CLI Automation
- Click **AI Parse Document** (`AI 解析文档`) when creating a requirement to ingest DingTalk Docs, web URLs, or pasted text and generate structured drafts with Codex or Claude Code, then fill empty form fields with one click before selecting a version and project.
- **DingTalk online docs** (`alidocs.dingtalk.com/i/nodes/…`): requires [DingTalk Workspace CLI (`dws`)](https://github.com/DingTalk-Real-AI/dingtalk-workspace-cli). Authenticate with `dws auth login --device` and verify the active organization via `dws auth status` (your account needs read permission on the doc).
- **Authenticated web pages** (such as Yunxiao tickets): Railmark reads URLs first through **Ego Lite** (`ego-browser`) outside the sandbox in an isolated temporary task workspace, waits for rendering, extracts body text, closes automatically, and reuses your existing Ego Lite browser session without requiring tokens. If login is required, Railmark prompts you to sign in inside Ego Lite rather than falling back to CLI.
- **Public URL fallback**: when Ego Lite is unavailable or fails to read a public page, Railmark falls back to the CLI configured in **AI Settings** (`Codex` with `~/.codex/config.toml` MCP servers + web search and no shell access; or `Claude Code` using user settings/MCP servers with only `WebFetch` and `WebSearch` enabled). If both fail, errors are surfaced separately so you can paste text instead.
- **Startup & settings diagnostics**: the top **Web Reading** (`网页读取`) settings view shows Ego Lite readiness, install steps, and re-detection; **AI Settings** (`AI 设置`) detects local CLIs (defaulting to signed-in [Codex CLI](https://learn.chatgpt.com/docs/non-interactive-mode), or [Claude Code](https://code.claude.com/docs/en/settings) respecting user model & `ANTHROPIC_*` gateway settings, scanning Homebrew, `~/.local/bin`, and ChatGPT.app bundled Codex even when launched from Finder).
- **Isolated CLI code automation**: from a saved requirement with a bound local development branch, launch **CLI Automation** (`CLI 自动化`) to run the selected CLI in an isolated workspace copy, inspect the base commit and modified files, and open the copy in the system file manager—leaving tests, commits, and pushes under your control.

### 5. Three Runtime Modes
- **Desktop (Local)**: native MyGo shell backed by local SQLite and full local Git/CLI inspection.
- **Cloud Team (Supabase)**: sync teams, squads, actors, workflows, versions, projects, requirements, deliveries, and latest logs via Supabase Auth, Postgres, and Row-Level Security (RLS).
- **Web Preview (Vercel / Browser)**: static Next.js export with anonymous `localStorage` fallback when browsing without signing in, plus full Cloud Team support once authenticated.

---

## Tech Stack

- **Frontend**: Next.js 16 (`output: 'export'`), React 19, TypeScript, HeroUI v3 (`@heroui/react`, `@heroui/styles`), Tailwind CSS v4 + SCSS Modules, Zustand 5, `@xyflow/react`, `react-diff-view`, `react-markdown`
- **Desktop & Local Backend**: Go (`>= 1.27.3`), `github.com/egoist/mygo`, SQLite (`modernc.org/sqlite`), native `git`
- **Cloud Control Plane**: Supabase (`@supabase/supabase-js`, Postgres + Auth + RLS), Vercel static hosting
- **Testing & Quality**: Vitest 5 (`unit` + real Chromium `browser` mode via `@vitest/browser-playwright`), Go `go test`, custom 300-line file length gate

---

## Quick Start

### Prerequisites
- **Web mode**: Node.js `>= 22`, npm
- **macOS Desktop mode**: macOS (Apple Silicon / Darwin), Go `>= 1.27.3`, Node.js `>= 22.6`, local `git`
- **Windows x64 desktop candidate**: Windows 10/11, [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) and Git for Windows. For builds, use Go 1.27.3+, Node.js 22.6+ and NSIS 3.11+. Native validation is pending. See the [Windows guide](docs/windows.md) and [verification matrix](docs/review/windows-support/compatibility-matrix.md).

### Web Development (Browser / Cloud Mode)

```sh
npm ci
cp .env.example .env.local   # Optional: fill NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm run dev:web
```

Opens at `http://127.0.0.1:3419`. Without `.env.local`, the web app runs in local browser storage mode.

### Desktop Development (Full Local Git & CLI)

```sh
npm ci
npm run generate
npm run dev
```

### Common Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start the MyGo desktop app in dev mode |
| `npm run dev:web` | Start Next.js dev server at `127.0.0.1:3419` |
| `npm run generate` | Regenerate MyGo TypeScript bindings (`lib/mygo*.ts`) |
| `npm run build` | Build macOS ARM64 DMG installer (`build/darwin-arm64/`) |
| `npm run build:mac` | Alias for the existing macOS build |
| `npm run build:windows` | Export the web app and build the x64 GUI executable |
| `npm run package:windows` | Build the app, NSIS installer, ZIP, metadata and SHA-256 manifest in `dist/windows/x64/` |
| `npm run verify:windows` | Validate the package against the embedded Go revision, PE resources and hashes |
| `npm run audit:windows-git` | Check SSH path identity and unverified deliveries before packaging |
| `npm run package:windows:test` | Create an offline, unsigned test-only build for a disposable Windows user in `dist/windows/test-x64/` |
| `npm run test:desktop-profile` | Drive the static page against temporary Desk and SQLite stores over a test pipe |
| `npm run test:windows` | Exercise the offline static export in Chromium after `build:web` |
| `npm run build:web` | Export static web bundle to `out/` |
| `npm run check:source` | Enforce `<= 300` lines per source file |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run test` | Run Vitest unit + Chromium browser test suites |
| `npm run ci` | Run `check:source`, `typecheck`, `audit:windows-git`, `test`, and `go test ./...` |

---

## Cloud Deployment (Supabase + Vercel)

### 1. Environment Variables
Copy `.env.example` to `.env.local` (or set the same keys in your Vercel Project Environment Variables):

```ini
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
```

### 2. Supabase Schema & Auth Setup
Apply the SQL migrations under `supabase/migrations/` in chronological order:
1. `202612100001_teams_actors_workflows.sql`
2. `202612100002_workspace_cloud_tables.sql`
3. `202612100003_squads_atomic_composition.sql`
4. `202612100004_advisor_fixes.sql`
5. `202612100005_cloud_hardening.sql`
6. `202612100006_hardening_indexes.sql`
7. `202612130001_bot_config_and_engines.sql`

In **Supabase Dashboard → Authentication → URL Configuration**, set:
- **Site URL**: `https://your-app.vercel.app`
- **Redirect URLs**:
  - `https://your-app.vercel.app`
  - `https://your-app.vercel.app/**`
  - `http://127.0.0.1:3419`
  - `http://127.0.0.1:3419/**`

For optional **GitHub / Google OAuth**, configure your OAuth providers under **Authentication → Providers** using Supabase's callback URL:

```text
https://your-project-ref.supabase.co/auth/v1/callback
```

### 3. Vercel Hosting Settings
- **Framework Preset**: `Next.js`
- **Install Command**: `npm ci`
- **Build Command**: `npm run build:web`
- **Output Directory**: leave as default (`.next`, even with `output: 'export'` in `next.config.ts`, so `@vercel/next` locates `routes-manifest.json` while serving static exports)
- **Deployment Protection**: disable Vercel SSO Protection (or bind a custom domain) if unauthenticated teammates should open `?invite=<token>` links directly; data access remains protected by Supabase Auth + RLS.

---

## Packaging & CI

- **Windows x64**: run `npm ci`, `npm run generate` and `npm run package:windows`. Compare SHA-256 with the manifest from the trusted build. Run the setup executable as the current user. Close Railmark before reinstalling in the same folder. Uninstall via Settings → Apps. Data stays in `%LOCALAPPDATA%\Railmark\Data`. Back up the entire Data folder before upgrading. It holds both registry files and UUID-named SQLite workspaces. Choose “恢复旧版工作区” to import copies of older numeric databases. To reconnect after a browser profile reset, choose an existing local profile. “新建空白资料” creates separate databases. Unsigned builds can trigger SmartScreen. Keep security protections enabled.
- **Local macOS DMG**:
  ```sh
  npm run build
  ```
  Generates the Apple Silicon installer image under `build/darwin-arm64/`. Open the `.dmg` and drag `Railmark.app` to `Applications`.
- **GitHub Actions (`.github/workflows/ci.yml`)**:
  - Every `push` and `pull_request` runs `npm run ci` and `npm run build:web` on `ubuntu-latest` (local `npm run ci` omits `build:web` so it does not overwrite local `out/`).
  - Windows checks also run on push and pull requests. Under **CI → Run workflow**, choose `windows-x64` (default), `macos-arm64` or `both`. Successful jobs produce `railmark-windows-x64-unsigned-candidate` and/or `railmark-darwin-arm64`. No release is published.

---

## Project Structure

```text
├── app/                     # Next.js App Router entry & global styles
├── components/
│   ├── automation/          # AI document parser, CLI automation, Ego Lite diagnostics
│   ├── editors/             # Version, requirement, and project editors/drafts
│   ├── ui/                  # Thin HeroUI v3 wrapper components
│   └── workspace/           # Dashboard, versions, requirements, projects, git, team & bot views
├── internal/
│   ├── model/               # Shared domain structs & value helpers
│   ├── gitops/              # Pure local Git inspection, diffs, stashes & branch lifecycle
│   ├── store/               # SQLite persistence (sqlite, workspace, settings, version, project, requirement)
│   ├── railmark/            # Thin store facade & cross-domain integration tests
│   └── automation/          # Facade + cli, bot, document & workspace subpackages
├── lib/
│   ├── cloud/               # Supabase client, repositories, invite session, bot catalogs
│   └── ...                  # Unified workspace adapter, stores, git helpers, generated MyGo bindings
├── scripts/                 # Source length guard (<= 300 lines/file)
├── styles/                  # Shared SCSS tokens, theme overrides, motion & base styles
├── supabase/migrations/     # Ordered Postgres + RLS migrations
└── tests/                   # Vitest unit & Chromium browser test suites
```

---

## UI & Engineering Conventions

- **HeroUI v3 Official Theme**: Prefer HeroUI v3 components (`Card`, `Tabs`, `Chip`, `Checkbox`, `Button`, `ListBox`, `Table`, `Dialog`, `Switch`, etc.) with their official `variant`, `size`, and radii; pages handle layout and hierarchy without ad-hoc overrides. Domain-specific viewers (`react-diff-view`, `react-resizable-panels`, `@xyflow/react`) stay isolated to their feature modules.
- **Strict 300-Line Source Cap**: Every `.go`, `.ts`, `.tsx`, `.jsx`, `.mjs`, `.css`, `.scss`, and `.sql` file must remain `<= 300` lines (`npm run check:source`). Split modules and SCSS stylesheets cleanly by feature responsibility.
