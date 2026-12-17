import { expect, it, vi, beforeEach } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { seed, Detail, submitQuestions } from './handoff-fixture'
import { useTeamStore as team } from '../../lib/cloud/team-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'
import { useWorkspace as ws } from '../../lib/workspace-store'
import { handoffTasks } from '../../lib/planning/handoff-tasks'
import { WorkspaceApp } from '../../components/workspace/shell/workspace-app'
import { HandoffInbox } from '../../components/workspace/requirement/handoff-inbox'
import { departurePreview } from '../../components/workspace/team/departure-preview'
const v = {
  id: 0,
  name: '目标版',
  state: 'open',
  startDate: '2027-01-01',
  releaseDate: '2027-01-31',
  sortOrder: 1,
  pinned: false,
  description: '',
  health: 'on_track',
}
const btn = (name: string | RegExp) => page.getByRole('button', { name })
const state = () => ws.getState()
const data = () => state().data!
const plan = (c: Parameters<ReturnType<typeof state>['plan']>[0]) => state().plan(c, data().planning!.revision)
const version = (status: string) => plan({ kind: 'version', version: { ...data().versions[0], state: status } })
async function setup() {
  const actors = await seed()
  await team.getState().addPlaceholderMember('接班人')
  const replacementId = team.getState().actors.find((a) => a.displayName === '接班人')!.id
  const versionId = await api.saveVersion(v)
  await state().reload()
  await state().saveRequirementEdit(actors.id, { versionId, scope: '仅限国内' })
  await render(
    <>
      <Detail />
      <div data-testid="inbox">
        <HandoffInbox actorId={replacementId} />
      </div>
    </>,
  )
  await submitQuestions()
  return { ...actors, replacementId }
}
beforeEach(async () => {
  sessionStorage.clear()
  await page.viewport(1280, 850)
})
it.each(['normal', 'done', 'released'] as const)('G 接替者能接收在途交接 %s', async (status) => {
  const { id, productActorId, replacementId } = await setup()
  if (status === 'done') await state().updateRequirementState(id, 'done')
  if (status === 'released') await version('released')
  const date = '2026-12-17'
  const preview = departurePreview(data(), productActorId, replacementId, date)
  await plan({ kind: 'depart', actorId: productActorId, replacementId, date, transferAssignments: false })
  if (status === 'released') await version('open')
  await state().reload()
  const t = handoffTasks(data())[0]
  const enabled = team.getState().actors.find((a) => a.id === t?.ownerId)?.enabled
  console.log('G', status, {
    preview: preview.obligations,
    original: productActorId,
    replacementId,
    ownerId: t?.ownerId,
    enabled,
    state: t?.state,
    inbox: document.querySelector('[data-testid="inbox"]')?.textContent,
  })
  expect(t?.state === 'transfer' || (enabled && t?.ownerId === replacementId)).toBe(true)
  expect(preview.obligations.join(' ')).toContain('在途交接')
  expect(t?.ownerId).toBe(replacementId)
  expect(document.querySelector('[data-testid="inbox"]')?.textContent).toContain('待我确认1')
  await page.screenshot({ path: '../../.vitest/stability-3/G-' + status + '.png' })
})
it('H 已继续的原签署在范围变化后须标明原适用范围，且不重开待办', async () => {
  const { id } = await setup()
  await page.getByLabelText('产品结论 1').fill('国内三次')
  await page.getByLabelText('产品结论 2').fill('人工处理')
  await btn('最终确认').click()
  await btn('继续研发').click()
  await expect.element(page.getByText('研发已继续').first()).toBeVisible()
  await state().saveRequirementEdit(id, { scope: '仅限跨境' })
  await state().reload()
  await expect.element(page.getByText('仅限跨境').first()).toBeVisible()
  expect(handoffTasks(data())).toHaveLength(0)
  const result = document.querySelector('ol[aria-label="产品确认结论"]')
  console.log('H', data().requirements[0].scope, data().planning!.handoffs.at(-1)?.snapshot, result?.textContent)
  expect(result).toBeNull()
  const signed = data().planning!.handoffs.find((h) => h.action === 'confirm')!
  expect(signed.questions.map((q) => q.answer)).toEqual(['国内三次', '人工处理'])
  expect(data().planning!.handoffs.map((h) => h.action)).toEqual(['submit', 'confirm', 'continue'])
  await expect.element(page.getByRole('list', { name: '历史签署结论' }).getByText('国内三次')).toBeVisible()
  await expect.element(page.getByText('提交时：仅限国内')).toBeVisible()
  await expect.element(page.getByText('当前：仅限跨境')).toBeVisible()
  await expect.element(page.getByText(/请研发核对后重新提交/)).not.toBeInTheDocument()
  await expect.element(btn('继续研发')).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/stability-3/H-history.png' })
})
it('I 页面中编辑尚未保存的需求标题，新建空间不应直接丢稿', async () => {
  const { id } = await seed()
  await render(
    <div className="h-dvh">
      <WorkspaceApp />
    </div>,
  )
  await expect.element(btn('需求池').first()).toBeVisible()
  state().openRequirement(id, 0)
  await btn(/编辑需求标题/).click()
  await page.getByRole('textbox', { name: /需求标题/ }).fill('未提交的标题变更')
  await expect.poll(() => document.querySelectorAll('[data-workspace-dirty="true"]').length).toBeGreaterThan(0)
  const current = team.getState().activeTeamId
  const teamsBefore = team.getState().teams
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await btn(/工作空间：个人研发空间/).click()
  await page.getByText('新建工作空间', { exact: true }).click()
  if (page.getByRole('textbox', { name: /工作空间名称/ }).query()) {
    await page.getByRole('textbox', { name: /工作空间名称/ }).fill('临时团队')
    await btn('创建工作空间').click()
  }
  console.log('I', current, team.getState().activeTeamId, confirm.mock.calls.length)
  if (team.getState().activeTeamId !== current) {
    await team.getState().selectTeam(current)
    await state().reload()
    state().openRequirement(id, 0)
    await expect.element(btn(/编辑需求标题/)).toBeVisible()
    await btn(/编辑需求标题/).click()
  }
  await expect
    .element(page.getByRole('textbox', { name: /需求标题/ }), { timeout: 800 })
    .toHaveValue('未提交的标题变更')
  expect(team.getState().teams).toEqual(teamsBefore)
  expect(confirm).toHaveBeenCalledTimes(1)
})
it('J 只填标题的待排需求，主项核心业务对象改变后，核对签署是否绑定标题', async () => {
  const { id } = await seed()
  await state().saveRequirementEdit(id, { title: '国内用户退款重试', implementation: '', acceptance: '', scope: '' })
  await render(<Detail />)
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('国内三次')
  await page.getByLabelText('产品结论 2').fill('人工处理')
  await state().saveRequirementEdit(id, { title: '跨境用户退款重试' })
  await expect.element(btn(/编辑需求标题/)).toBeVisible()
  if (btn('最终确认').query()) {
    await btn('最终确认').click()
    await expect.element(btn('继续研发'), { timeout: 1000 }).toBeVisible()
  }
  const last = (await api.loadWorkspace()).planning?.handoffs.at(-1)
  console.log('J', last?.status, last?.snapshot)
  expect(last?.status).not.toBe('confirmed')
  await expect.element(btn('最终确认')).not.toBeInTheDocument()
  await expect.element(btn('补充并重新提交')).toBeVisible()
  await expect.element(page.getByText('提交时：国内用户退款重试')).toBeVisible()
  await expect.element(page.getByText('当前：跨境用户退款重试')).toBeVisible()
  expect(JSON.parse(last!.snapshot).title).toBe('国内用户退款重试')
  await page.screenshot({ path: '../../.vitest/stability-3/J-title.png' })
})
it('J 旧签署快照缺少主标题时不回填现标题，也不提供确认按钮', async () => {
  const { id } = await seed()
  await render(<Detail />)
  await submitQuestions()
  const old = structuredClone(data())
  const source = JSON.parse(old.planning!.handoffs[0].snapshot)
  delete source.title
  const legacy = JSON.stringify(source)
  old.planning!.handoffs[0].snapshot = legacy
  ws.setState({ data: old })
  await expect.element(btn('最终确认')).not.toBeInTheDocument()
  await expect.element(page.getByText('提交时：旧稿未记录标题'), { timeout: 1200 }).toBeVisible()
  expect(data().planning!.handoffs[0].snapshot).toBe(legacy)
  expect(handoffTasks(data())[0]).toMatchObject({ state: 'stale', item: { id } })
})
