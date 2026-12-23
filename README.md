# Railmark

English | [简体中文](./README.zh-CN.md)

Railmark is a **local-first release, requirement, approval, and Git workbench** for macOS and Windows x64 (candidate build) built with Go, MyGo, and SQLite, paired with a **lightweight cloud collaboration ledger** (Next.js static export + Vercel + Supabase Auth / Postgres / Realtime). It focuses on release planning, requirement discussions, product sign-offs, local Git verification, and local-bound coding agent workflows—without chat rooms or wikis.

In `1.0.0`, the cloud and local boundaries are explicit:

| Boundary | Responsibilities | Excluded |
| :--- | :--- | :--- |
| **Lightweight Cloud (Supabase)** | Accounts & teams, requirement discussions & notifications, product confirmation/approval handoffs, built-in Bot workflow state (90s mutex execution leases & redacted summaries) | Hosted agent compute, cloud LLM inference, cloud code sandboxes |
| **Developer Machine (Desktop)** | All AI coding agent execution, local Git repository reads/writes, branch & diff inspection, isolated repo copy automation | Uploading source code, absolute local filesystem paths, or credentials to the cloud |

Railmark selects English or Simplified Chinese at launch using the system language list on desktop and browser preferences on the web. Other languages fall back to English. Restart the desktop app or refresh the page after changing your preferences. Saved workspace content keeps its original language.

---

## Core Features

### 1. Global Requirement Pool, Scope & Staffing
- **Pool & multi-view planning**: Review work in an unscheduled/scheduled split queue, Kanban board, and day/week/month/time-slot calendar with an unscheduled dock.
- **Business Line × Version matrix**: Break versions down into requirements and sub-issues with issue keys, status, priority, business line, and assignee.
- **Segmented member capacity**: Schedule member allocations across versions and highlight `> 100%` cross-version overload conflicts automatically.

### 2. Discussions, `@` Notifications & Product Approval Handoffs
- **Comments & unread inbox**: Support requirement discussions, single-level quoted replies, `@` mentions for claimed members, and an in-app unread notification inbox.
- **Traceable sign-offs**: Convert any discussion comment into a formal product confirmation question (`submit → confirm/return → continue`) with bidirectional links and snapshot protection against stale revisions.

### 3. Atomic Teams, Built-in Bot Ledger & Local-Bound CLI Agents
- **Atomic org & invite claiming**: Compose squads, real members, and assignable placeholder seats within a team. Exclusive `?invite=<token>` links persist across Email or OAuth sign-in redirects for one-click claiming.
- **Visual workflow canvas & cloud Bot ledger**: Design `Trigger → Bot → Human Review` flows on `@xyflow/react`. The cloud ledger syncs configuration, node progress, 90-second mutex execution leases, human-gate checks, and redacted summaries.
- **Multi-engine local CLI agents**: Configure `codex`, `claude`, `gemini`, `cursor`, `opencode`, `grok`, and `custom` engines with role presets, model overrides, reasoning effort (`off` / `low` / `medium` / `high` / `xhigh`), custom commands, and built-in/custom skills.
- **AI document import**: Click **AI Parse Document** when creating a requirement to ingest DingTalk online docs (`dws auth login --device`), authenticated web pages via **Ego Lite** (`ego-browser`, reusing your existing login session), public URL fallbacks (Codex or Claude Code with no shell access), or pasted text.
- **Isolated local repo automation**: Launch **CLI Automation** from a saved requirement with a bound local development branch. Changes run in an isolated copy; the result view shows the base commit and modified files while keeping tests, commits, and pushes under your control.

### 4. Local Git Inspection & Release Checks
- **Multi-repo delivery bindings**: Attach one or more local repositories under Frontend and Backend delivery groups to track expected development branches, target merge branches, and progress logs.
- **Git panel & diffs**: Open the Git panel from any project row or delivery item to inspect current branch, working tree changes, stashes, upstream tracking, commit history, and diffs (`react-diff-view`).
- **Branch probing & release checks**: Auto-detect remotes, default base branches, branch prefixes, and check commands on import. Run **Release Checks** before shipping to catch branch drift, uncommitted changes, or duplicate cross-version bindings.

### 5. Runtime Modes
- **Desktop (Local)**: Native MyGo shell backed by local SQLite with full local Git inspection and CLI automation.
- **Cloud Team Ledger (Supabase)**: Sync teams, requirements, planning, discussions, notifications, approval handoffs, and Bot workflow state via Supabase Auth, Postgres, and RLS.
- **Web Preview (Vercel / Browser)**: Static Next.js export with browser `localStorage` fallback when signed out, switching to the cloud team ledger once authenticated.

---

## Tech Stack

- **Frontend**: Next.js 16 (`output: 'export'`), React 19, TypeScript, HeroUI v3 (`@heroui/react`, `@heroui/styles`), Tailwind CSS v4 + SCSS Modules, Zustand 5, `@xyflow/react`, `react-diff-view`, `react-markdown`
- **Desktop & Local Backend**: Go (`>= 1.27.3`), `github.com/egoist/mygo`, SQLite (`modernc.org/sqlite`), native `git`
- **Cloud Ledger**: Supabase (`@supabase/supabase-js`, Postgres + Auth + RLS + Realtime), Vercel static hosting
- **Testing & Quality**: Vitest 5 (unit + real Chromium browser mode via `@vitest/browser-playwright`), `go test`, 300-line per-file source cap

---

## Quick Start

### Using Official Releases (No `.env` Required)
End users of the official packaged installers (`.dmg` / `.exe`) or the hosted web app ([Web App](https://railmark-lake.vercel.app), [Website](https://railmark-website.vercel.app)) can sign in directly with **GitHub, Google, or Email**—no `.env` setup is required.

### Prerequisites (From Source)
- **Web mode**: Node.js `>= 22`, npm
- **macOS Desktop mode**: macOS (Apple Silicon / Darwin), Go `>= 1.27.3`, Node.js `>= 22.6`, local `git`
- **Windows x64 candidate**: Windows 10/11, WebView2 Runtime, and Git for Windows. See the [Windows guide](docs/windows.md) and [verification matrix](docs/review/windows-support/compatibility-matrix.md).

### Web Development

```sh
npm ci
cp .env.example .env.local   # Optional: set Supabase keys for self-hosted cloud
npm run dev:web
```

Opens at `http://127.0.0.1:3419`. Without `.env.local`, the web app runs automatically in local browser storage mode.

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
| `npm run package:windows` | Build the app, NSIS installer, ZIP, metadata, and SHA-256 manifest in `dist/windows/x64/` |
| `npm run verify:windows` | Validate the package against the embedded Go revision, PE resources, and hashes |
| `npm run audit:windows-git` | Check SSH path identity and unverified deliveries before packaging |
| `npm run package:windows:test` | Create an offline, unsigned test build in `dist/windows/test-x64/` for a disposable Windows user |
| `npm run test:desktop-profile` | Replay desktop profile recovery against temporary Desk and SQLite stores |
| `npm run test:windows` | Run Chromium layout and interaction regression against the offline static export |
| `npm run build:web` | Export static web bundle to `out/` |
| `npm run check:source` | Enforce `<= 300` lines per source file |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run test` | Run Vitest unit and Chromium browser test suites |
| `npm run ci` | Run `check:source`, `typecheck`, `audit:windows-git`, `test`, and `go test ./...` |

---

## Self-Hosting Cloud Ledger (Supabase + Vercel)

Follow these steps only when deploying your own cloud ledger instance.

### 1. Environment Variables
Copy `.env.example` to `.env.local` (or configure the same keys in Vercel Project Environment Variables):

```ini
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
```

### 2. Supabase Schema & Auth Setup
Link your Supabase project and push all migrations under `supabase/migrations/`:

```sh
pnpm dlx supabase db push
```

In **Supabase Dashboard → Authentication → URL Configuration**, set:
- **Site URL**: `https://your-app.vercel.app`
- **Redirect URLs**: `https://your-app.vercel.app`, `https://your-app.vercel.app/**`, `http://127.0.0.1:3419`, and `http://127.0.0.1:3419/**`

For **GitHub / Google OAuth**, configure each provider under **Authentication → Providers** using the callback URL `https://your-project-ref.supabase.co/auth/v1/callback`.

### 3. Vercel Hosting Settings
- **Framework Preset**: `Next.js`
- **Install Command**: `npm ci`
- **Build Command**: `npm run build:web`
- **Output Directory**: leave as default (`.next`, even with `output: 'export'` enabled, so `@vercel/next` locates `routes-manifest.json`)
- **Deployment Protection**: disable Vercel SSO Protection (or bind a custom domain) if unauthenticated teammates should open `?invite=<token>` links directly; data access remains protected by Supabase Auth + RLS.

---

## Packaging & CI

- **Local macOS DMG**: run `npm run build` to generate the Apple Silicon image under `build/darwin-arm64/`, then drag `Railmark.app` into `Applications`.
- **Local Windows x64**: install NSIS and run `npm ci`, `npm run generate`, and `npm run package:windows`. Verify SHA-256 and install as the current user. Close Railmark and back up `%LOCALAPPDATA%\Railmark\Data` before upgrading; uninstall keeps data by default.
- **GitHub Actions (`.github/workflows/ci.yml`)**:
  - Every `push` and `pull_request` runs offline `npm run ci` and `npm run build:web` on `ubuntu-latest`, plus native Windows checks.
  - When manually triggered via **Actions → CI → Run workflow** (`windows-x64`, `macos-arm64`, or `both`), CI injects `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from repository Secrets into `package-macos` and `package:windows`. Artifacts are uploaded to the workflow run; no Release is published automatically.

---

## Project Structure

```text
├── app/                     # Next.js App Router entry & global styles
├── components/
│   ├── automation/          # AI document parser, CLI automation, Ego Lite diagnostics
│   ├── editors/             # Version, requirement, and project editors/drafts
│   ├── ui/                  # Thin HeroUI v3 wrapper components
│   └── workspace/           # Dashboard, pool, versions, projects, git, team, discussion & handoff views
├── internal/
│   ├── model/               # Shared domain structs & value helpers
│   ├── gitops/              # Pure local Git inspection, diffs, stashes & branch lifecycle
│   ├── store/               # SQLite persistence packages
│   ├── railmark/            # Store facade & cross-domain integration tests
│   └── automation/          # CLI, Bot, document parser & isolated workspace packages
├── lib/
│   ├── cloud/               # Supabase client, repositories, lease ledger & invite session
│   └── ...                  # Unified workspace adapter, stores, git helpers, MyGo bindings
├── scripts/                 # Source length guard (<= 300 lines/file) & build helpers
├── styles/                  # Shared SCSS tokens, theme overrides, motion & base styles
├── supabase/migrations/     # Ordered Postgres + RLS migrations
└── tests/                   # Vitest unit, Chromium browser & Postgres regression suites
```

---

## UI & Engineering Conventions

- **HeroUI v3 Official Theme**: Prefer HeroUI v3 components with their official variants, sizes, and radii; keep domain-specific viewers (`react-diff-view`, `react-resizable-panels`, `@xyflow/react`) isolated to their feature modules.
- **300-Line Source Cap**: Every `.go`, `.ts`, `.tsx`, `.jsx`, `.mjs`, `.css`, `.scss`, and `.sql` file must remain `<= 300` lines (`npm run check:source`). Split modules and SCSS stylesheets by feature responsibility.
