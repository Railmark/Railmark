import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { CollabSession } from '@/lib/collab/types'
import { setGlobalArchetype } from '@/lib/page-archetype'
import { actions, button, docs, Harness, now, session } from './collab-fixture'

test('咨询只点名 Bot 或所有人时禁止发送，补充项目引用后可以发送', async () => {
  const consult = vi.fn(async () => {})
  const handlers = { ...actions(), consult }
  const current: CollabSession = {
    ...session, stages: [...session.stages, { title: '评审', slot: 'review', actorId: 3 }],
  }
  await render(<Harness actions={handlers} current={current} />)
  const input = page.getByRole('textbox', { name: '发送消息' })
  for (const text of ['@需求评审 ', '@需求主持 @需求评审 ', '@所有人 ']) {
    await input.fill(text)
    await expect.element(button('仅咨询')).toBeDisabled()
    await expect.element(page.getByText('请输入咨询内容')).toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(input).toHaveValue(text)
  }
  expect(consult).not.toHaveBeenCalled()
  expect(handlers.send).not.toHaveBeenCalled()
  await input.fill('@需求评审 @web/feat/1 ')
  await button('仅咨询').click()
  expect(consult).toHaveBeenCalledWith(session.id, '@需求评审 @web/feat/1')
})

test('点击文档行后，批注浮层在输入和会话更新时仍贴近原行', async () => {
  await page.viewport(1440, 900)
  const handlers = actions()
  const view = await render(<Harness actions={handlers} />)
  await button(/基线 2/).click()
  const cell = page.getByText('条件 2')
  await expect.element(cell).toBeVisible()
  const row = cell.element().closest('[data-anchor="R1"]')!
  await cell.click()
  const input = page.getByRole('textbox', { name: '批注' })
  await expect.element(input).toBeVisible()

  function isAnchored() {
    const popover = input.query()?.closest('[data-placement]')
    if (!row.isConnected || !popover || popover.hasAttribute('data-entering')) return false
    const anchor = row.getBoundingClientRect()
    const panel = popover.getBoundingClientRect()
    const gap = Math.min(Math.abs(panel.top - anchor.bottom), Math.abs(panel.bottom - anchor.top))
    return panel.left < anchor.right && panel.right > anchor.left && gap <= anchor.height
  }

  await expect.poll(isAnchored).toBe(true)
  const surface = input.element().closest('[data-placement]')!
  expect(getComputedStyle(surface).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  await input.fill('补充验收条件')
  const current = { ...session, revision: session.revision + 1 }
  await view.rerender(<Harness actions={handlers} current={current} />)
  await expect.element(input).toHaveValue('补充验收条件')
  await expect.poll(isAnchored).toBe(true)
  await button('发送批注').click()
  expect(handlers.comment).toHaveBeenCalledWith('doc-2', 'R1', '补充验收条件')
  await expect.element(input).not.toBeInTheDocument()

  const add = button('添加批注')
  const trigger = add.element()
  await add.click()
  await expect.element(input).toBeVisible()
  await expect.poll(() => {
    const panel = input.element().closest('[data-placement]')!.getBoundingClientRect()
    const icon = trigger.getBoundingClientRect()
    return panel.left < icon.right && panel.right > icon.left
  }).toBe(true)
  await userEvent.keyboard('{Escape}')
  await expect.element(add).toHaveFocus()
})

test('原批注下重试失败修订，保留已输入的新草稿', async () => {
  const retryComment = vi.fn(async () => {})
  const current: CollabSession = {
    ...session,
    comments: [{ actorId: 2, docId: docs[1].id, anchor: 'R1', text: '@需求主持 补边界', createdAt: now }],
    messages: [...session.messages, { type: 'failed', actorId: 1, id: 'failed', commentIndex: 0, text: '执行超时', createdAt: now }],
  }
  const handlers = { ...actions(), retryComment }
  await render(<Harness actions={handlers} current={current} />)
  await button(/基线 2/).click()
  await page.getByText('条件 2').click()
  const input = page.getByRole('textbox', { name: '批注' })
  await input.fill('另一条草稿')
  await button('重试修订').click()
  expect(retryComment).toHaveBeenCalledWith(session.id, 0)
  expect(handlers.comment).not.toHaveBeenCalled()
  await expect.element(input).toHaveValue('另一条草稿')
  await input.fill('')
})

test('确认气泡、@ 拼音联想与本机动态隔离', async () => {
  await page.viewport(1440, 900)
  const handlers = actions()
  await render(<Harness actions={handlers} />)
  await expect.element(page.getByRole('log').getByText('本机日志')).not.toBeInTheDocument()
  await button(/只改列表/).click()
  expect(handlers.send).toHaveBeenCalledWith('只改列表', undefined, undefined, expect.any(Function))
  const input = page.getByRole('textbox', { name: '发送消息' })
  await input.fill('@lm')
  await expect.element(page.getByRole('option', { name: /李明/ })).toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect.element(input).toHaveValue('@李明 ')
  await button('动态与资料').click()
  await expect.element(page.getByText('思考过程')).toBeVisible()
  await page.getByText('思考过程').click()
  await expect.element(page.getByText('本机日志')).toBeVisible()
})

test('窄屏打开历史卡片对比差异、回到新版并提交行批注', async ({ onTestFinished }) => {
  await page.viewport(390, 844)
  setGlobalArchetype('island')
  onTestFinished(() => setGlobalArchetype('studio'))
  const handlers = actions()
  await render(<Harness actions={handlers} />)
  await button(/已在下方更新/).click()
  await button('查看差异').click()
  await expect.element(page.getByText('v1 → v2')).toBeVisible()
  expect(document.querySelector('[data-change="insert"]')?.textContent).toContain('条件 2')
  await button('对比差异').click()
  await page.getByText('条件 2').click()
  await page.getByRole('textbox', { name: '批注' }).fill('请补充边界')
  await button('发送批注').click()
  expect(handlers.comment).toHaveBeenCalledWith('doc-2', 'R1', '请补充边界')
  await button('返回对话').click()
  await expect.element(page.getByRole('log')).toBeVisible()
})

test('从待确认进入后，新消息和文档不能抢走输入焦点，定位高亮保留', async () => {
  const handlers = actions()
  const view = await render(<Harness actions={handlers} />)
  const gate = document.querySelector('[data-message="gate"]')
  expect(document.activeElement).toBe(gate)
  const input = page.getByRole('textbox', { name: '发送消息' })
  await input.fill('继续补充')
  const current = { ...session, messages: [...session.messages, { ...session.messages[0], id: 'reply' }],
    docs: [...docs, { ...docs[1], id: 'doc-3', version: 3 }] }
  await view.rerender(<Harness actions={handlers} current={current} />)
  await expect.element(input).toHaveFocus()
  expect(gate?.getAttribute('data-highlight')).toBe('true')
  await input.fill('')
})
