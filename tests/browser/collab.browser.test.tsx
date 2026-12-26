import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { CollabPage } from '@/components/workspace/collab/collab-page'
import type { CollabDoc, CollabSession, CollabView } from '@/lib/collab/types'
import { setGlobalArchetype } from '@/lib/page-archetype'

const now = '2026-12-26T08:00:00Z'
const docs: CollabDoc[] = [1, 2].map(version => ({
  id: 'doc-' + version, kind: 'requirement', version, title: '需求页', actorId: 1,
  createdAt: now, summary: '基线 ' + version,
  markdown: '## 原始基线需求\n\n| 编号 | 原话 |\n| --- | --- |\n| R1 | 条件 ' + version + ' |',
}))
const session: CollabSession = {
  id: 'test', name: '前端改造', status: 'blocked', workflowId: 1, stageIndex: 0,
  requirementId: 1, requirementKey: 'RM-3', revision: 1, updatedAt: now,
  stages: [{ title: '需求分析', slot: 'clarifier', actorId: 1 }],
  gate: { id: 'gate', kind: 'question', ownerActorId: 2, reason: '请确认范围' },
  messages: [
    ...docs.map(doc => ({
      id: doc.id, type: 'summary' as const, actorId: 1, text: doc.summary,
      createdAt: now, docId: doc.id, unverifiedItems: ['窄屏'],
    })),
    { id: 'gate', type: 'question', actorId: 1, text: '请确认范围', createdAt: now, options: ['只改列表'] },
  ],
  docs, comments: [], assets: [],
}

function Harness({ actions, current = session }: {
  actions: Pick<CollabView, 'send' | 'comment' | 'rename' | 'retryComment' | 'piRunId' | 'control'>
  current?: CollabSession
}) {
  const [doc, setDoc] = useState<string>()
  return <div className="h-dvh">
    <CollabPage {...actions} session={current} sessions={[current]} docId={doc} anchor={doc ? undefined : 'gate'}
      actors={[
        { id: 1, teamId: 1, kind: 'bot', displayName: '需求主持', enabled: true, botEngine: 'pi' },
        { id: 2, teamId: 1, kind: 'human', displayName: '李明', enabled: true },
      ]}
      myActorId={2} branches={['web/feat/1']} busy={!!actions.piRunId} error="" offline={false} canOverride={false}
      events={[{ seq: 1, runId: 'run', type: 'thinking.delta', timestamp: now, payload: { delta: '本机日志' } }]}
      select={(_, id) => setDoc(id)} openRequirement={vi.fn()} openPool={vi.fn()} />
  </div>
}

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
function actions() {
  return { send: vi.fn(async () => {}), comment: vi.fn(async () => {}), rename: vi.fn(async () => {}) }
}

test('Pi 执行中分别发送纠偏与追加指令，失败时保留输入', async () => {
  const control = vi.fn().mockRejectedValueOnce(Error('Pi 忙碌')).mockResolvedValue(undefined)
  const handlers = { ...actions(), control, piRunId: 'pi-1' }
  await render(<Harness actions={handlers} current={{ ...session, status: 'running', gate: undefined, runId: 'pi-1' }} />)
  const input = page.getByRole('textbox', { name: '向 Pi 发送指令' })
  await input.fill('先修复边界')
  await button('纠偏').click()
  await expect.element(input).toHaveValue('先修复边界')
  await button('纠偏').click()
  await expect.element(input).toHaveValue('')
  await input.fill('再补充测试')
  await button('追加消息').click()
  await expect.element(input).toHaveValue('')
  expect(control.mock.calls).toEqual([
    ['test', 'pi-1', 'steer', '先修复边界'], ['test', 'pi-1', 'steer', '先修复边界'],
    ['test', 'pi-1', 'follow_up', '再补充测试'],
  ])
  expect(handlers.send).not.toHaveBeenCalled()
})

test('Pi 反问先于发送请求结束时，不会再次显示已发送的普通消息', async () => {
  const pending = Promise.withResolvers<void>()
  const handlers = { ...actions(), send: vi.fn(() => pending.promise), control: vi.fn(async () => {}) }
  const current = { ...session, id: 'pi-turn' }
  const view = await render(<Harness actions={handlers} current={current} />)
  const input = page.getByRole('textbox', { name: '发送消息' })
  await input.fill('只改退款列表')
  await button('发送消息').click()
  expect(handlers.send).toHaveBeenCalledWith('只改退款列表')
  await view.rerender(<Harness actions={{ ...handlers, piRunId: 'run' }}
    current={{ ...current, status: 'running', gate: undefined, runId: 'run' }} />)
  await expect.element(page.getByRole('textbox', { name: '向 Pi 发送指令' })).toBeVisible()
  await view.rerender(<Harness actions={handlers} current={current} />)
  await expect.element(input).toBeVisible()
  pending.resolve()
  await expect.element(input).toHaveValue('')
  await expect.element(button('发送消息')).toBeDisabled()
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

test('拍板气泡、@ 拼音联想与本机动态隔离', async () => {
  await page.viewport(1440, 900)
  const handlers = actions()
  await render(<Harness actions={handlers} />)
  await expect.element(page.getByRole('log').getByText('本机日志')).not.toBeInTheDocument()
  await button(/只改列表/).click()
  expect(handlers.send).toHaveBeenCalledWith('只改列表')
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

test('从待拍板进入后，新消息和文档不能抢走输入焦点，定位高亮保留', async () => {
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
