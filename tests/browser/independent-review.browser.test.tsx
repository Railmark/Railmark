import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { seed, Detail, submitQuestions } from './handoff-fixture'
import { useTeamStore } from '../../lib/cloud/team-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'
import { useWorkspace as ws } from '../../lib/workspace-store'
import { createLocalTeam, loadLocalTeamSnapshot } from '../../lib/cloud/local-team-store'
import { HandoffInbox } from '../../components/workspace/requirement/handoff-inbox'
import { ReleaseCheckDialog } from '../../components/workspace/version/release-check-dialog'
import { useCloudRealtime } from '../../lib/cloud/use-cloud-realtime'
import { emptyVersionFilters } from '../../components/workspace/version/version-list-state'
import { filterRequirements } from '../../components/workspace/version/requirement-filters'
import { staffRows } from '../../components/workspace/team/staffing-data'
import { StaffingPanel } from '../../components/workspace/team/staffing-panel'

const v = {
  id: 0,
  name: 'V1',
  state: 'open',
  startDate: '2027-01-01',
  releaseDate: '2027-01-31',
  sortOrder: 1,
  pinned: false,
  description: '',
  health: 'on_track',
}
const btn = (name: string) => page.getByRole('button', { name })
function Listen() {
  useCloudRealtime()
  return null
}
async function decisions() {
  await page.getByLabelText('产品结论 1').fill('国内零售每笔 3 次')
  await page.getByLabelText('产品结论 2').fill('转人工处理')
}
it('R1：交付范围从仅国内扩大到国内和跨境，原提交应失效', async () => {
  const { id } = await seed()
  await ws.getState().saveRequirementEdit(id, { scope: '仅国内零售' })
  await render(<Detail />)
  await submitQuestions()
  await decisions()
  await ws.getState().saveRequirementEdit(id, { scope: '国内零售和跨境' })
  await expect.poll(() => ws.getState().data?.requirements[0].scope).toBe('国内零售和跨境')
  await expect.poll(() => !!btn('最终确认').query() || !!btn('补充并重新提交').query()).toBe(true)
  if (btn('最终确认').query()) {
    await btn('最终确认').click()
    await expect
      .poll(async () => (await api.loadWorkspace()).planning?.handoffs.at(-1)?.status, { timeout: 1400 })
      .toBe('confirmed')
  }
  const x = await api.loadWorkspace()
  console.log('R1', x.requirements[0].scope, x.planning?.handoffs.at(-1)?.status, x.planning?.handoffs.at(-1)?.snapshot)
  expect(x.planning?.handoffs.at(-1)?.status).not.toBe('confirmed')
  await expect.element(page.getByText('提交时：仅国内零售')).toBeVisible()
  await expect.element(page.getByText('当前：国内零售和跨境')).toBeVisible()
  await expect.element(btn('最终确认')).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/stability-1217/scope.png' })
  const event = x.planning!.handoffs.at(-1)!
  await expect(
    api.plan(
      {
        kind: 'handoff',
        action: 'confirm',
        expectedRound: event.revision,
        requirementId: id,
        questions: event.questions.map((q) => ({ ...q, answer: '旧值' })),
      },
      x.planning!.revision,
    ),
  ).rejects.toThrow(/变更/)
})
it('R2：B 标签切到团队二后，A 在原团队新增成员不应自动跳到 B 的团队', async () => {
  await seed()
  await render(
    <>
      <Listen />
      <Detail />
    </>,
  )
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('本标签未提交')
  const A = useTeamStore.getState().activeTeamId
  const { teamId: B } = createLocalTeam('另一团队', 'BB')
  // Also support an older tab still writing the shared selection field.
  const snap = loadLocalTeamSnapshot()
  localStorage.setItem('railmark.teams.v1', JSON.stringify({ ...snap, activeTeamId: B }))
  window.dispatchEvent(new StorageEvent('storage', { key: 'railmark.teams.v1' }))
  expect(useTeamStore.getState().activeTeamId).toBe(A)
  await useTeamStore.getState().addPlaceholderMember('借调人员')
  const actual = loadLocalTeamSnapshot().actors.find((a) => a.displayName === '借调人员')!.teamId
  console.log('R2', { A, B, createdIn: actual, active: useTeamStore.getState().activeTeamId })
  expect(actual).toBe(A)
  expect(useTeamStore.getState().activeTeamId).toBe(A)
  const store = useTeamStore.getState()
  const squad = store.squads[0]
  await store.saveSquad({ ...squad, name: '原小队改名' })
  expect(useTeamStore.getState().activeTeamId).toBe(A)
  expect(loadLocalTeamSnapshot().squads.find((x) => x.name === '原小队改名')?.teamId).toBe(A)
  await store.bootstrap()
  expect(useTeamStore.getState().activeTeamId).toBe(A)
  await expect.element(page.getByLabelText('产品结论 1')).toHaveValue('本标签未提交')
})
it('R3：已完成但产品确认仍在途，发布前应明示被锁住的确认', async () => {
  const { id, productActorId } = await seed()
  const versionId = await api.saveVersion(v)
  await ws.getState().reload()
  await ws.getState().saveRequirementEdit(id, { versionId })
  await render(<Detail />)
  await submitQuestions()
  await ws.getState().updateRequirementState(id, 'done')
  const done = vi.fn()
  const { unmount } = await render(<ReleaseCheckDialog versionId={versionId} name="V1" onDone={done} />)
  await expect.element(page.getByRole('alertdialog')).toBeVisible()
  await expect.poll(() => document.querySelector('[role="alertdialog"]')?.textContent).toMatch(/确认发布|仍然发布/)
  const surface = document.querySelector('[role="alertdialog"]')!
  const dialog = surface.textContent!
  // Capture after HeroUI has finished the entry transition.
  await Promise.allSettled(
    document
      .getAnimations()
      .filter((animation) => animation.timeline === document.timeline && animation.effect?.getTiming().iterations === 1)
      .map((animation) => animation.finished),
  )
  await page.screenshot({ path: '../../.vitest/stability-1217/release-check.png' })
  await unmount()
  const data = ws.getState().data!
  await ws
    .getState()
    .plan({ kind: 'version', version: { ...data.versions[0], state: 'released' } }, data.planning!.revision)
  await render(
    <div data-testid="inbox">
      <HandoffInbox actorId={productActorId} />
    </div>,
  )
  const inbox = document.querySelector('[data-testid="inbox"]')!.textContent!
  console.log('R3', dialog, inbox, 'can answer=', document.body.innerText.includes('最终确认'))
  expect(dialog).toMatch(/在途|待产品|待确认|未确认|交接/)
  expect(dialog).toContain('仍然发布')
  expect(dialog).toContain('退款失败允许重试')
  expect(dialog).toContain('小周')
  expect(inbox).toContain('待我确认0')
  expect(inbox).not.toContain('退款失败允许重试')
  await expect.element(page.getByText(/交接已冻结.*重新打开/)).toBeVisible()
  await expect.element(btn('最终确认')).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/stability-1217/frozen.png' })
  const released = ws.getState().data!
  await expect(
    api.plan(
      {
        kind: 'handoff',
        action: 'draft',
        requirementId: id,
        expectedRound: 1,
        questions: released.planning!.handoffs[0].questions,
      },
      released.planning!.revision,
    ),
  ).rejects.toThrow(/已发布/)
  await ws
    .getState()
    .plan({ kind: 'version', version: { ...released.versions[0], state: 'open' } }, released.planning!.revision)
  await expect.element(btn('最终确认')).toBeVisible()
  expect(document.querySelector('[data-testid="inbox"]')!.textContent).toContain('待我确认1')
  expect(ws.getState().data!.planning!.handoffs).toHaveLength(1)
})
it('R4：只改验收条件时旧稿应正确失效，作为对照', async () => {
  const { id } = await seed()
  await render(<Detail />)
  await submitQuestions()
  await ws.getState().saveRequirementEdit(id, { acceptance: '跨境单独配置次数' })
  await expect.element(btn('最终确认')).not.toBeInTheDocument()
  await expect.element(btn('补充并重新提交')).toBeVisible()
})
it('R5：正式小队不变，借调同一人到第二条业务线，两个需求独立持久化', async () => {
  const { engineerId } = await seed()
  const before = JSON.stringify(useTeamStore.getState().squads)
  const versionId = await api.saveVersion(v)
  const req = (await api.loadWorkspace()).requirements[0]
  await api.saveRequirement({ ...req, versionId, direction: '支付' })
  await api.saveRequirement({ ...req, id: 0, versionId, direction: '交易', title: '临时支援' })
  const data = await api.loadWorkspace()
  expect(new Set(data.requirements.map((r) => r.businessLineId)).size).toBe(2)
  expect(data.requirements.map((r) => r.assigneeActorId)).toEqual([engineerId, engineerId])
  expect(JSON.stringify(useTeamStore.getState().squads)).toBe(before)
})

it('R6：验收条件变更后，待产品确认筛选与研发收件箱一致', async () => {
  const { id } = await seed()
  await render(<Detail />)
  await submitQuestions()
  await ws.getState().saveRequirementEdit(id, { acceptance: '跨境单独配置次数' })
  await expect.element(btn('补充并重新提交')).toBeVisible()
  const data = ws.getState().data!
  const list = filterRequirements(
    data.requirements,
    new Map(),
    { ...emptyVersionFilters, waiting: true },
    new Set(),
    data.versions,
    data,
    useTeamStore.getState().actors,
  )
  console.log(
    'R6',
    list.filtered.map((r) => r.key),
  )
  expect(list.filtered).toHaveLength(0)
})
it('R7：连续两段总投入同为 110%，后半段换版本后应保留正确的版本来源', async () => {
  const { engineerId } = await seed()
  const versions = [1, 2, 3].map((id) => ({ ...v, name: 'V' + id, id }))
  const assignments = versions.map(({ id }) => ({
    id,
    actorId: engineerId,
    versionId: id,
    startDate: id === 3 ? '2027-01-06' : '2027-01-01',
    endDate: id === 2 ? '2027-01-05' : '2027-01-10',
    percent: id === 1 ? 60 : 50,
    role: '开发',
    revision: 1,
    squadId: 0,
  }))
  const base = ws.getState().data!
  const data = { ...base, versions, planning: { ...base.planning!, assignments } }
  ws.setState({ data })
  const row = staffRows(data, useTeamStore.getState().actors).find((r) => r.versionId === 2)!
  await render(<StaffingPanel versionId={2} />)
  console.log('R7', JSON.stringify(row.issues), document.body.textContent?.slice(-225))
  expect(row.issues.map((i) => [i.startDate, i.endDate, i.ids])).toEqual([['2027-01-01', '2027-01-05', [1, 2]]])
  await page.getByRole('button', { name: /2027-01-01 至 2027-01-05.*110%/ }).click()
  await expect.element(page.getByRole('button', { name: /V1 · 60%/ })).toBeVisible()
  await expect.element(page.getByRole('button', { name: /V3 · 50%/ })).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/stability-1217/staffing.png' })
  const rows = staffRows(data, useTeamStore.getState().actors)
  expect(rows.find((r) => r.versionId === 3)!.issues.map((i) => [i.startDate, i.endDate, i.ids])).toEqual([
    ['2027-01-06', '2027-01-10', [1, 3]],
  ])
  expect(rows.find((r) => r.versionId === 1)!.issues).toHaveLength(2)
})
