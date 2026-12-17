import { expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { useWorkspace } from '../../lib/workspace-store'
import { Detail, seed, submitQuestions } from './handoff-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const input = (n: number) => page.getByLabelText('产品结论 ' + n)
async function openReview() {
  await page.viewport(1280, 900)
  const { id } = await seed()
  await render(<Detail />)
  await submitQuestions()
  return id
}

async function remoteDraft(updated: Record<string, string>) {
  const { planning } = await WorkspaceAdapter.loadWorkspace()
  const round = planning!.handoffs.at(-1)!
  await WorkspaceAdapter.plan({
    kind: 'handoff', action: 'draft', requirementId: round.requirementId, expectedRound: round.revision,
    questions: round.questions.map(q => ({ ...q, answer: updated[q.id] ?? q.answer })),
  }, planning!.revision)
  await useWorkspace.getState().reload()
}

it('merges drafts on different question IDs and persists both answers only on explicit save', async () => {
  await openReview()
  const [one, two] = useWorkspace.getState().data!.planning!.handoffs[0].questions
  await input(1).fill('允许三次')
  await remoteDraft({ [two.id]: '超限转人工' })
  await expect.element(input(1)).toHaveValue('允许三次')
  await expect.element(input(2), { timeout: 1300 }).toHaveValue('超限转人工')
  await expect.element(button('暂存结论')).toBeEnabled()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.handoffs).toHaveLength(2)
  await button('暂存结论').click()
  await expect.element(page.getByText('结论已暂存')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.handoffs.at(-1)!.questions).toMatchObject([
    { id: one.id, answer: '允许三次', answerState: 'draft' },
    { id: two.id, answer: '超限转人工', answerState: 'draft' },
  ])
})

it('resolves only the contested answer, preserving other edits and the return selection', async () => {
  await openReview()
  const [one, two] = useWorkspace.getState().data!.planning!.handoffs[0].questions
  await input(1).fill('三次')
  await input(2).fill('保留人工入口')
  await button('退回补充').click()
  await page.getByText('补充问题 2').click()
  await page.getByLabelText('退回原因').fill('补上流程')
  await remoteDraft({ [one.id]: '两次' })
  await expect.element(button('确认退回')).toBeDisabled()
  await expect.element(button('第 1 题采用最新结论'), { timeout: 1000 }).toBeVisible()
  await expect.element(button('第 2 题采用最新结论')).not.toBeInTheDocument()
  await button('第 1 题采用最新结论').click()
  await expect.element(input(1)).toHaveValue('两次')
  await expect.element(input(2)).toHaveValue('保留人工入口')
  await expect.element(page.getByLabelText('退回原因')).toHaveValue('补上流程')
  await expect.element(page.getByText('仅退回勾选的 1 项')).toBeVisible()
  await button('确认退回').click()
  await expect.element(page.getByText('待研发补充')).toBeVisible()
  const returned = (await WorkspaceAdapter.loadWorkspace()).planning!.handoffs.at(-1)!
  expect(returned.questions.filter(q => q.needsRevision).map(q => q.id)).toEqual([two.id])
  expect(returned.questions.map(q => q.answer)).toEqual(['两次', '保留人工入口'])
})

it('keeps my reply to one question even when another answer changes twice', async () => {
  await openReview()
  const [one, two] = useWorkspace.getState().data!.planning!.handoffs[0].questions
  await input(1).fill('三次')
  await remoteDraft({ [one.id]: '一次', [two.id]: '联系客服' })
  await button('第 1 题保留我的输入').click()
  await remoteDraft({ [two.id]: '转人工' })
  await expect.element(input(1)).toHaveValue('三次')
  await expect.element(input(2)).toHaveValue('转人工')
  await expect.element(button('最终确认')).toBeEnabled()
  await remoteDraft({ [one.id]: '两次' })
  await expect.element(button('最终确认')).toBeDisabled()
  await expect.element(button('第 1 题保留我的输入')).toBeVisible()
})

it('clears the obsolete resubmission alert once the updated split is submitted', async () => {
  const id = await openReview()
  await useWorkspace.getState().saveRequirementEdit(id, { acceptance: '失败时提供人工入口' })
  const alert = page.getByText(/请研发核对后重新提交/)
  await expect.element(alert).toBeVisible()
  await button('补充并重新提交').click()
  await button('提交确认请求').click()
  await expect.element(input(1)).toBeVisible()
  await expect.element(alert, { timeout: 1000 }).not.toBeInTheDocument()
  await input(1).fill('三次')
  await input(2).fill('转人工')
  await button('最终确认').click()
  await expect.element(button('继续研发')).toBeVisible()
  await expect.element(page.getByRole('region', { name: '产品结论' }), { timeout: 1100 }).toHaveFocus()
  await expect.element(alert).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/review/revised-result.png' })
  await button('查看变更').click()
  await expect.element(page.getByText('当前：失败时提供人工入口')).toBeVisible()
})

it('leads with the signed decision on mobile and defers invalid answers to history', async () => {
  await openReview()
  await input(1).fill('三次')
  await input(2).fill('旧方案停用按钮')
  await button('退回补充').click()
  await page.getByText('补充问题 2').click()
  await page.getByLabelText('退回原因').fill('需要客服处理')
  await button('确认退回').click()
  await button('补充并重新提交').click()
  await page.getByLabelText('研发建议 2').fill('转人工')
  await button('提交确认请求').click()
  await input(2).fill('展示人工处理入口')
  await button('最终确认').click()
  await expect.element(button('继续研发')).toBeVisible()
  await page.viewport(390, 844)
  await expect.element(page.getByText(/旧结论已失效/).first(), { timeout: 1000 }).not.toBeVisible()
  await expect.element(page.getByText('展示人工处理入口', { exact: true }).first()).toBeVisible()
  await button('查看变更').click()
  await expect.element(page.getByText(/旧结论已失效.*旧方案停用按钮/).first()).toBeVisible()
  await button('收起变更').click()
  await button('继续研发').click()
  await expect.element(page.getByText('研发已继续').first()).toBeVisible()
  await expect.element(page.getByText(/旧结论已失效/).first()).not.toBeVisible()
})

it('never merges a draft from a previous submission into a revised question', async () => {
  const requirementId = await openReview()
  const current = useWorkspace.getState().data!.planning!
  const round = current.handoffs.at(-1)!
  await input(1).fill('本地尚未提交的答案')
  const returned = await WorkspaceAdapter.plan({
    kind: 'handoff', action: 'return', reason: '确认频率', questions: round.questions, requirementId, expectedRound: 1,
  }, current.revision)
  await WorkspaceAdapter.plan({
    kind: 'handoff', action: 'submit', expectedRound: 1, requirementId, summary: '按天统计',
    questions: round.questions.map(q => ({ ...q, impact: '每个自然日' })),
  }, returned.planning!.revision)
  await useWorkspace.getState().reload()
  await expect.element(page.getByText(/上一轮尚未提交/)).toBeVisible()
  await expect.element(page.getByText(/产品结论.*本地尚未提交的答案/)).toBeVisible()
  await expect.element(button('最终确认')).not.toBeInTheDocument()
  await button('放弃旧稿，查看当前轮次').click()
  await expect.element(input(1)).toHaveValue('')
  await expect.element(button('最终确认')).toBeDisabled()
})
