import assert from 'node:assert/strict'

export async function checkFocus(page, button) {
  await button('打开属性和交接记录').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('[data-action=return] summary').click()
  await dialog.getByRole('button', { name: /引用评论 1/ }).press('Enter')
  await dialog.waitFor({ state: 'hidden', timeout: 2500 })
  await page.waitForFunction(() => document.activeElement?.tagName === 'ARTICLE')
  const visible = await page.evaluate(() => {
    const { top, bottom } = document.activeElement.getBoundingClientRect()
    return bottom > 0 && top < innerHeight
  })
  assert.ok(visible)
  await button('打开需求队列').click()
  await dialog.getByRole('button', { name: /支付回调幂等校验/ }).press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.id === 'requirement-detail-title')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder(/输入 RM-编号/).fill('退款失败')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.id === 'requirement-detail-title')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'edit-request-title')
}
