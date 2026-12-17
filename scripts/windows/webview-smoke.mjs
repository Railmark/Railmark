import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

assert.equal(process.env.RAILMARK_RUNNER, 'github-hosted')
assert.equal(process.platform, 'win32')
const [, , exe, reopen] = process.argv
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const { port } = socket.address()
socket.close()
const env = { ...process.env, LOCALAPPDATA: process.env.RAILMARK_LOCAL, APPDATA: process.env.RAILMARK_ROAMING,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port }
const app = spawn(exe, [], { env })
const finished = once(app, 'exit')
try {
  const url = 'http://127.0.0.1:' + port
  let browser
  for (let i = 0; i < 100 && !browser; i++) {
    assert.equal(app.exitCode, null)
    try {
      const result = await fetch(url + '/json/list', { signal: AbortSignal.timeout(1000) })
      if ((await result.json()).some(x => x.url.startsWith('http://mygo.localhost/'))) {
        browser = await chromium.connectOverCDP(url, { timeout: 5000 })
      }
    } catch { /* WebView2 may still be creating its controller. */ }
    if (!browser) await delay(300)
  }
  assert.ok(browser, 'WebView2 page did not start')
  const page = browser.contexts()[0].pages().find(p => p.url().startsWith('http://mygo.localhost/'))
  assert.ok(page)
  page.setDefaultTimeout(12000)
  const button = name => page.getByRole('button', { name, exact: true }).first()
  await button('需求池').click()
  assert.equal(await page.evaluate(() => window.mygo?.platform), 'win32')
  await button('搜索或命令 (Ctrl + K)').waitFor()
  const title = '安装升级回归 RM-01'
  if (!reopen) {
    await button('新建需求').click()
    await page.locator('#request-title').fill(title)
    await button('创建需求').click()
  }
  await button(title).click()
  await page.locator('#comment-input').waitFor()
  const current = await page.evaluate(() => window.mygo.windowId)
  await page.evaluate(() => { void window.mygo.window.minimize() })
  await page.waitForFunction(() => !window.mygo.windowActive, null, { polling: 100 })
  // Start the portable binary against the installed app's data, without a usable temp socket.
  const missing = resolve(process.env.RAILMARK_LOCAL, '不存在', 'temp')
  const second = spawn(resolve('dist/windows/x64/Railmark.exe'), [], { env: { ...env, TEMP: missing, TMP: missing } })
  const [code] = await once(second, 'exit', { signal: AbortSignal.timeout(10000) })
  assert.equal(code, 0)
  await page.waitForFunction(id => window.mygo.windowId === id && window.mygo.windowActive &&
    document.visibilityState === 'visible', current, { polling: 100 })
  await page.locator('#comment-input').waitFor()
  await browser.close()
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'if (!(Get-Process -Id ' + app.pid + ').CloseMainWindow()) {exit 1}'])
  await Promise.race([finished, delay(12000, null, { ref: false })])
  assert.equal(app.exitCode, 0)
} finally {
  if (app.exitCode === null) app.kill()
}
