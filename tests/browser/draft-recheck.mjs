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
const evidence = resolve('.vitest/stability-3')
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
  const p = await context.newPage()
  p.setDefaultTimeout(5000)
  const teamCount = () => p.evaluate(() => JSON.parse(localStorage.getItem('railmark.teams.v1')).teams.length)
  const prompts = []
  p.on('dialog', async (d) => {
    prompts.push(d.message())
    await d.dismiss()
  })
  const button = (name) => p.getByRole('button', { name, exact: typeof name === 'string' })
  const label = () => p.locator('button[aria-label^="工作空间："]').first().getAttribute('aria-label')
  await p.goto(url)
  await button('需求池').click()
  await button('新建需求').last().click()
  await p.locator('#request-title').fill('交接前的标题')
  await p.locator('[data-business-line]').click()
  await p.getByRole('option', { name: /新建业务线/ }).click()
  await p.getByRole('textbox', { name: '新业务线名称' }).fill('支付')
  await p.getByRole('textbox', { name: '需求正文' }).locator('p').first().click()
  await p.keyboard.insertText('核对退款流水')
  if (await button('属性与创建').isVisible()) await button('属性与创建').click()
  await button('创建需求').click()
  await button('交接前的标题').first().click()
  await button(/编辑需求标题/).click()
  await p.locator('#request-title').fill('未提交的标题变更')
  await p.locator('[data-workspace-dirty=true]').first().waitFor({ state: 'attached' })
  const originalCount = await teamCount()
  console.log('before', await label(), await p.locator('#request-title').inputValue())
  await p.screenshot({ path: resolve(evidence, 'I-before.png') })
  await button(/工作空间：个人研发空间/).click()
  await p.getByText('新建工作空间', { exact: true }).click()
  if (!prompts.length) {
    await p.locator('#new-team-name').fill('团队B支付中心')
    await button('创建工作空间').click()
  }
  await p.waitForTimeout(550)
  console.log('after', await label(), 'prompts', prompts)
  if ((await label()).includes('团队B')) {
    await button(/工作空间：团队B/).click()
    await p.getByText('个人研发空间', { exact: true }).first().click()
    await button(/工作空间：个人研发空间/).waitFor()
    await button('需求池').click()
    await button('交接前的标题').first().click()
    await button(/编辑需求标题/).click()
  }
  const actual = await p.locator('#request-title').inputValue()
  console.log('back', await label(), actual)
  await p.screenshot({ path: resolve(evidence, 'I-back.png') })
  assert.equal(actual, '未提交的标题变更')
  assert.equal(prompts.length, 1)
  assert.equal(await teamCount(), originalCount)
  assert.match(await label(), /个人研发空间/)
} catch (e) {
  console.log(e.message)
  for (const p of browser.contexts()[0].pages()) console.log((await p.locator('body').innerText()).slice(0, 480))
  process.exitCode = e.code === 'ERR_ASSERTION' ? 1 : 2
} finally {
  await browser.close()
  server.close()
}
