import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { mkdir } from 'node:fs/promises'

const url = process.argv[2], pending = new Map()
const input = createInterface({ input: process.stdin })
let id = 0
let localInboxReads = 0
input.on('line', line => {
  const result = JSON.parse(line)
  const callback = pending.get(result.id)
  pending.delete(result.id)
  if (result.error) callback.reject(Error(result.error))
  else callback.resolve(result.value)
})
function call(method, ...args) {
  if (method === 'Tracker.LocalInbox') localInboxReads++
  return new Promise((resolve, reject) => {
    pending.set(++id, { method, resolve, reject })
    process.stdout.write(JSON.stringify({ id, method, args }) + '\n')
  })
}
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined })
const context = await browser.newContext({ viewport: { width: 960, height: 460 }, locale: 'zh-CN' })
await context.route('**/*', r => r.request().url().startsWith(url + '/') ? r.continue() : r.abort())
await context.exposeFunction('desktopCall', call)
await context.addInitScript(() => {
  window.mygo = { call: window.desktopCall, platform: 'win32', on: () => () => {} }
})
const page = await context.newPage()
page.setDefaultTimeout(15000)
page.on('pageerror', error => console.error('Desktop page error:', error.message))
page.on('requestfailed', request => {
  if (request.resourceType() === 'script') console.error('Script load failed:', new URL(request.url()).pathname, request.failure())
})
const button = name => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
async function launch() {
  await page.goto(url)
  // Wait for hydration and the Go profile lookup before timing individual UI actions.
  await page.getByRole('button', { name: /工作空间：|新建空白资料/ }).first().waitFor({ timeout: 30000 })
}
async function create(name) {
  await button(/工作空间：个人研发空间/).click()
  await page.getByText('新建工作空间', { exact: true }).click()
  await page.locator('#new-team-name').fill(name)
  await button('创建工作空间').click()
  await button(new RegExp('工作空间：' + name)).waitFor()
  await button('需求池').click()
  await button('新建需求').waitFor()
}
async function restart(clear = false) {
  if (clear) await page.evaluate(() => {
    localStorage.clear()
    sessionStorage.clear()
    localStorage.setItem('railmark.teams.v1', '{bad JSON')
  })
  await page.goto('about:blank')
  await call('restart')
  await launch()
}
const title = '支付团队原需求-退款核对'
try {
  await mkdir('.vitest/desktop', { recursive: true })
  await launch()
  await create('支付研发')
  await button('新建需求').click()
  await page.locator('#request-title').fill(title)
  await page.locator('[data-business-line]').click()
  await page.getByRole('option', { name: /新建业务线/ }).click()
  await page.getByRole('textbox', { name: '新业务线名称' }).fill('支付')
  await page.getByRole('textbox', { name: '需求正文' }).locator('p').first().click()
  await page.keyboard.insertText('核对退款流水')
  if (await button('属性与创建').isVisible()) await button('属性与创建').click()
  await button('创建需求').click()
  // A narrow pool shows the unified detail pane in place of the queue after creation.
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  if (await button('打开详情').count()) await button('打开详情').click()
  await page.locator('#comment-input').fill('支付团队原评论')
  await button('发送评论').click()
  await page.locator('#discussion').getByText('支付团队原评论', { exact: true }).waitFor()
  await button('收件箱，0 条未读').click()
  const inbox = page.getByRole('region', { name: '收件箱', exact: true })
  await inbox.getByText('暂无消息', { exact: true }).waitFor()
  assert.ok(localInboxReads > 0, 'Desktop inbox must read the active SQLite profile')
  assert.equal(await inbox.getByText('支付团队原评论').count(), 0, 'Local comments must not notify the author')
  const beforeRestart = localInboxReads
  await restart()
  await button(/工作空间：支付研发/).waitFor()
  await button('收件箱，0 条未读').waitFor()
  assert.ok(localInboxReads > beforeRestart, 'Desktop must re-read the inbox after restart')
  await restart(true)
  await button(/支付研发/).waitFor()
  await page.screenshot({ path: '.vitest/desktop/choose.png' })
  await button('新建空白资料').click()
  await create('供应链研发')
  assert.equal(await button(title).count(), 0)
  await restart(true)
  await button(/供应链研发/).waitFor()
  await button(/支付研发/).click()
  await button(/工作空间：支付研发/).waitFor()
  await button('需求池').click()
  await button(title).click()
  await page.locator('#discussion').getByText('支付团队原评论', { exact: true }).waitFor()
  console.error('Desktop profile create, reopen, replace damaged cache, isolate new team and recover original comments passed')
} catch (err) {
  console.error('Bridge calls:', id, 'pending:', Array.from(pending.values(), p => p.method))
  console.error((await page.locator('body').innerText()).slice(-400))
  await page.screenshot({ path: '.vitest/desktop/failure.png' })
  throw err
} finally {
  await browser.close()
  input.close()
  process.stdin.unref()
}
