import { afterEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useRoomData } from '@/components/workspace/collab/rooms'
import { turnQueue } from '@/lib/collab/turn-queue'
import type { CollabSession } from '@/lib/collab/types'
import { actions, button, Harness, now, running, session } from './collab-fixture'
vi.mock('@/components/workspace/collab/rooms', { spy: true })
const input = page.getByRole('textbox', { name: '发送消息' })
afterEach(() => { vi.mocked(useRoomData).mockReset(); localStorage.clear() })

function instructionControls() {
  const instruction = page.getByRole('textbox', { name: '向 需求主持 发送指令' })
  return { instruction, submit: button('发送给 需求主持') }
}

function writableRoom() {
  const handlers = { send: vi.fn(async () => {}), sendPreparedFile: vi.fn(async () => {}) }
  vi.mocked(useRoomData).mockReturnValue({
    rooms: { [session.id]: {
      memberIds: [1, 2], invitedIds: [], messages: [], readThrough: 0, version: 0, preference: {},
      isMember: true, readOnly: false, canInvite: false, canManage: false, unread: 0, notices: [],
    } },
    refresh: vi.fn(), initialized: true, cloud: false, error: '', outbox: [], fileScope: 'test', ...handlers,
    sendFile: vi.fn(), readFile: vi.fn(), invite: vi.fn(), remove: vi.fn(), read: vi.fn(),
    prefer: vi.fn(), discard: vi.fn(), retry: vi.fn(),
  })
  return handlers
}

test('键盘移动到提及前时关闭旧候选，移回后可重新选择', async () => {
  await render(<Harness actions={actions()} />)
  await input.fill('甲乙 @lm')
  await expect.element(page.getByRole('listbox')).toBeVisible()
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}')
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument()
  await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
  await expect.element(page.getByRole('listbox')).toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect.element(input).toHaveValue('甲乙 @李明 ')
})

test('成员面板提及 Bot 回到流程，保留群讨论草稿且不自动发送', async () => {
  const room = writableRoom()
  await render(<Harness actions={actions()} />)
  await button('群讨论').click()
  await input.fill('群消息草稿')
  await button('动态与资料').click()
  await page.getByRole('tab', { name: '成员' }).click()
  await button('提及需求主持').click()
  await expect.element(input).toHaveValue('@需求主持 ')
  await button('群讨论').click()
  await expect.element(input).toHaveValue('群消息草稿')
  expect(room.send).not.toHaveBeenCalled()
})

test('Pi 执行中分别发送纠偏与追加指令，失败时保留输入', async () => {
  const { instruction, submit } = instructionControls()
  const control = vi.fn().mockRejectedValueOnce(Error('Pi 忙碌')).mockResolvedValue(undefined)
  const handlers = { ...actions(), control, piRunId: 'pi-1' }
  await render(<Harness actions={handlers} current={running('pi-1')} />)
  await expect.element(button('追加消息')).toHaveAttribute('aria-pressed', 'true')
  const textarea = instruction.element()
  await instruction.fill('先修复')
  await button('纠偏').click()
  await expect.element(button('纠偏')).toHaveAttribute('aria-pressed', 'true')
  await expect.element(instruction).toHaveFocus()
  expect(instruction.element()).toBe(textarea)
  await userEvent.keyboard('边界')
  await expect.element(instruction).toHaveValue('先修复边界')
  expect(control).not.toHaveBeenCalled()
  await submit.click()
  await expect.element(submit).toBeEnabled()
  await expect.element(instruction).toHaveValue('先修复边界')
  await submit.click()
  await expect.element(instruction).toHaveValue('')
  await button('追加消息').click()
  await expect.element(instruction).toHaveFocus()
  await userEvent.keyboard('再补充测试')
  await userEvent.keyboard('{Enter}')
  await expect.element(instruction).toHaveValue('')
  expect(control.mock.calls).toEqual([
    ['test', 'pi-1', 'steer', '先修复边界'], ['test', 'pi-1', 'steer', '先修复边界'],
    ['test', 'pi-1', 'follow_up', '再补充测试'],
  ])
  expect(handlers.send).not.toHaveBeenCalled()
})

test('Pi 就绪前保留草稿，切换只读后禁止发送', async () => {
  const { instruction, submit } = instructionControls()
  const current = running('pi-wait')
  const handlers = { ...actions(), control: vi.fn(async () => {}) }
  const view = await render(<Harness actions={{ ...handlers, piWaiting: true }} current={current} />)
  await instruction.fill('先看日志')
  await expect.element(submit).toBeDisabled()
  await userEvent.keyboard('{Enter}')
  expect(handlers.control).not.toHaveBeenCalled()
  expect(await turnQueue(current, 2, 1, 'list')).toEqual([])
  const ready = { ...handlers, piRunId: current.runId }
  await view.rerender(<Harness actions={ready} current={current} />)
  await expect.element(instruction).toHaveValue('先看日志')
  await expect.element(submit).toBeEnabled()
  await view.rerender(<Harness actions={{ ...ready, readOnly: true }} current={current} />)
  await expect.element(button('发送消息')).toBeDisabled()
  await userEvent.keyboard('{Enter}')
  expect(handlers.control).not.toHaveBeenCalled()
  expect(handlers.send).not.toHaveBeenCalled()
})

test('待确认期间的咨询只向当前 Pi 评审实时发送，非 Pi 咨询没有重跑队列', async () => {
  const current: CollabSession = {
    ...session, runId: 'consult-run',
    stages: [...session.stages, { title: '评审', slot: 'review', actorId: 3 }],
    messages: [
      ...session.messages,
      { id: 'ask', type: 'human', consultationId: 'ask', actorId: 2, recipients: [1], createdAt: now, text: '@需求评审 核对范围' },
      { id: 'consult-plan', type: 'plan', consultationId: 'ask', actorId: 3, stageIndex: 1, createdAt: now, text: '核对范围' },
    ],
  }
  const handlers = { ...actions(), control: vi.fn(async () => {}) }
  const view = await render(<Harness actions={{ ...handlers, piRunId: current.runId }} current={current} busy />)
  const input = page.getByRole('textbox', { name: '向 需求评审 发送指令' })
  await input.fill('只看列表')
  await expect.element(button('发送给 需求主持')).not.toBeInTheDocument()
  await button('发送给 需求评审').click()
  await expect.element(input).toHaveValue('')
  expect(handlers.control.mock.calls).toEqual([[session.id, current.runId, 'follow_up', '只看列表']])
  await view.rerender(<Harness actions={handlers} current={current} busy engine="codex" />)
  await expect.element(input).not.toBeInTheDocument()
  await expect.element(button('查看本轮队列')).not.toBeInTheDocument()
  await expect.element(button('发送消息')).toBeDisabled()
  expect(handlers.send).not.toHaveBeenCalled()
})

for (const engine of ['codex', 'claude'] as const) {
  test(engine + ' 使用同一个输入框，追加与纠偏均入队，可撤销', async () => {
    const { instruction, submit } = instructionControls()
    await page.viewport(390, 844)
    const current = running(engine)
    const handlers = { ...actions(), control: vi.fn(async () => {}) }
    await render(<Harness actions={handlers} current={current} engine={engine} />)
    expect(document.querySelectorAll('textarea')).toHaveLength(1)
    await expect.element(page.getByText(/重跑，可能产生额外用量/)).toBeVisible()
    await instruction.fill('补充测试')
    await userEvent.keyboard('{Enter}')
    await expect.element(instruction).toHaveValue('')
    await instruction.fill('先看退款')
    await button('纠偏').click()
    expect(await turnQueue(current, 2, 1, 'list')).toHaveLength(1)
    await submit.click()
    await expect.element(instruction).toHaveValue('')
    const rows = await turnQueue(current, 2, 1, 'list')
    expect(rows).toMatchObject([
      { action: 'follow_up', text: '补充测试', actorId: 2 },
      { action: 'steer', text: '先看退款', actorId: 2 },
    ])
    await button(/查看本轮队列/).click()
    await expect.element(page.getByText(/纠偏 · 先看退款/)).toBeVisible()
    await page.getByRole('button', { name: '撤销补充' }).last().click()
    await expect.element(page.getByText(/纠偏 · 先看退款/)).not.toBeInTheDocument()
    expect(await turnQueue(current, 2, 1, 'list')).toEqual([rows[0]])
    expect(handlers.control).not.toHaveBeenCalled()
    expect(handlers.send).not.toHaveBeenCalled()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })
}

test('队列已被领取时保留指令草稿，切换轮次后不能误发', async () => {
  const { instruction, submit } = instructionControls()
  const current = running('claimed')
  const handlers = actions()
  const view = await render(<Harness actions={handlers} current={current} engine="codex" />)
  await turnQueue(current, 2, 1, 'claim')
  await instruction.fill('补充边界')
  await submit.click()
  await expect.element(page.getByText('本轮已结束或当前无法补充')).toBeVisible()
  await expect.element(instruction).toHaveValue('补充边界')
  const next = running('next')
  await view.rerender(<Harness actions={handlers} current={next} engine="codex" />)
  await expect.element(page.getByRole('textbox')).toHaveValue('补充边界')
  await userEvent.keyboard('{Enter}')
  expect(await turnQueue(next, 2, 1, 'list')).toEqual([])
})

test('短屏展开长指令队列后仍可直接输入，撤销后恢复队列入口焦点', async () => {
  await page.viewport(1280, 540)
  const current = running('compact')
  const { instruction } = instructionControls()
  await render(<Harness actions={actions()} current={current} engine="codex" />)
  const queue = button('查看本轮队列')
  await queue.click()
  await expect.element(page.getByText('暂无追加消息或纠偏指令')).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(queue).toHaveFocus()
  await instruction.fill('检查退款'.repeat(400))
  await userEvent.keyboard('{Enter}')
  await expect.element(instruction).toHaveValue('')
  const top = instruction.element().getBoundingClientRect().top
  await queue.click()
  await expect.element(button('撤销补充')).toBeVisible()
  expect(instruction.element().getBoundingClientRect().top).toBe(top)
  await instruction.click()
  await userEvent.keyboard('继续编辑')
  await expect.element(instruction).toHaveValue('继续编辑')
  await expect.element(queue).toHaveAttribute('aria-expanded', 'false')
  await queue.click()
  await button('撤销补充').click()
  await expect.element(queue).toHaveFocus()
  await expect.element(instruction).toHaveValue('继续编辑')
  expect(await turnQueue(current, 2, 1, 'list')).toEqual([])
})

for (const engine of ['pi', 'codex'] as const) {
  test(engine + ' 恢复本地指令草稿后直接切轮，仍绑定原执行轮次', async () => {
    const { instruction, submit } = instructionControls()
    const current = running('original')
    const handlers = { ...actions(), control: vi.fn(async () => {}), piRunId: current.runId }
    const first = await render(<Harness actions={handlers} current={current} engine={engine} />)
    await instruction.fill('上一轮的补充')
    await first.unmount()
    const restored = await render(<Harness actions={handlers} current={current} engine={engine} />)
    await expect.element(instruction).toHaveValue('上一轮的补充')
    await expect.element(submit).toBeEnabled()
    const next = running('next')
    await restored.rerender(<Harness actions={{ ...handlers, piRunId: next.runId }} current={next} engine={engine} />)
    await expect.element(page.getByText('本轮已结束，草稿已保留')).toBeVisible()
    const input = page.getByRole('textbox')
    await expect.element(input).toHaveValue('上一轮的补充')
    await expect.element(submit).toBeDisabled()
    await input.click()
    await userEvent.keyboard('{Enter}')
    expect(handlers.control).not.toHaveBeenCalled()
    expect(handlers.send).not.toHaveBeenCalled()
    expect(await turnQueue(next, 2, 1, 'list')).toEqual([])
    await button('本轮追加指令').click()
    await expect.element(instruction).toHaveValue('')
  })
}

test('群讨论和本轮指令分开保存，先发附件到群聊再发指令', async () => {
  const { instruction, submit } = instructionControls()
  const room = writableRoom()
  const handlers = { ...actions(), control: vi.fn(async () => {}), piRunId: 'pi-room' }
  await render(<Harness actions={handlers} current={running('pi-room')} />)
  await instruction.fill('@李明 看一下')
  await expect.element(submit).toBeDisabled()
  await userEvent.keyboard('{Enter}')
  expect(handlers.control).not.toHaveBeenCalled()
  expect(room.send).not.toHaveBeenCalled()
  await instruction.fill('检查')
  const textarea = instruction.element()
  await button('群讨论').click()
  await expect.element(input).toHaveValue('')
  await expect.element(input).toHaveFocus()
  expect(input.element()).toBe(textarea)
  await userEvent.keyboard('同步给大家')
  await expect.element(input).toHaveValue('同步给大家')
  const dataTransfer = new DataTransfer()
  dataTransfer.items.add(new File(['说明'], 'note.txt', { type: 'text/plain' }))
  input.element().dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  await expect.element(button('发送附件和群消息')).toBeEnabled()
  await button('本轮追加指令').click()
  await expect.element(instruction).toHaveFocus()
  expect(instruction.element()).toBe(textarea)
  await userEvent.keyboard('空值')
  await expect.element(instruction).toHaveValue('检查空值')
  await expect.element(submit).not.toBeInTheDocument()
  await button('发送附件到群聊').click()
  await expect.element(instruction).toHaveValue('检查空值')
  expect(handlers.control).not.toHaveBeenCalled()
  expect(room.send).not.toHaveBeenCalled()
  await submit.click()
  await expect.element(instruction).toHaveValue('')
  expect(handlers.control).toHaveBeenCalledWith(session.id, 'pi-room', 'follow_up', '检查空值')
  await button('群讨论').click()
  await expect.element(input).toHaveValue('同步给大家')
  await button('发送群消息').click()
  await expect.element(input).toHaveValue('')
  expect(room.sendPreparedFile).toHaveBeenCalledOnce()
  expect(room.send).toHaveBeenCalledWith(session.id, '同步给大家', undefined)
  expect(handlers.send).not.toHaveBeenCalled()
})

test('Pi 反问先于发送请求结束时，不会再次显示已发送的普通消息', async () => {
  const { instruction } = instructionControls()
  const pending = Promise.withResolvers<void>()
  const handlers = { ...actions(), send: vi.fn(() => pending.promise), control: vi.fn(async () => {}) }
  const current = { ...session, id: 'pi-turn' }
  const view = await render(<Harness actions={handlers} current={current} />)
  await input.fill('只改退款列表')
  await button('发送消息').click()
  expect(handlers.send).toHaveBeenCalledWith('只改退款列表', undefined, undefined, expect.any(Function))
  await view.rerender(<Harness actions={{ ...handlers, piRunId: 'run' }} current={running('run', current)} />)
  await expect.element(instruction).toBeVisible()
  await view.rerender(<Harness actions={handlers} current={current} />)
  await expect.element(input).toBeVisible()
  pending.resolve()
  await expect.element(input).toHaveValue('')
  await expect.element(button('发送消息')).toBeDisabled()
})
