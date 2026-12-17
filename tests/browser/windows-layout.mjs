import { checkFocus } from './windows-focus.mjs'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const screens = [
  [1366, 768, 1], [1920, 1080, 1], [1920, 1080, 1.25], [1920, 1080, 1.5],
  [2560, 1440, 1.25], [2560, 1440, 1.5], [3840, 2160, 1.75], [3840, 2160, 2],
  [1440, 900], [1280, 720], [1024, 768], [900, 650], [840, 590], [390, 844], [320, 700],
]

export async function review(browser, url, title) {
  const dir = resolve('.vitest/windows-review')
  await mkdir(dir, { recursive: true })
  const results = []
  const state = JSON.parse(await readFile('.vitest/windows-state.json', 'utf8'))
  state.origins[0].origin = url
  for (const [w, h, scale] of screens) {
    const dpr = scale ?? 1
    const width = Math.round(w / dpr), height = Math.round(h / dpr)
    const name = w + 'x' + h + (scale ? '-' + scale * 100 : '-css')
    const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN', storageState: state,
      colorScheme: 'light', deviceScaleFactor: dpr, reducedMotion: width === 840 ? 'reduce' : 'no-preference' })
    await context.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }))
    await context.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort())
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(7000)
    const button = name => page.getByRole('button', { name, exact: true }).first()
    const shot = async suffix => {
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(400)
      await page.screenshot({ path: resolve(dir, name + '-' + suffix + '.jpg'), quality: 86, scale: 'css' })
    }
    console.log('Reviewing', name)
    await page.goto(url)
    await button('搜索或命令 (Ctrl + K)').waitFor()
    if (width < 768) await button('打开导航菜单').click()
    await button('需求池').click()
    await button(title).click()
    await page.locator('#comment-input').waitFor()
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme })
      await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, colorScheme)
      await shot(colorScheme)
      const info = await page.evaluate(() => {
        const detail = document.querySelector('article[data-properties]')
        const scroll = detail.closest('[data-slot="scroll-area-viewport"]')
        const timeline = detail.querySelector('ol[aria-label="交接时间线"]')
        const vertical = timeline.scrollHeight - timeline.clientHeight
        const visible = detail.checkVisibility({ checkOpacity: true })
        const columns = detail.dataset.queue === 'true' ? 3 : detail.dataset.properties === 'true' ? 2 : 1
        const overflow = [document.documentElement, detail, scroll, ...detail.querySelectorAll('aside')]
          .map(node => node.scrollWidth - node.clientWidth)
        return { columns, vertical, visible, dpr: devicePixelRatio, overflow, gutter: scroll.offsetWidth - scroll.clientWidth }
      })
      results.push({ name, width, height, colorScheme, ...info })
      assert.ok(info.visible && info.overflow.every(px => px <= 1), JSON.stringify(info))
      assert.equal(info.vertical, 0, 'Timeline has a spurious vertical scrollbar')
      assert.equal(info.dpr, dpr)
      if (width <= 900) assert.equal(info.columns, 1)
      if (width >= 1440) assert.equal(info.columns, 3)
    }
    if (width <= 900) {
      await button('打开属性和交接记录').click()
      await page.getByRole('dialog').waitFor()
      await shot('drawer')
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
    }
    if (width === 840) await checkFocus(page, button)
    if (width === 840 || width === 1440) {
      await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
      await page.keyboard.press('Control+k')
      await page.getByRole('dialog').waitFor()
      await page.keyboard.press('Tab')
      await shot('contrast')
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await page.keyboard.press('Control+,')
      await page.getByRole('heading', { name: '工作区设置' }).waitFor()
      await page.keyboard.press('Escape')
      await page.locator('#comment-input').waitFor()
    }
    assert.deepEqual(errors, [])
    await context.close()
  }
  await writeFile(resolve(dir, 'matrix.json'), JSON.stringify(results, null, 1) + '\n')
}
