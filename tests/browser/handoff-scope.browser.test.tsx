import { expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useWorkspace } from '../../lib/workspace-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'
import { readWebSnapshot, writeWebSnapshot } from '../../lib/cloud/web-workspace-store'
import { handoffSnapshot, encodeHandoffSource } from '../../lib/planning/handoff'
import { Detail, seed, submitQuestions } from './handoff-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })

it('retains a draft as reference only when the child scope changes, while schedule changes and notes stay valid', async () => {
  const { id } = await seed()
  const store = useWorkspace.getState()
  await store.quickCreateSubIssue(id, '重试入口', 'none', '')
  const child = useWorkspace.getState().data!.requirements.find((r) => r.parentId === id)!
  await store.saveRequirementEdit(child.id, { scope: '线下订单' })
  await render(<Detail />)
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('只重试一次')
  await button('暂存结论').click()
  await expect.element(page.getByText('结论已暂存')).toBeVisible()
  await api.addNote(id, '补充日志')
  await store.saveRequirementEdit(id, { plannedDate: '2027-01-02' })
  await expect.element(button('最终确认')).toBeVisible()
  await store.saveRequirementEdit(child.id, { scope: '全部订单' })
  await expect.element(button('最终确认')).not.toBeInTheDocument()
  await expect.element(page.getByText('提交时：线下订单')).toBeVisible()
  await expect.element(page.getByText('当前：全部订单')).toBeVisible()
  await button('补充并重新提交').click()
  await button('提交确认请求').click()
  await expect.element(page.getByLabelText('产品结论 1')).toHaveValue('')
  const [submitted, draft, next] = (await api.loadWorkspace()).planning!.handoffs
  expect(next.questions[0]).toMatchObject({
    id: submitted.questions[0].id,
    revision: 2,
    answerState: 'invalid',
    answer: '',
    previousAnswer: '只重试一次',
    previousSource: { state: 'draft', actorId: draft.actorId },
  })
  expect(encodeHandoffSource(JSON.parse(next.snapshot))).toEqual(next.snapshot)
})

it('does not infer even an empty scope for an old submission missing the field', async () => {
  await seed()
  await render(<Detail />)
  await submitQuestions()
  const raw = readWebSnapshot()
  const round = raw.planning!.handoffs[0]
  const source = JSON.parse(round.snapshot)
  delete source.scope
  round.snapshot = JSON.stringify(source)
  writeWebSnapshot(raw)
  await useWorkspace.getState().reload()
  await expect.element(button('最终确认')).not.toBeInTheDocument()
  await expect.element(page.getByText('提交时：旧稿未记录范围')).toBeVisible()
  await expect.element(button('补充并重新提交')).toBeVisible()
  expect(encodeHandoffSource(source)).not.toBe(handoffSnapshot(raw.requirements[0], raw.requirements))
})

it('rejects stale and missing revisions on the first edit of a legacy Web requirement', async () => {
  const { id } = await seed()
  const raw = readWebSnapshot()
  delete raw.requirements[0].revision
  const key = Object.keys(localStorage).find((k) => k.startsWith('railmark.web_workspace.v1:'))!
  localStorage.setItem(key, JSON.stringify(raw))
  const draft = (await api.loadWorkspace()).requirements[0]
  expect(draft.revision).toBeGreaterThan(0)
  await useWorkspace.getState().updateRequirementState(id, 'testing')
  for (const revision of [undefined, 0, draft.revision]) {
    await expect(api.saveRequirement({ ...draft, revision, title: '旧稿' })).rejects.toThrow(/修订冲突/)
  }
  expect((await api.loadWorkspace()).requirements[0].state).toBe('testing')
})
