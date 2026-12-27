import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { appControls, connectApp, waitFor } from './webview-page.mjs'
import assert from 'node:assert/strict'

assert.equal(process.env.RAILMARK_RUNNER, 'github-hosted')
assert.equal(process.platform, 'win32')
const [, , exe, reopen] = process.argv
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const { port } = socket.address()
await new Promise(resolve => socket.close(resolve))
const env = { ...process.env, LOCALAPPDATA: process.env.RAILMARK_LOCAL, APPDATA: process.env.RAILMARK_ROAMING,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port }
const app = spawn(exe, [], { env })
const finished = once(app, 'exit')
let connection
let page
try {
  connection = await connectApp(port)
  page = appControls(connection.send)
  await waitFor('desktop bridge', () => page.evaluate('window.mygo?.platform'))
  assert.equal(await page.evaluate('location.origin'), 'http://mygo.localhost')
  assert.equal(await page.evaluate('window.mygo.platform'), 'win32')
  const locale = await page.evaluate('window.mygo.locale || document.documentElement.lang || ""')
  const en = String(locale).toLowerCase().startsWith('en')
  const label = (zh, english) => (en ? english : zh)
  await page.click(label('需求池', 'Backlog'))
  await page.button(label('搜索或命令 (Ctrl + K)', 'Search or run a command (Ctrl + K)'))
  console.log('Connected to the Windows desktop workspace (' + (locale || 'unknown') + ')')
  const title = '安装升级回归 RM-01'
  if (!reopen) {
    await page.click(label('新建需求', 'New issue'))
    await page.fill('#request-title', title)
    await page.clickField('[data-business-line]')
    await page.click(label('新建业务线…', 'New workstream…'), 'option')
    await page.fill('input[data-business-line]', '回归')
    await page.clickField('#request-background p')
    await page.insertText('安装升级回归验收说明')
    const toggle = label('属性与创建', 'Properties and create')
    const hasToggle = await page.evaluate(`Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === ${JSON.stringify(toggle)} && b.getClientRects().length > 0)`)
    if (hasToggle) await page.click(toggle)
    await page.click(label('创建需求', 'Create issue'))
    await waitFor('new requirement in review pane', () =>
      page.evaluate(`Array.from(document.querySelectorAll('h2')).some(h => h.textContent === ${JSON.stringify(title)} && h.getClientRects().length)`))
    await page.click(label('打开详情', 'Open details'))
  } else {
    await page.click(title)
  }
  await page.field('#comment-input')
  console.log(reopen ? 'Reopened persisted requirement' : 'Created test requirement')
  const current = await page.evaluate('window.mygo.windowId')
  assert.equal(typeof current, 'number')
  await page.evaluate('void window.mygo.window.minimize()')
  await waitFor('minimized window', () => page.evaluate('window.mygo.windowActive === false'))
  // Start the portable binary against the installed app's data, without a usable temp socket.
  const missing = resolve(process.env.RAILMARK_LOCAL, '不存在', 'temp')
  const second = spawn(resolve('dist/windows/x64/Railmark.exe'), [], { env: { ...env, TEMP: missing, TMP: missing } })
  const [code] = await once(second, 'exit', { signal: AbortSignal.timeout(10000) })
  assert.equal(code, 0)
  await waitFor('original active window', () => page.evaluate('window.mygo.windowActive && document.visibilityState === "visible"'))
  assert.equal(await page.evaluate('window.mygo.windowId'), current)
  await page.field('#comment-input')
  console.log('Portable launch restored the original window')
  connection.close()
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'if (!(Get-Process -Id ' + app.pid + ').CloseMainWindow()) {exit 1}'])
  await Promise.race([finished, delay(12000, null, { ref: false })])
  assert.equal(app.exitCode, 0)
} catch (error) {
  if (page && connection) {
    try {
      const diag = await page.evaluate(`({
        alerts: Array.from(document.querySelectorAll('[role="alert"]')).filter(el => el.getClientRects().length).map(el => el.textContent?.trim()).filter(Boolean),
        headings: Array.from(document.querySelectorAll('h2')).filter(el => el.getClientRects().length).map(el => el.textContent?.trim()).filter(Boolean),
      })`)
      console.error('Smoke diagnostics:', JSON.stringify(diag))
    } catch { /* Best-effort diagnostics only. */ }
  }
  throw error
} finally {
  connection?.close()
  if (app.exitCode === null) app.kill()
}
