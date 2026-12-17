import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const folder = process.argv[3] || 'shots/radius'
mkdirSync(folder, { recursive: true })
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
    page.setDefaultTimeout(2400)
    await page.goto(pathToFileURL(resolve(process.argv[2] || 'src/index.html')).href)
    const capture = async (name, selectors) => {
      await page.waitForTimeout(450)
      const stats = await page.evaluate(
        (sels) =>
          sels.map((selector) => {
            const el = document.querySelector(selector)
            if (!el) return [selector, null]
            const v = getComputedStyle(el)
            return [selector, v.borderRadius, el.clientHeight]
          }),
        selectors,
      )
      const radii = Object.fromEntries(stats.map(([sel, radius]) => [sel, radius]))
      if (name === 'comment') {
        assert.equal(radii['.decision'], radii['.compose-box'])
        assert.equal(radii['.issue'], radii['.jump'])
        assert.equal(radii['.face'], '50%')
      } else if (name === 'mention') {
        assert.equal(radii['.mention-list'], radii['.compose-box'])
      } else {
        const field = radii['.field input']
        assert.ok(field && field !== '0px')
        assert.equal(radii['.field textarea'], field)
        assert.equal(radii['.source-list label:first-of-type'], [field, field, '0px', '0px'].join(' '))
        assert.equal(radii['.source-list label:last-of-type'], ['0px', '0px', field, field].join(' '))
      }
      console.log(width, name, JSON.stringify(stats))
      await page.screenshot({ path: folder + '/' + name + '-' + width + '.png' })
    }
    await page.getByLabel('评论内容').fill('海外通道需要单独确认退款规则。')
    await capture('comment', [
      '.issue',
      '.queue-filter',
      '.step',
      '.step span',
      '.decision',
      '.jump',
      '.jump span',
      '.message',
      '.compose-box',
      '.primary-send',
      '.role',
      '.face',
    ])
    await page.getByRole('button', { name: '提及成员', exact: true }).click()
    await capture('mention', ['.mention-list', '.mention-list button', '.compose-box'])
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '转为待确认事项', exact: true }).first().click()
    await capture('quote', [
      '.sheet',
      '.source-list label:first-of-type',
      '.source-list label:last-of-type',
      '.field input',
      '.field textarea',
      '.modal__footer button.button',
      '.modal__close-trigger',
    ])
    await page.close()
  }
} finally {
  await browser.close()
}
