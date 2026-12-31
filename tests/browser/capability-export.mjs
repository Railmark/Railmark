// Usage: node tests/browser/capability-export.mjs <offline-export-path | https://preview.vercel.app>
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'

const target = process.argv[2] || 'out'
const live = target.startsWith('https://')
const base = live ? new URL(target).origin : 'https://railmark.test'
if (live) assert(new URL(base).hostname.endsWith('.vercel.app'))
const root = live ? '' : await realpath(target)
const types = {
  '.js': 'application/javascript', '.css': 'text/css', '.woff2':'font/woff2',
  '.html':'text/html; charset=utf-8', '.svg':'image/svg+xml', '.txt':'text/plain',
}
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined, chromiumSandbox:true })
try {
  const ctx = await browser.newContext({ locale:'zh-CN', viewport:{width:1366,height:830},
    serviceWorkers:'block', acceptDownloads:false })
  const violations = []
  const errors = []
  await ctx.routeWebSocket('**/*', ws => ws.close())
  await ctx.route('**/*', async route => {
    const req = route.request()
    const u = new URL(req.url())
    if (u.origin !== base || req.method() !== 'GET') {
      if (!live || req.method() !== 'GET') violations.push(req.method() + ' ' + u.origin)
      return route.abort()
    }
    if (live) return route.continue()
    const file = await realpath(resolve(root, '.' + (u.pathname === '/' ? '/index.html' : u.pathname))).catch(() => '')
    if (!file.startsWith(root + sep)) return route.fulfill({status:404})
    const body = await readFile(file).catch(() => null)
    return route.fulfill(body ? {body, contentType:types[extname(file)] || 'application/octet-stream'} : {status:404})
  })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(e.message))
  p.setDefaultTimeout(18000)
  const control = (role,name) => p.getByRole(role,{name,exact:true})
  const tab = name => control('tab',name)
  const checkRoute = async key => {
    await p.waitForURL(base + '/#/settings/' + key)
    assert.equal(new URL(p.url()).origin,base)
  }
  const response = await p.goto(base+'/#/settings/capabilities',{waitUntil:'domcontentloaded'})
  assert.equal(response.status(),200)
  await control('heading','能力中心').waitFor()
  for (const name of ['外观与主题','协作与通知','AI 与模型','能力中心']) await tab(name).waitFor()
  await p.getByText('请在桌面端检测和管理本机工具。',{exact:true}).waitFor()
  assert.equal(await control('button','添加目标').count(),0)
  if (process.env.RAILMARK_SNAPSHOT) await p.screenshot({path:process.env.RAILMARK_SNAPSHOT})
  await control('button','网页读取设置').click()
  await checkRoute('browser')
  await control('region','网页读取设置').waitFor()
  await p.reload({waitUntil:'domcontentloaded'})
  await control('button','返回能力中心').click()
  await checkRoute('capabilities')
  await tab('AI 与模型').click()
  await checkRoute('ai')
  await p.getByText('轨道二 · 本地 Agent Runner',{exact:true}).waitFor()
  await tab('协作与通知').click()
  await checkRoute('collab')
  await tab('外观与主题').click()
  await p.waitForURL(base+'/#/settings')
  await tab('能力中心').click()
  await checkRoute('capabilities')
  await p.keyboard.press('Escape')
  await p.waitForURL(url => !url.hash.startsWith('#/settings'))
  assert.deepEqual(errors,[])
  assert.deepEqual(violations,[])
  console.log(live?'Vercel preview':'Network-blocked local export', 'passed: four tabs, Web limits, legacy deep link/reload, navigation and Escape')
  await ctx.close()
} finally {
  await browser.close()
}
