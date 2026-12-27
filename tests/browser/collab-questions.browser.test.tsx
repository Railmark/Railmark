import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { CollabSession } from '@/lib/collab/types'
import { actions, button, Harness, now, session } from './collab-fixture'

const current: CollabSession = {
  ...session, docs: [],
  messages: [{
    id: 'gate', actorId: 1, type: 'question', createdAt: now, text: '请核对这次上线范围',
    questions: [
      { id: 'scope', question: '是否灰度？', why: '需要确认上线顺序', options: ['全量', '灰度'] },
      { id: 'entry', question: '涉及入口？', multiple: true, options: ['首页', '列表'] },
      { id: 'next', question: '灰度比例？', when: { id: 'scope', option: '灰度' } },
    ],
  }],
}
const card = page.getByRole('log').getByRole('article').first()
const legacyKey = 'railmark.collab.questions.2.gate.'
const draftKey = (group: string, question: string) =>
  'railmark.collab.question-draft.' + JSON.stringify([2, group, 'gate']) + '.' + question

function clearDrafts() {
  for (const id of ['scope', 'entry', 'next']) {
    localStorage.removeItem(legacyKey + id)
    localStorage.removeItem(draftKey(current.id, id))
    localStorage.removeItem(draftKey('other', id))
  }
}

test('等待他人答复时保留说明、题目和选项，隐藏批次输入与提交', async () => {
  await page.viewport(390, 844)
  const handlers = { ...actions(), answerQuestions: vi.fn(async () => {}) }
  const waiting = { ...current, gate: { ...session.gate!, ownerActorId: 1 } }
  await render(<Harness actions={handlers} current={waiting} />)
  await expect.element(card).toMatchTextContent(/请核对这次上线范围/)
  for (const text of ['待 需求主持 确认', '需要确认上线顺序', '灰度', '列表'])
    await expect.element(card.getByText(text, { exact: true })).toBeVisible()
  await expect.element(card.getByText('灰度比例？')).not.toBeInTheDocument()
  await expect.element(card.getByRole('radio')).not.toBeInTheDocument()
  await expect.element(card.getByRole('checkbox')).not.toBeInTheDocument()
  await expect.element(card.getByRole('textbox')).not.toBeInTheDocument()
  await expect.element(button('提交本轮回答')).not.toBeInTheDocument()
  expect(card.element().scrollWidth).toBeLessThanOrEqual(card.element().clientWidth)
})

test('单选切换自填、多选恢复旧草稿，重试后继续条件题', async ({ onTestFinished }) => {
  onTestFinished(clearDrafts)
  localStorage.setItem(legacyKey + 'entry', '首页\n搜索页')
  const answerQuestions = vi.fn(async () => {}).mockRejectedValueOnce(new Error('重试'))
  const handlers = { ...actions(), answerQuestions }
  const view = await render(<Harness actions={handlers} current={current} />)
  const radio = card.getByRole('radio', { name: '灰度' })
  const custom = card.getByRole('textbox', { name: '是否灰度？' })
  const extra = card.getByRole('textbox', { name: '涉及入口？' })
  await expect.element(card.getByRole('checkbox', { name: '首页' })).toBeChecked()
  await expect.element(extra).toHaveValue('搜索页')
  await card.getByText('全量').click()
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(radio).toBeChecked()
  await expect.element(custom).not.toBeInTheDocument()
  await button('自行填写').click()
  await expect.element(custom).toHaveFocus()
  await expect.element(custom).toHaveValue('')
  await custom.fill('分区发布')
  await card.getByText('灰度', { exact: true }).click()
  await expect.element(custom).not.toBeInTheDocument()
  await extra.fill('列表')
  await extra.fill('列表页')
  await extra.fill('')
  await expect.element(card.getByRole('checkbox', { name: '列表' })).not.toBeChecked()
  await extra.fill('首页\n列表\n搜索页')
  await card.getByText('首页', { exact: true }).click()
  await expect.element(card.getByRole('checkbox', { name: '首页' })).not.toBeChecked()
  await expect.element(extra).toHaveValue('搜索页')
  await button('提交本轮回答').click()
  const answers = [{ id: 'scope', answer: '灰度' }, { id: 'entry', answer: '列表\n搜索页' }]
  expect(answerQuestions).toHaveBeenCalledWith(session.id, 'gate', answers, expect.any(Function))
  expect(localStorage.getItem(legacyKey + 'entry')).toBeNull()
  expect(localStorage.getItem(draftKey(current.id, 'entry'))).toBe(JSON.stringify({ value: '列表\n搜索页' }))
  await button('提交本轮回答').click()
  await expect.poll(() => localStorage.getItem(draftKey(current.id, 'entry'))).toBeNull()
  expect(localStorage.getItem(draftKey(current.id, 'scope'))).toBeNull()
  const next: CollabSession = { ...current, messages: [...current.messages, {
    id: 'reply', type: 'human', actorId: 2, text: '已回复', createdAt: now, answers, answerTo: 'gate',
  }] }
  await view.rerender(<Harness actions={handlers} current={next} />)
  await expect.element(card.getByRole('textbox', { name: '灰度比例？' })).toHaveFocus()
})

test('切群后能继续单选自填或取消恢复原选择，两个群的同名题目互不影响', async ({ onTestFinished }) => {
  onTestFinished(clearDrafts)
  localStorage.setItem(legacyKey + 'scope', '灰度')
  const answerQuestions = vi.fn(async () => {})
  const handlers = { ...actions(), answerQuestions }
  const view = await render(<Harness actions={handlers} current={current} />)
  const radio = card.getByRole('radio', { name: '灰度' })
  const custom = card.getByRole('textbox', { name: '是否灰度？' })
  const submit = button('提交本轮回答')
  await expect.element(radio).toBeChecked()
  await card.getByText('首页').click()
  await button('自行填写').click()
  await expect.element(custom).toHaveValue('')
  await expect.element(submit).toBeDisabled()

  const other = { ...current, id: 'other' }
  await view.rerender(<Harness actions={handlers} current={other} />)
  await expect.element(custom).not.toBeInTheDocument()
  await expect.element(radio).not.toBeChecked()
  await card.getByText('全量').click()
  await view.rerender(<Harness actions={handlers} current={current} />)
  await expect.element(custom).toHaveValue('')
  await expect.element(submit).toBeDisabled()
  await card.getByRole('button', { name: '取消' }).click()
  await expect.element(radio).toBeChecked()
  await expect.element(submit).toBeEnabled()

  await button('自行填写').click()
  await custom.fill('先开放部分城市')
  await view.rerender(<Harness actions={handlers} current={other} />)
  await expect.element(card.getByRole('radio', { name: '全量' })).toBeChecked()
  await view.rerender(<Harness actions={handlers} current={current} />)
  await expect.element(custom).toHaveValue('先开放部分城市')
  await card.getByRole('button', { name: '取消' }).click()
  await expect.element(radio).toBeChecked()
  expect(answerQuestions).not.toHaveBeenCalled()
})
