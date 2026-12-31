import { chromium } from 'playwright'
import { build } from 'vite'
import { createInterface } from 'node:readline'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const space = process.argv[2]
if (space !== '--check' && process.env.RAILMARK_LIVE_KICKOFF !== '1') throw Error('use TestKickoffLive')
const bundled = await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: 'silent',
  resolve: { tsconfigPaths: true },
  define: { 'process.env': '{}', 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    cssCodeSplit: false,
    target: 'es2022',
    lib: { entry: resolve('tests/browser/kickoff-live-client.tsx'), formats: ['iife'], name: 'DesktopFixture' },
  },
})
const out = (Array.isArray(bundled) ? bundled[0] : bundled).output
const js = out.find((f) => f.type === 'chunk').code
const css = out.find((f) => f.fileName.endsWith('.css')).source
const reader = createInterface({ input: process.stdin }),
  pending = new Map()
let id = 0
reader.on('line', (line) => {
  const response = JSON.parse(line),
    job = pending.get(response.id)
  pending.delete(response.id)
  if (response.error) job.reject(Error(response.error))
  else job.resolve(response.value)
})
const call = (method, ...args) =>
  new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject })
    process.stdout.write(JSON.stringify({ id, method, args }) + '\n')
  })
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined })
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1328, height: 820 } })
const folder = '.vitest/kickoff-live'
const shots = (label) => page.screenshot({ path: folder + '/' + label + '.png' })
const button = (name) => page.getByRole('button', { name, exact: true })
const clean = async () => assert.deepEqual(await call('KickoffTest.Receipt'), { runs: 0, saves: 0, invoked: 0, completed: 0 })
const observe = () => page.evaluate(() => window.fixture.observe())
const task =
  '在隔离演示环境整理「超时重试」业务规则。仅交付一份中文需求澄清与验收清单，由需求主持 Bot 先核对规则，产出需求文档供我签署，不涉及代码、部署、外部操作或真实用户。仅管理员可以在记录详情手动重试超时的投递；同一记录最多重试三次；投递中禁用按钮；每次复用原请求体，记录操作人、时间和结果。成功后隐藏重试入口，最终失败保留记录，不自动重试。'
const answer =
  '只输出当前需求的规则清单，不新增任何功能。仅允许工作区管理员对超时记录手动重试，达到三次上限后禁止重试，重试成功后隐藏入口，重试失败不自动重试。其余均按原始描述。'
try {
  await mkdir(folder, { recursive: true })
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => console.error('browser error', e.message.slice(0, 160)))
  await page.route('**/*', (r) =>
    r.request().url() === 'http://127.0.0.1/railmark-test'
      ? r.fulfill({ contentType: 'text/html', body: '<html lang="zh-CN"><body><div id="root"></div></body></html>' })
      : r.abort(),
  )
  await page.goto('http://127.0.0.1/railmark-test')
  await page.exposeFunction('desktopCall', call)
  await page.evaluate(() => {
    window.mygo = {
      call: window.desktopCall,
      on: () => () => {},
      channel: () => ({ close() {} }),
      platform: 'darwin',
      locale: 'zh-CN',
    }
  })
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ content: js })
  assert(await page.evaluate(() => typeof window.DesktopFixture?.boot === 'function'))
  if (space !== '--check') {
    await page.evaluate(async (key) => {
      window.fixture = await window.DesktopFixture.boot(key)
    }, space)
    await button('需求助手').click()
    await page.getByLabel('原始需求').fill(task)
    await button('开始澄清').click()
    for (let i = 0; i < 3; i++) {
      await button('核对草稿').or(page.getByLabel('补充回答')).first().waitFor({ timeout: 140000 })
      if (await button('核对草稿').isVisible()) break
      if (i === 2) throw Error('clarification has unresolved questions')
      await page.getByLabel('补充回答').fill(answer)
      await button('发送').click()
      await page.waitForFunction((n) => window.fixture.observe().answers > n, i, { timeout: 140000 })
    }
    await button('核对草稿').click()
    await shots('review')
    await button('确认需求').click()
    await button('正在生成业务流程图').or(button('查看业务流程图')).click({ timeout: 140000 })
    await page.locator('.react-flow__node-business').first().waitFor({ timeout: 140000 })
    await page.waitForTimeout(500)
    console.error('Business graph', await page.locator('.react-flow__node-business').count(), 'nodes')
    await shots('diagram')
    await page.keyboard.press('Escape')
    await clean()
    await button('安排开工').click()
    await page.waitForFunction(() => window.fixture.observe().botCount > 0, null, { timeout: 140000 })
    await button('预览开工').click()
    await button('确认开工').waitFor({ timeout: 45000 })
    await page.waitForTimeout(700)
    await clean()
    await shots('preview')
    await button('确认开工').click()
    await page.waitForFunction(
      () => {
        const x = window.fixture.observe()
        return !!x.status && !x.busy
      },
      null,
      { timeout: 270000 },
    )
    const first = await observe()
    if (first.status === 'blocked' && first.stage === 'freeze' && (await call('KickoffTest.Receipt')).runs === 0) {
      console.error('Approving the synthetic requirement gate for the fixture owner')
      await page.evaluate(() => window.fixture.accept())
    }
    await page.waitForTimeout(400)
    const result = await page.evaluate(() => window.fixture.verify())
    console.error('SQLite readback and replay', result)
    assert.deepEqual(await call('KickoffTest.Receipt'), { saves: 1, runs: 1, invoked: 1, completed: 1 })
    await shots('receipt')
  }
} catch (error) {
  console.error('fixture failure:', error.message.slice(0, 500))
  console.error('alerts:', (await page.getByRole('alert').allTextContents()).join(' ').slice(0, 250))
  console.error('state:', await observe().catch(() => null))
  await shots('failure').catch(() => {})
  process.exitCode = 1
} finally {
  await browser.close()
  reader.close()
  process.stdin.destroy()
}
