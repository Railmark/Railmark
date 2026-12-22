// Isolated dual-browser-context Playwright check against a real test Supabase project.
// Verifies UI revocation clears sensitive titles/bodies, blocks stale deep-links, and recovers after offline/online.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'

if (process.env.RAILMARK_LIVE_SUPABASE_UI !== '1') {
  console.log('Skipped: set RAILMARK_LIVE_SUPABASE_UI=1 with RAILMARK_TEST_SUPABASE_* env vars and a cloud static build in out/.')
  process.exit(0)
}

const need = (k) => { const v = process.env[k]?.trim(); if (!v) throw new Error(`Missing ${k}`); return v }
const url = need('RAILMARK_TEST_SUPABASE_URL')
const anonKey = need('RAILMARK_TEST_SUPABASE_PUBLISHABLE_KEY')
const serviceKey = need('RAILMARK_TEST_SUPABASE_SERVICE_ROLE_KEY')
const emailA = need('RAILMARK_TEST_USER_A_EMAIL'), passA = need('RAILMARK_TEST_USER_A_PASSWORD')
const emailB = need('RAILMARK_TEST_USER_B_EMAIL'), passB = need('RAILMARK_TEST_USER_B_PASSWORD')
const outDir = resolve('out')
if (!existsSync(join(outDir, 'index.html'))) throw new Error('Run cloud build:web first so out/ exists')

const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }
const server = createServer((req, res) => {
  const clean = (req.url || '/').split('?')[0]
  let file = join(outDir, clean === '/' ? 'index.html' : clean)
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(outDir, 'index.html')
  res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' })
  res.end(readFileSync(file))
})

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const admin = createClient(url, serviceKey, opts)
const clientA = createClient(url, anonKey, opts)
const clientB = createClient(url, anonKey, opts)
const runId = `rm-e2e-ui-${Date.now()}`
let teamId = 0, browser

try {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const appUrl = `http://127.0.0.1:${server.address().port}/`

  const { data: sA, error: eA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA })
  if (eA || !sA.session) throw eA ?? new Error('Sign-in A failed')
  const { data: sB, error: eB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB })
  if (eB || !sB.session) throw eB ?? new Error('Sign-in B failed')

  const orphanCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  await admin.from('teams').delete().like('name', 'rm-e2e-%').lt('created_at', orphanCutoff)

  const { data: team } = await admin.from('teams').insert({ name: runId, issue_prefix: 'UI', created_by: sA.user.id }).select('id').single().throwOnError()
  teamId = Number(team.id)
  await admin.from('team_members').insert([
    { team_id: teamId, user_id: sA.user.id, role: 'owner' },
    { team_id: teamId, user_id: sB.user.id, role: 'member' },
  ]).throwOnError()
  const { data: actors } = await admin.from('team_actors').insert([
    { team_id: teamId, kind: 'human', user_id: sA.user.id, display_name: 'Owner-A', email: emailA, enabled: true },
    { team_id: teamId, kind: 'human', user_id: sB.user.id, display_name: 'Member-B', email: emailB, enabled: true },
  ]).select('id,user_id').throwOnError()
  const actorA = Number(actors.find(a => a.user_id === sA.user.id).id)
  const actorB = Number(actors.find(a => a.user_id === sB.user.id).id)

  const sensitiveTitle = `绝密需求-${runId}`
  const sensitiveComment = `绝密讨论内容-${runId}`
  const { data: rid } = await clientA.rpc('workspace_command', {
    p_team_id: teamId, p_expected: null, p_key: crypto.randomUUID(),
    p_cmd: {
      kind: 'issue',
      input: {
        id: 0, versionId: 0, parentId: 0, title: sensitiveTitle, category: 'business', direction: '',
        state: 'todo', priority: 'high', assignee: 'Member-B', assigneeActorId: actorB,
        labels: [], squadId: 0, workflowId: 0, background: '', implementation: '', scope: '', acceptance: '', sourceUrl: '', projects: [],
      },
    },
  })
  await clientA.rpc('discussion', {
    t: teamId, account: sA.user.id, r: Number(rid),
    c: { id: crypto.randomUUID(), body: sensitiveComment, mentions: [actorB] },
  })

  browser = await chromium.launch()
  const ref = new URL(url).hostname.split('.')[0]
  const storageKey = `sb-${ref}-auth-token`
  const openAs = async (session) => {
    const ctx = await browser.newContext()
    await ctx.addInitScript(({ k, v }) => { window.localStorage.setItem(k, JSON.stringify(v)) }, { k: storageKey, v: session })
    const p = await ctx.newPage()
    await p.goto(appUrl, { waitUntil: 'networkidle' })
    return { ctx, p }
  }

  const { ctx: ctxB, p: pageB } = await openAs(sB.session)
  // Select the ephemeral team and open the sensitive requirement in Context B.
  await pageB.getByText(runId).first().click({ timeout: 15000 }).catch(() => {})
  await pageB.getByText(sensitiveTitle).first().waitFor({ timeout: 20000 })
  await pageB.getByText(sensitiveTitle).first().click()
  await pageB.getByText(sensitiveComment).first().waitFor({ timeout: 15000 })
  const deepUrl = pageB.url()

  // Offline -> A sends 2 mentions -> Online -> verify recovery.
  await ctxB.setOffline(true)
  await pageB.evaluate(() => window.dispatchEvent(new Event('offline')))
  await pageB.getByText('实时同步中断').first().waitFor({ timeout: 10000 })
  const missed1 = `离线补齐一-${runId}`, missed2 = `离线补齐二-${runId}`
  for (const body of [missed1, missed2]) {
    await clientA.rpc('discussion', { t: teamId, account: sA.user.id, r: Number(rid), c: { id: crypto.randomUUID(), body, mentions: [actorB] } })
  }
  await ctxB.setOffline(false)
  await pageB.evaluate(() => window.dispatchEvent(new Event('online')))
  await pageB.getByText(missed2).first().waitFor({ timeout: 20000 })

  // Revoke B via Owner A -> Context B must immediately clear sensitive title & comment body.
  const { data: wsA } = await clientA.rpc('planning_workspace', { t: teamId })
  await clientA.rpc('workspace_command', {
    p_team_id: teamId, p_expected: wsA.planning.revision, p_key: crypto.randomUUID(),
    p_cmd: { kind: 'depart', actorId: actorB, replacementId: actorA, date: new Date().toISOString().slice(0, 10), transferAssignments: false },
  })
  await pageB.waitForFunction((text) => !document.body.innerText.includes(text), sensitiveTitle, { timeout: 20000 })
  await pageB.waitForFunction((text) => !document.body.innerText.includes(text), sensitiveComment, { timeout: 10000 })

  // Re-opening saved URL must never reveal revoked content.
  await pageB.goto(deepUrl, { waitUntil: 'networkidle' })
  assert.equal(await pageB.getByText(sensitiveTitle).count(), 0, 'Stale deep-link leaked revoked title')
  assert.equal(await pageB.getByText(sensitiveComment).count(), 0, 'Stale deep-link leaked revoked comment')
  console.log('Dual-context live UI offline catch-up, revocation clear, and deep-link guard passed')
} finally {
  if (browser) await browser.close().catch(() => {})
  server.close()
  await clientA.auth.signOut().catch(() => {})
  await clientB.auth.signOut().catch(() => {})
  if (teamId > 0) {
    await admin.from('teams').delete().eq('id', teamId).like('name', 'rm-e2e-ui-%')
    console.log(`Cleaned up ephemeral UI team ${teamId}`)
  }
}
