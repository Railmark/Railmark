import { expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { Detail, seed } from './handoff-fixture'

const saveButton = () => page.getByRole('button', { name: /^保存/ })
const discardButton = () => page.getByRole('button', { name: '放弃', exact: true })
const toolbar = () => page.getByRole('toolbar', { name: '快捷格式' })

function selectText(root: Element, needle: string) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const start = node.textContent?.indexOf(needle) ?? -1
    if (start < 0) continue
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + needle.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    ;(root as HTMLElement).focus()
    document.dispatchEvent(new Event('selectionchange'))
    return
  }
  throw new Error(`Text not found in editor: ${needle}`)
}

it('edits inline by default with zero-shift inline dirty bar, saves rich content, and reloads', async () => {
  await seed()
  const view = await render(<Detail />)
  await expect.element(page.getByText(/更新于/)).toBeVisible()
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(page.getByText('属性即改即存')).not.toBeInTheDocument()
  expect(editor.element().classList.contains('tiptap')).toBe(true)
  const firstHeading = editor.element().querySelector('h2')
  expect(firstHeading).not.toBeNull()
  expect(getComputedStyle(firstHeading!).marginTop).toBe('0px')
  const strip = document.querySelector<HTMLElement>('[class*="quickAddStrip"]')
  if (strip?.nextElementSibling) {
    const stripRect = strip.getBoundingClientRect()
    const nextRect = strip.nextElementSibling.getBoundingClientRect()
    const btnRect = strip.querySelector('button')!.getBoundingClientRect()
    expect(Math.abs((btnRect.top - stripRect.top) - (nextRect.top - btnRect.bottom))).toBeLessThanOrEqual(1)
  }
  const beforeTop = editor.element().getBoundingClientRect().top
  await editor.click()
  await expect.element(editor).toHaveFocus()
  await expect.element(toolbar()).not.toBeInTheDocument()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)

  await userEvent.keyboard('退款失败说明')
  await expect.element(page.getByText('未保存修改')).toBeVisible()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)
  await saveButton().click()
  await expect.element(page.getByText('未保存修改')).not.toBeVisible()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)

  const saved = (await WorkspaceAdapter.loadWorkspace()).requirements[0]
  expect(saved.bodyDocument).toContain('退款失败说明')
  await view.unmount()
  const store = useWorkspace.getState()
  await store.saveRequirementEdit(saved.id, { priority: 'high', revision: saved.revision })
  await store.quickCreateSubIssue(saved.id, '接入重试接口')
  await store.updateRequirementState(saved.id, 'in_progress')
  const reloaded = (await WorkspaceAdapter.loadWorkspace()).requirements[0]
  expect(reloaded.bodyDocument).toBe(saved.bodyDocument)
  await render(<Detail />)
  await expect.element(page.getByText(/退款失败说明/)).toBeVisible()
})

it('shows inline dirty controls on change and restores baseline when discarded without shifting', async () => {
  await seed()
  await render(<Detail />)
  const editor = page.getByRole('textbox', { name: '需求正文' })
  const beforeTop = editor.element().getBoundingClientRect().top
  await editor.click()
  await userEvent.keyboard('临时草稿内容')
  await expect.element(page.getByText('未保存修改')).toBeVisible()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)
  await discardButton().click()
  await expect.element(page.getByText('未保存修改')).not.toBeVisible()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)
  expect(editor.element().textContent).not.toContain('临时草稿内容')
  expect(editor.element().textContent).toContain('重试入口')
})

it('opens selection BubbleMenu only on non-empty selection inside narrow viewport with Δy = 0px', async () => {
  await page.viewport(360, 780)
  await seed()
  await render(<Detail />)
  const editor = page.getByRole('textbox', { name: '需求正文' })
  const beforeTop = editor.element().getBoundingClientRect().top
  await editor.click()
  await expect.element(toolbar()).not.toBeInTheDocument()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)

  selectText(editor.element(), '重试入口')
  await expect.element(toolbar()).toBeVisible()
  expect(Math.abs(editor.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(0.5)
  const rect = toolbar().element().getBoundingClientRect()
  expect(rect.left).toBeGreaterThanOrEqual(0)
  expect(rect.right).toBeLessThanOrEqual(360)
})

it('inserts acceptance checklist items from selection BubbleMenu and persists progress', async () => {
  await page.viewport(1280, 820)
  await seed()
  await render(<Detail />)
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await page.getByText('重试入口与重复提交保护').click()
  await userEvent.keyboard('{End}{Enter}待办项')
  await userEvent.dblClick(page.getByText('待办项'))
  await expect.element(toolbar()).toBeVisible()
  await toolbar().getByRole('button', { name: '验收项' }).click()
  await page.elementLocator(editor.element().querySelector('[data-checked] span')!).click()
  await userEvent.keyboard('成功只通知一次')
  const checks = editor.getByRole('checkbox', { name: '验收项' })
  await expect.element(checks.first()).toBeVisible()
  await checks.first().click()
  await expect.element(checks.first()).toBeChecked()
  await saveButton().click()
  const progress = page.getByRole('progressbar', { name: '验收清单' })
  await expect.element(progress).toHaveAttribute('max', '1')
  await expect.element(progress).toHaveAttribute('value', '1')
})

it('does not wrap hidden dirty controls into a phantom row at 360px width', async () => {
  await page.viewport(360, 780)
  await seed()
  await render(<Detail />)
  const editor = page.getByRole('textbox', { name: '需求正文' })
  const attrBar = document.querySelector<HTMLElement>('[class*="attributionBar"]')!
  const attrLeft = document.querySelector<HTMLElement>('[class*="attributionLeft"]')!
  const beforeH2 = editor.element().querySelector('h2')!
  expect(Math.abs(attrBar.getBoundingClientRect().height - attrLeft.getBoundingClientRect().height)).toBeLessThanOrEqual(1)
  const beforeGap = beforeH2.getBoundingClientRect().top - attrBar.getBoundingClientRect().bottom
  expect(beforeGap).toBeLessThanOrEqual(16)
  await editor.click()
  await userEvent.keyboard('窄屏脏态测试')
  await expect.element(page.getByText('未保存修改')).toBeVisible()
  const dirtyBar = document.querySelector<HTMLElement>('[class*="dirtyInline"]')!
  await expect.poll(() => getComputedStyle(dirtyBar).opacity).toBe('1')
  const afterH2 = editor.element().querySelector('h2')!
  const afterGap = afterH2.getBoundingClientRect().top - attrBar.getBoundingClientRect().bottom
  expect(Math.abs(afterGap - beforeGap)).toBeLessThanOrEqual(0.5)
})
