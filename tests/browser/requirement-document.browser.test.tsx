import { expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { Detail, seed } from './handoff-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })

it('saves formatting and the four plain-text fields together, then reloads the document', async () => {
  await seed()
  const view = await render(<Detail />)
  await button('编辑需求内容').click()
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(editor).toHaveFocus()
  await button('粗体').click()
  await userEvent.keyboard('退款失败')
  await button('保存需求').click()
  await expect.element(editor).not.toBeInTheDocument()
  const saved = (await WorkspaceAdapter.loadWorkspace()).requirements[0]
  expect(saved).toMatchObject({
    background: '退款失败', implementation: '重试入口与重复提交保护', scope: '', acceptance: '退款失败允许再次提交',
  })
  expect(saved.bodyDocument).toContain('"type":"bold"')
  await view.unmount()
  const store = useWorkspace.getState()
  await store.saveRequirementEdit(saved.id, { priority: 'high', revision: saved.revision })
  await store.quickCreateSubIssue(saved.id, '接入重试接口')
  await store.updateRequirementState(saved.id, 'in_progress')
  const reloaded = (await WorkspaceAdapter.loadWorkspace()).requirements[0]
  expect(reloaded.bodyDocument).toBe(saved.bodyDocument)
  await render(<Detail />)
  await expect.element(page.getByText('退款失败', { exact: true })).toBeVisible()
  expect(page.getByText('退款失败', { exact: true }).element().tagName).toBe('STRONG')
})

it('requires confirmation to replace the draft and allows undoing the replacement', async () => {
  await seed()
  await render(<Detail />)
  await button('编辑需求内容').click()
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(editor).toHaveFocus()
  await button('模板').click()
  await button('问题修复').click()
  await button('替换草稿').click()
  expect(editor.element().textContent).toContain('重试入口')
  await button('确认替换').click()
  expect(editor.element().textContent).toContain('复现步骤')
  await expect.element(button('保存需求')).toBeDisabled()
  await button('撤销').click()
  expect(editor.element().textContent).toContain('重试入口')
  await expect.element(button('保存需求')).toBeDisabled()
})

it('keeps the formatting popup clear of the toolbar on a narrow screen', async () => {
  await page.viewport(360, 780)
  await seed()
  await render(<Detail />)
  await button('编辑需求内容').click()
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(editor).toHaveFocus()
  await userEvent.keyboard('退款失败{Shift>}{ArrowLeft>4}{/Shift}')
  const popup = page.getByRole('group', { name: '选区格式' })
  await expect.element(popup).toBeVisible()
  const toolbar = page.getByRole('group', { name: '正文工具栏' }).element().getBoundingClientRect()
  const rect = popup.element().getBoundingClientRect()
  expect(rect.top).toBeGreaterThanOrEqual(toolbar.bottom)
  expect(rect.left).toBeGreaterThanOrEqual(toolbar.left)
  expect(rect.right).toBeLessThanOrEqual(toolbar.right)
  await popup.getByRole('button', { name: '斜体' }).click()
  expect(editor.element().querySelector('em')?.textContent).toBe('退款失败')
})
