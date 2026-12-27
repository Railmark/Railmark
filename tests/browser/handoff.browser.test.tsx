import { beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Detail, seed, submitQuestions } from './handoff-fixture'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

beforeEach(async () => {
  await page.viewport(1280, 900)
})

it('edits handoff recipients independently without changing the assignee or creating a version', async () => {
  const { engineerId, productActorId } = await seed()
  await render(<Detail />)
  await page.getByRole('button', { name: /编辑需求标题/ }).click()
  await page.getByRole('button', { name: /研发接收人/ }).click()
  await page.getByRole('option', { name: /小周/ }).click()
  await page.getByRole('button', { name: '保存需求' }).click()
  await expect.poll(async () => (await WorkspaceAdapter.loadWorkspace()).requirements[0].engineerId, { timeout: 1500 })
    .toBe(productActorId)
  expect((await WorkspaceAdapter.loadWorkspace()).requirements[0]).toMatchObject({
    versionId: 0, productActorId, assigneeActorId: engineerId,
  })
})

it('keeps the human identity on a quick child and a separate date on the parent', async () => {
  const { engineerId } = await seed()
  await render(<Detail />)
  await page.getByRole('button', { name: '新建子任务', exact: true }).click()
  const quick = page.getByRole('form', { name: '新建子任务' })
  await expect.element(quick, { timeout: 1500 }).toBeVisible()
  await quick.getByRole('button', { name: /负责人/ }).click()
  await page.getByRole('menuitemradio', { name: /小林/ }).click()
  await quick.getByRole('textbox', { name: '快速添加子任务' }).fill('重试入口')
  await quick.getByRole('button', { name: '添加' }).click()
  await expect.element(page.getByRole('button', { name: '重试入口' })).toBeVisible()
  await page.getByRole('button', { name: /计划日：/ }).click()
  await page.getByRole('grid').getByText('13', { exact: true }).first().click()
  await expect.poll(async () => (await WorkspaceAdapter.loadWorkspace()).requirements[0].plannedDate).toMatch(/^\d{4}-\d{2}-13$/)
  const [, child] = (await WorkspaceAdapter.loadWorkspace()).requirements
  expect(child.assigneeActorId).toBe(engineerId)
  expect(child.plannedDate).toBeFalsy()
})

it('submits two questions for product review without changing delivery ownership', async () => {
  const { engineerId, productActorId } = await seed()
  await render(<Detail />)
  await submitQuestions()
  const data = await WorkspaceAdapter.loadWorkspace()
  expect(data.planning?.handoffs).toMatchObject([{
    status: 'product', local: true, productActorId, engineerId, revision: 1,
    questions: [{ question: '重试次数上限是多少？', required: true }, { question: '超限怎么办？', required: true }],
  }])
  expect(data.requirements[0]).toMatchObject({ versionId: 0, state: 'todo', assigneeActorId: engineerId })
})

it('lets product save partial answers, return for clarification, decide a new revision and release the engineer', async () => {
  const { id, engineerId } = await seed()
  await render(<Detail />)
  await submitQuestions()
  const button = (name: string) => page.getByRole('button', { name })
  await expect.element(button('最终确认'), { timeout: 1500 }).toBeDisabled()
  await page.getByLabelText('产品结论 1').fill('上限 3 次')
  await button('暂存结论').click()
  await expect.element(page.getByText('结论已暂存')).toBeVisible()
  await expect.element(button('最终确认')).toBeDisabled()
  await page.getByLabelText('产品结论 2').fill('请先禁用')
  await button('退回补充').click()
  await expect.element(page.getByText('补充问题 2'), { timeout: 1500 }).toBeVisible()
  await page.getByText('补充问题 2').click()
  await expect.element(page.getByRole('checkbox', { name: '补充问题 2' }), { timeout: 1000 }).toBeChecked()
  await expect.element(page.getByRole('checkbox', { name: '补充问题 1' })).not.toBeChecked()
  await expect.element(page.getByText('仅退回勾选的 1 项')).toBeVisible()
  await expect.element(button('确认退回')).toBeDisabled()
  await page.getByLabelText('退回原因').fill('请补充客服入口的位置')
  await button('确认退回').click()
  await expect.element(page.getByText('待研发补充')).toBeVisible()
  const returned = (await WorkspaceAdapter.loadWorkspace()).planning!.handoffs.at(-1)!
  expect(returned.questions.filter(q => q.needsRevision).map(q => q.id)).toEqual([returned.questions[1].id])
  await button('补充并重新提交').click()
  await page.getByLabelText('研发建议 2').fill('显示人工处理入口')
  await button('上移问题 2').click()
  await button('提交确认请求').click()
  await expect.element(page.getByLabelText('产品结论 1')).toHaveValue('')
  await expect.element(page.getByLabelText('产品结论 2')).toHaveValue('上限 3 次')
  await expect.element(page.getByText(/旧结论.*请先禁用/).first()).toBeVisible()
  await expect.element(page.getByText('提交时：禁用按钮').first()).toBeVisible()
  const rounds = (await WorkspaceAdapter.loadWorkspace()).planning!.handoffs
  const submitted = rounds[0].questions
  const revised = rounds.at(-1)!.questions
  expect(revised).toMatchObject([
    { id: submitted[1].id, revision: 2, answerState: 'invalid', previousAnswer: '请先禁用' },
    { id: submitted[0].id, revision: 1, answerState: 'draft', answer: '上限 3 次' },
  ])
  await page.getByLabelText('产品结论 1').fill('同意人工处理入口')
  await button('最终确认').click()
  await expect.element(page.getByText('已确认，待研发继续')).toBeVisible()
  await button('继续研发').click()
  await expect.element(page.getByText('研发已继续').first()).toBeVisible()
  const { requirements, planning } = await WorkspaceAdapter.loadWorkspace()
  expect(requirements[0]).toMatchObject({ id, state: 'todo', versionId: 0, assigneeActorId: engineerId })
  expect(planning?.handoffs.map(h => h.action)).toEqual(['submit', 'draft', 'return', 'submit', 'confirm', 'continue'])
  expect(planning?.handoffs.at(-1)?.revision).toBe(2)
})

it('routes the active round to the right member, showing the submitted and changed acceptance criteria', async () => {
  const { id, engineerId, productActorId } = await seed()
  const { HandoffInbox } = await import('@/components/workspace/requirement/handoff-inbox')
  await render(<>
    <Detail />
    <div aria-label="产品收件箱" role="group"><HandoffInbox actorId={productActorId} /></div>
    <div aria-label="研发收件箱" role="group"><HandoffInbox actorId={engineerId} /></div>
  </>)
  await submitQuestions()
  const product = page.getByRole('group', { name: '产品收件箱' })
  const engineering = page.getByRole('group', { name: '研发收件箱' })
  await expect.element(product.getByRole('button', { name: /退款失败允许重试/ })).toBeVisible()
  await expect.element(engineering.getByRole('button', { name: /退款失败允许重试/ })).not.toBeInTheDocument()
  await useWorkspace.getState().saveRequirementEdit(id, { acceptance: '最多重试三次' })
  await expect.element(page.getByRole('button', { name: '最终确认' })).not.toBeInTheDocument()
  await expect.element(page.getByText(/提交时：退款失败允许再次提交/)).toBeVisible()
  await expect.element(page.getByText(/当前：最多重试三次/)).toBeVisible()
  await expect.element(product.getByRole('button', { name: /退款失败允许重试/ })).not.toBeInTheDocument()
  await expect.element(engineering.getByRole('button', { name: /退款失败允许重试/ })).toBeVisible()
})

it('requires explicit transfer for an open decision and keeps old signatures in history', async () => {
  const { id, productActorId } = await seed()
  await useTeamStore.getState().addPlaceholderMember('小宁')
  const replacement = useTeamStore.getState().actors.find(a => a.displayName === '小宁')!
  await render(<Detail />)
  await submitQuestions()
  await page.getByRole('button', { name: '编辑属性' }).click()
  await expect.element(page.getByRole('button', { name: /产品确认人/ }), { timeout: 2000 }).toBeDisabled()
  await page.getByRole('form', { name: '编辑需求属性' }).getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '转交' }).click()
  await page.getByRole('button', { name: /产品确认人/ }).click()
  await page.getByRole('option', { name: /小宁/ }).click()
  await page.getByLabelText('转交原因').fill('本期支付业务由小宁接手')
  await page.getByRole('button', { name: '确认转交' }).click()
  await expect.element(page.getByText(/产品 小宁/)).toBeVisible()
  const { planning } = await WorkspaceAdapter.loadWorkspace()
  expect(planning?.handoffs).toMatchObject([
    { requirementId: id, action: 'submit', productActorId },
    { requirementId: id, action: 'transfer', productActorId: replacement.id, status: 'product' },
  ])
})

it('keeps the two-question decision accessible on narrow screens', async () => {
  await seed()
  await render(<Detail />)
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('确认 3 次')
  await page.getByRole('button', { name: '暂存结论' }).click()
  await expect.element(page.getByText('结论已暂存')).toBeVisible()
  for (const width of [1280, 390]) {
    await page.viewport(width, width === 390 ? 1900 : 1050)
    await expect.element(page.getByRole('button', { name: '退回补充' })).toBeVisible()
    await page.screenshot({ path: '../../.vitest/review/handoff-' + width + '.png' })
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  }
})

it('preserves an open title draft when another editor updates the same requirement', async () => {
  const { id } = await seed()
  await render(<Detail />)
  await page.getByRole('button', { name: '编辑属性' }).click()
  const title = page.getByRole('textbox', { name: /需求标题/ })
  await title.fill('本地草稿')
  await useWorkspace.getState().saveRequirementEdit(id, { title: '协作者的标题', plannedDate: '2027-01-11' })
  await expect.element(title).toHaveValue('本地草稿')
  await expect.element(page.getByRole('button', { name: '保存需求' })).toBeDisabled()
  await expect.element(page.getByText('最新内容：协作者的标题'), { timeout: 1500 }).toBeVisible()
  await page.getByRole('button', { name: '保留我的修改，合并最新内容' }).click()
  await page.getByRole('button', { name: '保存需求' }).click()
  await expect.poll(async () => (await WorkspaceAdapter.loadWorkspace()).requirements[0])
    .toMatchObject({ title: '本地草稿', plannedDate: '2027-01-11' })
})

it('hides change actions in a released version while keeping the requirement readable', async () => {
  const { id } = await seed()
  const versionId = await WorkspaceAdapter.saveVersion({
    id: 0, name: 'V1', startDate: '', releaseDate: '', state: 'open', description: '', pinned: false, sortOrder: 1, health: 'on_track',
  })
  await useWorkspace.getState().saveRequirementEdit(id, { versionId })
  const data = await WorkspaceAdapter.loadWorkspace()
  await WorkspaceAdapter.saveVersion({ ...data.versions[0], state: 'released' })
  await useWorkspace.getState().reload()
  await render(<Detail />)
  await expect.element(page.getByText('退款失败允许重试')).toBeVisible()
  await expect.element(page.getByRole('button', { name: '发给产品确认' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: '编辑需求内容' }), { timeout: 1500 }).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: /修改优先级/ })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: /计划日：/ })).not.toBeInTheDocument()
})

it('keeps unsent answers on a stale page, then reveals the conflicting acceptance criteria', async () => {
  const { id } = await seed()
  await render(<Detail />)
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('上限 3 次')
  const older = (await WorkspaceAdapter.loadWorkspace()).requirements.find(req => req.id === id)!
  await WorkspaceAdapter.saveRequirement({ ...older, acceptance: '最多重试三次' })
  await page.getByRole('button', { name: '暂存结论' }).click()
  const reload = page.getByRole('button', { name: '核对最新内容' })
  await expect.element(reload, { timeout: 1500 }).toBeVisible()
  await reload.click()
  await expect.element(page.getByText(/当前：最多重试三次/)).toBeVisible()
  await expect.element(page.getByText(/产品结论.*上限 3 次/)).toBeVisible()
  await expect.element(page.getByRole('button', { name: '最终确认' })).not.toBeInTheDocument()
  expect((await WorkspaceAdapter.loadWorkspace()).planning?.handoffs).toHaveLength(1)
})

it('keeps an existing Bot assignee and asks for a separate human engineer before submitting', async () => {
  const { id, engineerId } = await seed()
  const bot = useTeamStore.getState().actors.find(a => a.kind === 'bot' && a.enabled)!
  await useWorkspace.getState().saveRequirementEdit(id, { assigneeActorId: bot.id, assignee: bot.displayName })
  await render(<Detail />)
  await page.getByRole('button', { name: '发给产品确认' }).click()
  await page.getByLabelText('问题 1').fill('能否重试？')
  const submit = page.getByRole('button', { name: '提交确认请求' })
  await expect.element(submit).toBeDisabled()
  await expect.element(page.getByText(/Bot 无法接收人工确认/)).toBeVisible()
  await page.getByRole('button', { name: /研发接收人/ }).click()
  await expect.element(page.getByRole('option', { name: /Bot/ })).not.toBeInTheDocument()
  await page.getByRole('option', { name: /小林/ }).click()
  await submit.click()
  await expect.element(page.getByText('待产品确认')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).requirements[0]).toMatchObject({ assigneeActorId: bot.id, engineerId })
})

it('does not expose signing actions to an unrelated cloud administrator in the panel', async () => {
  const { HandoffPanel } = await import('@/components/workspace/requirement/handoff-panel')
  const { id, productActorId, engineerId } = await seed()
  const initial = useTeamStore.getState()
  const { data } = useWorkspace.getState()
  const active = await WorkspaceAdapter.plan({
    kind: 'handoff', requirementId: id, action: 'submit', expectedRound: 0, summary: '拆分',
    questions: [{ id: crypto.randomUUID(), revision: 0, question: '是否通过？', answer: '', required: true, impact: '', suggestion: '' }],
  }, data!.planning!.revision)
  try {
    useTeamStore.setState({
      user: { id: 'local-owner', name: '管理员', email: '' },
      teams: initial.teams.map(team => ({ ...team, source: 'cloud' })),
      actors: initial.actors.map(actor => actor.id === productActorId || actor.id === engineerId
        ? { ...actor, userId: 'claimed-' + actor.id } : actor),
    })
    useWorkspace.setState({ data: active })
    await render(<HandoffPanel requirement={active.requirements[0]} onDirty={vi.fn()} />)
    await expect.element(page.getByText('待产品确认')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '最终确认' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '退回补充' })).not.toBeInTheDocument()
    // An unclaimed recipient must be transferred, never signed for by the admin.
    useTeamStore.setState({ actors: initial.actors })
    await expect.element(page.getByText('待转交', { exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '转交', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '最终确认' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '退回补充' })).not.toBeInTheDocument()
  } finally {
    useTeamStore.setState(initial)
  }
})
