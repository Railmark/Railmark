import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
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
const windows = process.argv.includes('--windows')
const evidence = resolve(windows ? '.vitest/windows-discussion' : 'docs/review/discussion')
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
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined, headless: true,
  args: windows ? ['--disable-features=OverlayScrollbar'] : [],
  ignoreDefaultArgs: windows ? ['--hide-scrollbars'] : [],
})
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  if (windows) await context.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }))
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
  const errors = []
  context.on('page', (tab) => tab.on('pageerror', (e) => errors.push(e.message)))
  p.on('pageerror', (e) => errors.push(e.message))
  const button = (name, tab = p) => tab.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const field = (name) => p.getByLabel(name, { exact: true })
  const snap = async (name) => {
    await p.mouse.move(0, 0)
    await p.waitForTimeout(400)
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), p.viewportSize().width)
    await p.screenshot({ path: resolve(evidence, name + '.png') })
  }
  const title = '退款失败允许重试'
  const open = async (tab) => {
    await tab.goto(url)
    await button('需求池', tab).click()
    await button(title, tab).click()
    await tab.locator('#comment-input').waitFor()
  }
  await p.goto(url)
  await button('需求池').click()
  await button('新建需求').click()
  await p.locator('#request-title').fill(title)
  await p.locator('[data-business-line]').click()
  await p.getByRole('option', { name: /新建业务线/ }).click()
  await p.getByRole('textbox', { name: '新业务线名称' }).fill('支付')
  await p.getByRole('textbox', { name: '需求正文' }).locator('p').first().click()
  await p.keyboard.insertText('核对退款流水')
  if (await button('属性与创建').isVisible()) await button('属性与创建').click()
  await button('创建需求').click()
  await button(title).waitFor()
  await p.evaluate(() => {
    const key = 'railmark.web_workspace.v1:web:1'
    const data = JSON.parse(localStorage.getItem(key))
    const teams = JSON.parse(localStorage.getItem('railmark.teams.v1'))
    const members = ['小林', '小周', '小林'].map((displayName, i) => ({
      displayName,
      id: ++teams.nextId,
      kind: 'human',
      enabled: true,
      teamId: 1,
      jobs: [i === 1 ? '产品' : '研发'],
    }))
    teams.actors.push(...members)
    teams.squads[0].actorIds.push(members[0].id, members[1].id)
    teams.squads.push({ ...teams.squads[0], id: ++teams.nextId, name: '交易小队', actorIds: [members[2].id] })
    localStorage.setItem('railmark.teams.v1', JSON.stringify(teams))
    const issue = data.requirements[0]
    Object.assign(issue, {
      assigneeActorId: members[0].id,
      engineerId: members[0].id,
      assignee: '小林',
      productActorId: members[1].id,
      background: '银行通道超时后，用户可以在订单详情页重新提交退款。',
      acceptance: '退款失败允许再次提交',
    })
    data.requirements.push({ ...issue, id: data.nextId++, key: 'RM-204', title: '支付回调幂等校验' })
    localStorage.setItem(key, JSON.stringify(data))
  })
  await open(p)
  const body = p.locator('#comment-input')
  await body.fill('每笔退款最多额外重试 3 次，跨境订单也适用吗？')
  await open(p)
  assert.match(await body.inputValue(), /跨境订单/)
  await button('发送评论').click()
  await button('回复').click()
  await body.fill('同意国内零售规则，跨境等渠道答复。@小林')
  await p.getByRole('option', { name: /交易小队/ }).waitFor()
  await snap('mention')
  await p.getByRole('option', { name: /交易小队/ }).click()
  await button('发送回复').click()
  await button(/讨论 2/).click()
  await snap('reply')
  await mkdir('.vitest', { recursive: true })
  await writeFile('.vitest/discussion-seed.json', await p.evaluate(() => JSON.stringify({ ...localStorage })))
  await button('转为待确认事项').click()
  await p
    .getByRole('dialog')
    .getByText(/同意国内零售/)
    .click()
  await field('待确认问题').fill('国内零售每笔退款的额外重试上限是多少？')
  await field('适用范围').fill('国内零售订单')
  await field('研发建议').fill('最多额外重试 3 次，首次不计入。')
  await p.getByRole('button', { name: /关联验收条款/ }).click()
  await p.getByRole('option', { name: '退款失败允许再次提交' }).click()
  await snap('quote')
  await button('提交给产品确认').click()
  await field('产品结论 1').fill('国内零售每笔最多额外重试 3 次，首次不计入。')
  await button('暂存结论').click()
  await p.getByText('结论已暂存').waitFor()
  await open(p)
  await button('产品确认').click()
  assert.match(await field('产品结论 1').inputValue(), /首次不计入/)
  await button('退回补充').click()
  await field('退回原因').fill('请补充不适用的渠道')
  await button('确认退回').click()
  await button('补充并重新提交').click()
  await field('影响范围 1').fill('国内零售订单，不含跨境渠道')
  await button('提交确认请求').click()
  await field('产品结论 1').fill('每笔最多额外重试 3 次，首次不计入。')
  await snap('confirm')
  await button('最终确认').click()
  await button('继续研发').click()
  await button(/查看正式结论/).click()
  await button(/引用评论 2/).click()
  await p.waitForFunction(() => document.activeElement?.tagName === 'ARTICLE')
  await open(p)
  if (windows) {
    await writeFile('.vitest/windows-state.json', JSON.stringify(await context.storageState()))
    await (await import('./windows-layout.mjs')).review(browser, url, title)
  }
  const viewports = [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [320, 700],
  ]
  for (const [width, height] of viewports) {
    await p.setViewportSize({ width, height })
    for (const colorScheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme })
      await button('回到需求').click()
      await snap('detail-' + width + '-' + colorScheme)
      await button(/讨论 2/).click()
      await snap('thread-' + width + '-' + colorScheme)
    }
    if (width < 500) {
      await button('另提问题').click()
      const question = p.getByRole('textbox', { name: '待确认问题' })
      if (width === 390) await question.fill('跨境是否支持手动重试？')
      else assert.equal(await question.inputValue(), '跨境是否支持手动重试？')
      await snap('quote-' + width)
      await field('研发建议').fill('仅记录渠道风险，等渠道确认。')
      await p
        .getByRole('dialog')
        .getByText(/本地记录，不会/)
        .scrollIntoViewIfNeeded()
      assert.ok(await button('提交给产品确认').isDisabled())
      await p.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click()
      await p.getByRole('dialog').waitFor({ state: 'hidden' })
    }
    console.log('Viewport passed', width, height)
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  const b = await context.newPage()
  await open(b)
  await Promise.all([body.fill('标签 A'), b.locator('#comment-input').fill('标签 B')])
  await Promise.all([button('发送评论').click(), button('发送评论', b).click()])
  for (const tab of [p, b]) {
    await button(/讨论 4/, tab).waitFor()
    await open(tab)
    await button(/讨论 4/, tab).waitFor()
    const events = await tab.evaluate(
      () => JSON.parse(localStorage.getItem('railmark.web_workspace.v1:web:1')).planning.handoffs,
    )
    assert.equal(events.filter((h) => h.action === 'confirm').length, 1)
    assert.equal(events.at(-1).status, 'continued')
    assert.equal(events.at(-1).questions[0].sources.length, 2)
    assert.equal(events.at(-1).questions[0].clause, '退款失败允许再次提交')
  }
  await p.setViewportSize({ width: 320, height: 700 })
  await button(/讨论 4/).click()
  await body.fill('手机补充：跨境保持待议。')
  await button('发送评论').click()
  await button(/讨论 5/).waitFor()
  await button(/查看正式结论/).click()
  await button(/引用评论 2/).click()
  await p.waitForFunction(() => document.activeElement?.tagName === 'ARTICLE')
  await snap('return-320')
  assert.deepEqual(errors, [])
  console.log(
    'Draft, mention, reply, two citations, draft answer, return, revise, confirm, continue, two-way links and concurrent tabs passed',
  )
} catch (e) {
  console.error(e.stack)
  for (const tab of browser.contexts()[0].pages()) {
    console.log((await tab.locator('body').innerText()).slice(-900))
    await tab.screenshot({ path: resolve('.vitest', 'discussion-failure.png') })
  }
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
