<p align="center">
  <img src="./assets/readme/railmark.svg" alt="Railmark">
</p>

<p align="center"><strong>Railmark is a desktop release workspace for software teams. Plan releases together and run AI coding and testing agents locally.</strong></p>

<p align="center">
  <strong><a href="https://github.com/Railmark/Railmark/releases/latest">Download Railmark</a></strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

![Railmark version dashboard with release risks, open issues and workstream progress](./assets/readme/dashboard-en.jpg)

The version dashboard shows which releases are at risk, who owns each issue and how much work remains.

## Install the desktop app

- **macOS** — Download `*-arm64.dmg` for Apple Silicon or `*-amd64.dmg` for Intel Macs. Open the DMG and drag Railmark into Applications.
- **Windows 10 or 11 x64** — Install the candidate build with WebView2 Runtime and Git for Windows. See the [Windows guide](docs/windows.md).

## Release planning and product decisions

**Can this release ship on time?** The dashboard brings together release dates, progress by workstream and team capacity. As a deadline approaches, teams can see which high-priority issues are still open and decide what to reschedule.

![Release schedule with at-risk versions and open issues](./assets/readme/schedule-en.jpg)

AI drafts issues from documents and web pages. Teams break them down into tasks, assign owners and define acceptance criteria. A question raised in discussion can go straight to a product reviewer, with the decision or request for clarification recorded on the issue.

![Backlog review with acceptance criteria, owner and linked project](./assets/readme/plan-en.jpg)

## Inbox and desktop notifications

Open **My work → Inbox** or select the bell to go there directly. Filter by mentions and replies, reviews and handoffs, or other collaboration. The bell counts unread notifications. **Pending** keeps work that still needs your attention. Opening an item marks it read once the app locates the original comment, conversation, or handoff revision. **Mark all as read** covers all pages of the current filter. It leaves approvals, handoffs and chat read positions unchanged.

On macOS and Windows, open **Workspace settings → Collaboration and notifications → Desktop notifications** to opt in and send a test notification. Mentions, replies and assignments are enabled by default. You can also enable review results. While the app runs in the background, it groups nearby events and shows only categories and counts. After quitting, check Inbox when you next open the app.

Cloud teams sync comment and review receipts between devices. Local workspaces show only activity verifiable on that device. For self-hosted upgrades, apply the three migrations starting with `202612310001` through `202612310003` in order before updating clients.

## Bot teams and custom workflows

**Give each bot a specific role.** Start from a template or define a role from scratch. Choose the engine, model and reasoning effort for each bot, then add instructions and built-in or custom skills.

A custom workflow defines how the team works together. A coding bot can use the outcome of a requirements review, while a testing bot checks the result against the acceptance criteria. On the canvas, choose the inputs for each step, where people review the work and where it goes back for revision. Save the workflow as a squad’s default.

![Workflow canvas with planning, coding, testing, human review and a revision loop](./assets/readme/flow-en.jpg)

## Delivery across repositories

**One issue can span several repositories.** Link each frontend or backend repository to its development branch. Codex or Claude Code can work on isolated copies in parallel. Review diffs, commit history and test results for each repository, preview merge conflicts and check for branch drift and uncommitted changes before release.

![Project delivery view showing linked issues and development branches](./assets/readme/delivery-en.jpg)

The desktop app stores local data in SQLite and runs Git operations and agents on your machine. Teams sync schedules, issues, product decisions and workflow progress through Supabase.

## Setup and configuration

<details>
<summary>Code Mode and acceptance checks</summary>

In the desktop app, open **Workspace settings → Collaboration and notifications → Workflow settings** and select a workflow.

It is on by default and accepts legacy JSON. The setting applies to future Bot calls in this workflow, including existing groups, for the current account and team on this device. Turn it off to use JSON only.

Bots can describe task dependencies and acceptance scenarios through restricted calls. Repository reads follow existing permissions, and writes and human approvals follow the existing workflow.

Marking an individual test as passed in the acceptance report requires a verifier receipt matching the current version of the acceptance criterion. Bot descriptions of scenarios are for review only. Users make the final acceptance decision.

</details>

<details>
<summary>Run from source</summary>

### Prerequisites (From Source)
- **macOS Desktop mode**: macOS (Apple Silicon or Intel), Go `>= 1.27.3`, Node.js `>= 22.6`, local `git`
- **Windows x64 candidate**: Windows 10/11, WebView2 Runtime, and Git for Windows. See the [Windows guide](docs/windows.md) and [verification matrix](docs/review/windows-support/compatibility-matrix.md).

### Desktop Development (Full Local Git & CLI)

```sh
npm ci
npm run generate
npm run dev
```

On macOS, run `npm run build` for Apple Silicon, `npm run build:mac:intel` for Intel, or `npm run build:mac:all` for both. The DMGs are written to `build/darwin-arm64/` and `build/darwin-amd64/`, respectively.

</details>

<details>
<summary>Self-host with Supabase and Vercel</summary>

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

</details>

[![Listed on Awesome MyGo](https://awesomemygo.dev/badge.svg)](https://awesomemygo.dev/apps/railmark) · [MyGo](https://github.com/egoist/mygo) · [Railmark website](https://railmark-website.vercel.app) · [Avatar credits](public/avatar-credits.txt)
