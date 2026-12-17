import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { extname, resolve, sep } from 'node:path'
import { once } from 'node:events'
const types = {
  '.js': 'application/javascript',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
}
const root = resolve('out')
const evidence = resolve('.vitest/independent-tabs')
await mkdir(evidence, { recursive: true })
const server = createServer(async (req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname
  const file = resolve(root, '.' + (p === '/' ? '/index.html' : p))
  if (!file.startsWith(root + sep)) {
    res.writeHead(403).end()
    return
  }
  try {
    const b = await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(b)
  } catch {
    res.writeHead(404).end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined, headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1380, height: 890 }, locale: 'zh-CN' })
  await context.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(url + '/')
      ? route.continue()
      : route.abort(),
  )
  const a = await context.newPage(),
    b = await context.newPage()
  for (const p of [a, b]) {
    p.setDefaultTimeout(4000)
    await p.goto(url)
    await p.getByRole('button', { name: /工作空间：个人研发空间/ }).waitFor()
  }
  await a.getByText('组织与 Bot', { exact: true }).first().click()
  await a.getByText('成员', { exact: true }).first().click()
  await a.getByRole('button', { name: '添加成员' }).click()
  await a.locator('#placeholder-name').fill('跨线支援成员')
  await b.getByRole('button', { name: /工作空间：个人研发空间/ }).click()
  await b.getByText('新建工作空间', { exact: true }).click()
  await b.locator('#new-team-name').fill('团队B支付中心')
  await b.getByRole('button', { name: '创建工作空间' }).click()
  await b.getByRole('button', { name: /工作空间：团队B支付中心/ }).waitFor()
  const label = (p) => p.locator('button[aria-label^="工作空间："]').first().getAttribute('aria-label')
  assert.equal(await a.locator('#placeholder-name').inputValue(), '跨线支援成员')
  console.log('before save', await label(a), await label(b))
  await a.screenshot({ path: resolve(evidence, 'tab-A-before.png') })
  await a.getByRole('button', { name: '添加占位成员' }).click()
  await a.getByRole('dialog').waitFor({ state: 'hidden' })
  await a.getByRole('button', { name: /工作空间：/ }).waitFor()
  await a.screenshot({ path: resolve(evidence, 'tab-A-after.png') })
  console.log('after save', await label(a), await label(b))
  console.log(
    'record belongs to',
    await a.evaluate(() => {
      const x = JSON.parse(localStorage.getItem('railmark.teams.v1'))
      const actor = x.actors.find((a) => a.displayName === '跨线支援成员')
      return x.teams.find((t) => t.id === actor?.teamId)?.name
    }),
  )
  assert.match(await label(a), /个人研发空间/)
  assert.match(await label(b), /团队B支付中心/)
  assert.equal(
    await a.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('railmark.teams.v1'))
      return state.actors.find((x) => x.displayName === '跨线支援成员')?.teamId
    }),
    1,
  )
  await a.getByText('小团队', { exact: true }).first().click()
  await a.getByRole('button', { name: /编辑 核心交付小队/ }).click()
  await a.getByLabel(/小团队名称/).fill('原团队结算小队')
  await a.getByRole('button', { name: '保存小团队' }).click()
  await a.getByText('原团队结算小队', { exact: true }).first().waitFor()
  assert.match(await label(a), /个人研发空间/)
  await a.screenshot({ path: resolve(evidence, 'tab-A-squad.png') })
  for (const p of [a, b]) await p.reload()
  await a.getByRole('button', { name: /工作空间：个人研发空间/ }).waitFor()
  await b.getByRole('button', { name: /工作空间：团队B支付中心/ }).waitFor()
  console.log('after reload', await label(a), await label(b))
} catch (e) {
  console.log(e.message)
  for (const p of browser.contexts()[0].pages()) console.log((await p.locator('body').innerText()).slice(0, 600))
  process.exitCode = 2
} finally {
  await browser.close()
  server.close()
}
