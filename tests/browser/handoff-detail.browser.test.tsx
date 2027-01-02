import { expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementDetail } from '@/components/workspace/requirement/requirement-detail'
import { useWorkspace } from '@/lib/workspace-store'
import { goToSource, useInbox } from '@/lib/discussion/inbox'
import { requirementSource } from '@/lib/requirement-source'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { Detail, seed, submitQuestions } from './handoff-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const answer = (n: number) => page.getByLabelText('产品结论 ' + n)

async function secondRound(fromDiscussion = false) {
  await page.viewport(1440, 900)
  const { id } = await seed()
  await render(<Detail />)
  await submitQuestions()
  if (fromDiscussion) {
    const questionId = useWorkspace.getState().data!.planning!.handoffs[0].questions[0].id
    goToSource({ requirementId: id, revision: 1, questionId })
    await expect.poll(() => useInbox.getState().target).toBeUndefined()
    await expect.poll(() => document.activeElement?.getAttribute('data-question')).toBe(questionId)
  }
  await answer(1).fill('三次')
  await button('暂存结论').click()
  await expect.element(page.getByText('结论已暂存')).toBeVisible()
  await button('退回补充').click()
  await page.getByText('补充问题 2').click()
  await page.getByLabelText('退回原因').fill('请说明如何转人工')
  await button('确认退回').click()
  await button('补充并重新提交').click()
  await page.getByLabelText('研发建议 2').fill('展示工单状态')
  await button('上移问题 2').click()
  await button('提交确认请求').click()
  await expect.element(answer(2)).toHaveValue('三次')
}

it('follows resubmission after a discussion links to the latest round, but honors an explicit historical link', async () => {
  await secondRound(true)
  await expect.element(button('查看第 2 版')).toHaveAttribute('aria-pressed', 'true')
  await expect.element(answer(1)).toBeVisible()
  const first = useWorkspace.getState().data!.planning!.handoffs[0]
  goToSource({ requirementId: first.requirementId, revision: 1, questionId: first.questions[0].id })
  await expect.poll(() => useInbox.getState().target).toBeUndefined()
  await expect.element(page.getByRole('region', { name: '第 1 版交接快照' })).toBeVisible()
  await button('回到第 2 版').click()
  await expect.element(answer(2)).toHaveValue('三次')
})

it('groups events by revision and preserves current answers, selection and reason during read-only review', async () => {
  await secondRound()
  await answer(1).fill('只显示已有工单进度')
  await button('退回补充').click()
  await page.getByText('补充问题 1').click()
  await page.getByLabelText('退回原因').fill('还要说明取消工单的情况')
  const track = page.getByRole('list', { name: '交接时间线' })
  await expect.element(track, { timeout: 1000 }).toBeVisible()
  expect(track.getByRole('button').elements()).toHaveLength(2)
  await button('查看第 1 版').click()
  const history = page.getByRole('region', { name: '第 1 版交接快照' })
  await expect.element(history.getByText(/产品 · 小周.*退回补充/), { timeout: 1000 }).toBeVisible()
  await expect.element(history.getByText('当时的拆分摘要')).toBeVisible()
  await expect.element(history.getByText(/请说明如何转人工/)).toBeVisible()
  await expect.element(history.getByText(/三次/)).toBeVisible()
  await expect.element(history.getByText(/草稿/)).toBeVisible()
  await expect.element(button('确认退回')).not.toBeInTheDocument()
  await expect.element(button('转交')).not.toBeInTheDocument()
  await button('回到第 2 版').click()
  await expect.element(button('查看第 2 版')).toHaveFocus()
  await expect.element(answer(1)).toHaveValue('只显示已有工单进度')
  await expect.element(page.getByLabelText('退回原因')).toHaveValue('还要说明取消工单的情况')
  await expect.element(page.getByRole('checkbox', { name: '补充问题 1' })).toBeChecked()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.handoffs).toHaveLength(4)
})

it('keeps the product signature separate from engineering, including on a narrow screen', async () => {
  await secondRound()
  await answer(1).fill('转人工')
  await button('最终确认').click()
  await page.viewport(390, 844)
  const result = page.getByRole('region', { name: '产品结论' })
  await expect.element(result.getByText(/产品 · 小周/), { timeout: 1000 }).toBeVisible()
  await button('查看第 1 版').click()
  await expect.element(button('继续研发')).not.toBeInTheDocument()
  await button('回到第 2 版').click()
  await button('继续研发').click()
  await expect.element(result.getByText(/产品 · 小周/)).toBeVisible()
  await expect.element(result.getByText(/研发 · 小林/)).toBeVisible()
  expect(result.getByText(/小周 #/).elements()).toHaveLength(1)
  await button('打开属性').click()
  await expect.element(page.getByText('交接记录 · 6')).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(button('打开属性')).toHaveFocus()
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
})

it('filters the source queue and opens only the selected requirement', async () => {
  await page.viewport(1440, 900)
  await seed()
  const data = useWorkspace.getState().data!
  const r = data.requirements[0]
  const other = { ...r, id: r.id + 1, title: '跨日对账' }
  const open = vi.fn()
  const source = requirementSource('需求池', [{ key: 'todo', label: '待开始', items: [r, other] }])
  useWorkspace.getState().openRequirement(r.id, r.versionId, source)
  await render(<RequirementDetail requirement={r} requirements={[r, other,
    { ...r, id: r.id + 2, title: '另一版本', versionId: 22 },
    { ...r, id: r.id + 3, title: '属于其他需求', parentId: other.id }]}
    versions={data.versions} projects={[]} onBack={vi.fn()} backLabel="返回" onChanged={vi.fn()}
    onOpenRequirement={vi.fn()} onOpenQueue={open} onGit={vi.fn()} onProject={vi.fn()} />)
  const queue = page.getByRole('navigation', { name: '需求队列' })
  await expect.element(queue, { timeout: 1000 }).toBeVisible()
  await expect.element(queue.getByText('另一版本')).not.toBeInTheDocument()
  await expect.element(queue.getByText('属于其他需求')).not.toBeInTheDocument()
  await button('筛选需求队列').click()
  await page.getByLabelText('搜索队列').fill('跨日')
  await expect.element(queue.getByText(r.title)).not.toBeInTheDocument()
  await queue.getByText('跨日对账').click()
  expect(open).toHaveBeenCalledWith(other)
  await page.viewport(390, 844)
  await button('打开需求队列').click()
  await expect.element(page.getByRole('dialog').getByText('跨日对账')).toBeVisible()
})

it('protects an answer while moving versions remotely or selecting a different demand', async ({ onTestFinished }) => {
  const { WorkspaceApp } = await import('@/components/workspace/shell/workspace-app')
  const { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } = await import('@/lib/page-archetype')
  setGlobalArchetype('studio')
  onTestFinished(() => localStorage.removeItem(ARCHETYPE_GLOBAL_KEY))
  await page.viewport(1440, 900)
  const { id } = await seed()
  const [first] = useWorkspace.getState().data!.requirements
  const second = await WorkspaceAdapter.saveRequirement({ ...first, id: 0, title: '核对结算流水' })
  await useWorkspace.getState().reload()
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.element(button('需求池')).toBeVisible()
  await button('需求池').click()
  await button(first.title).click()
  await submitQuestions()
  await answer(1).fill('尚未保存的结论')
  await expect.element(page.getByRole('navigation', { name: '需求队列' })).not.toBeInTheDocument()
  await button('返回 需求池').click()
  await button('继续编辑').click()
  await expect.element(answer(1)).toHaveValue('尚未保存的结论')
  const data = useWorkspace.getState().data!
  useWorkspace.setState({ data: { ...data, requirements: data.requirements.map(item =>
    [id, second].includes(item.id) ? { ...item, versionId: 42 } : item) } })
  await expect.element(answer(1), { timeout: 1400 }).toHaveValue('尚未保存的结论')
  await expect.element(page.getByRole('navigation', { name: '需求队列' })).not.toBeInTheDocument()
  await button('返回 需求池').click()
  await button('放弃修改').click()
  await button('核对结算流水').click()
  await expect.element(page.getByRole('heading', { name: /核对结算流水/ })).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.handoffs).toHaveLength(1)
})

it('limits large queues without losing the selected requirement or search matches', async () => {
  await page.viewport(1440, 900)
  await seed()
  const data = useWorkspace.getState().data!
  const list = Array.from({ length: 132 }, (_, i) => ({
    ...data.requirements[0], id: 100 + i, key: 'RM-' + (100 + i), title: '对账批次 ' + (100 + i),
  }))
  const source = requirementSource('需求池', [{ key: 'todo', label: '待开始', items: list }])
  useWorkspace.getState().openRequirement(list[110].id, 0, source)
  await render(<RequirementDetail requirement={list[110]} requirements={list} versions={[]} projects={[]}
    onBack={vi.fn()} backLabel="返回" onChanged={vi.fn()} onOpenRequirement={vi.fn()} onGit={vi.fn()} onProject={vi.fn()} />)
  const queue = page.getByRole('navigation', { name: '需求队列' })
  await expect.element(queue.getByText('对账批次 210', { exact: true })).toBeVisible()
  expect(queue.getByText(/对账批次/).elements().length).toBeLessThanOrEqual(50)
  await button('筛选需求队列').click()
  await page.getByLabelText('搜索队列').fill('RM-101')
  await expect.element(queue.getByText('对账批次 101')).toBeVisible()
})

it('keeps the latest step in view when many rounds reflow to a narrow viewport', async () => {
  await page.viewport(1440, 900)
  const { id } = await seed()
  const data = useWorkspace.getState().data!
  const saved = await WorkspaceAdapter.plan({
    kind: 'handoff', action: 'submit', requirementId: id, expectedRound: 0, summary: '拆分',
    questions: [{ id: crypto.randomUUID(), revision: 0, question: '允许重试？', answer: '', suggestion: '', impact: '', required: true }],
  }, data.planning!.revision)
  const planning = saved.planning!
  const handoffs = Array.from({ length: 12 }, (_, i) => ({ ...planning.handoffs[0], revision: i + 1 }))
  useWorkspace.setState({ data: { ...saved, planning: { ...planning, handoffs } } })
  await render(<Detail />)
  await page.viewport(390, 844)
  await page.getByRole('button', { name: /交接详情/ }).click()
  const track = page.getByRole('list', { name: '交接时间线' })
  const inView = () => {
    const step = button('查看第 12 版').element().getBoundingClientRect()
    const viewport = track.element().parentElement!
    const box = viewport.getBoundingClientRect()
    return step.right <= box.right + 1 && step.left >= box.left - 1
  }
  await expect.poll(inView, { timeout: 1200 }).toBe(true)
  await button('查看第 1 版').click()
  await button('回到第 12 版').click()
  await expect.poll(inView).toBe(true)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
})
