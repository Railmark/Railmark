import { beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { seed, Detail, submitQuestions } from './handoff-fixture'
import { useTeamStore as team } from '../../lib/cloud/team-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'
import { useWorkspace as ws } from '../../lib/workspace-store'
import { handoffTasks } from '../../lib/planning/handoff-tasks'
import { VersionEditor } from '../../components/editors/version-editor'
import { departurePreview } from '../../components/workspace/team/departure-preview'
const data = () => ws.getState().data!
const plan = (cmd: Parameters<ReturnType<typeof ws.getState>['plan']>[0]) =>
  ws.getState().plan(cmd, data().planning!.revision)
const updateVersion = (state: string) => plan({ kind: 'version', version: { ...data().versions[0], state } })
const date = '2026-12-17'
const button = (name: string) => page.getByRole('button', { name, exact: true })
beforeEach(async () => {
  sessionStorage.clear()
  await page.viewport(1280, 850)
})
async function arrange(withOwner: boolean) {
  const ids = await seed()
  await team.getState().addPlaceholderMember('小宁')
  const replacementId = team.getState().actors.find((x) => x.displayName === '小宁')!.id
  const vid = await api.saveVersion({
    id: 0,
    name: '结算V1',
    state: 'open',
    health: 'on_track',
    sortOrder: 1,
    pinned: false,
    description: '',
    startDate: '',
    releaseDate: '',
  })
  await ws.getState().reload()
  await ws.getState().saveRequirementEdit(ids.id, { versionId: vid })
  if (withOwner) await plan({ kind: 'version', version: { ...data().versions[0], ownerId: ids.engineerId } })
  const doc = await render(<Detail />)
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('三次')
  await page.getByLabelText('产品结论 2').fill('转客服')
  await button('最终确认').click()
  await expect.element(button('继续研发')).toBeVisible()
  await doc.unmount()
  await updateVersion('released')
  const before = structuredClone(data().planning!.handoffs.at(-1))
  console.log('离队预览', departurePreview(data(), ids.engineerId, replacementId, date).obligations)
  await plan({ kind: 'depart', actorId: ids.engineerId, date, replacementId, transferAssignments: false })
  await ws.getState().reload()
  expect(data().planning!.handoffs.at(-1)).toEqual(before)
  expect(handoffTasks(data())[0].frozen).toBe(true)
  return { ...ids, replacementId, vid, before }
}
it.each([false, true])('K1 通过编辑版本重开，离队研发同时为版本负责人 %s', async (withOwner) => {
  const { engineerId, replacementId, before } = await arrange(withOwner)
  const saved = vi.fn()
  await render(<VersionEditor version={data().versions[0]} onClose={vi.fn()} onSaved={saved} />)
  await page
    .getByRole('button', { name: /版本状态|已发布/ })
    .first()
    .click()
  await page.getByRole('option', { name: '进行中' }).click()
  await button('保存版本').click()
  await expect
    .poll(
      () =>
        saved.mock.calls.length || document.body.innerText.includes('停用') || document.body.innerText.includes('不可用'),
      { timeout: 2000 },
    )
    .toBeTruthy()
  const current = await api.loadWorkspace()
  console.log(
    'editor',
    withOwner,
    current.versions[0].state,
    current.versions[0].ownerId,
    engineerId,
    replacementId,
    handoffTasks(current).map((x) => [x.state, x.ownerId, x.frozen]),
    document.body.innerText.slice(-130),
  )
  expect(current.versions[0].state).toBe('open')
  expect(handoffTasks(current)[0].ownerId).toBe(replacementId)
  expect(current.planning!.handoffs.at(-1)?.questions).toEqual(before?.questions)
})
it('K2 侧栏命令重开后检查版本负责人和研发接收人', async () => {
  const { vid, engineerId, replacementId } = await arrange(true)
  await ws.getState().reorderVersions([{ id: vid, state: 'open' }], data().planning!.revision)
  await ws.getState().reload()
  const current = data().versions[0]
  const task = handoffTasks(data())[0]
  console.log('sidebar', {
    state: current.state,
    versionOwner: current.ownerId,
    disabled: engineerId,
    receiver: task.ownerId,
    replacementId,
  })
  expect(current.state).toBe('open')
  expect(task.ownerId).toBe(replacementId)
  expect(current.ownerId).not.toBe(engineerId)
})
it('对照：签署后冻结，两位参与人分次离队无接替，人工转交恢复原阶段和原签名', async () => {
  const { productActorId, replacementId, before } = await arrange(false)
  await plan({ kind: 'depart', actorId: productActorId, date, replacementId: 0, transferAssignments: false })
  await updateVersion('open')
  const t = handoffTasks(data())[0]
  expect(t.state).toBe('transfer')
  const owner = team.getState().actors.find((a) => a.role === 'owner')!.id
  await plan({
    kind: 'handoff',
    action: 'transfer',
    requirementId: t.item.id,
    expectedRound: t.round.revision,
    productActorId: owner,
    engineerId: replacementId,
    reason: '人员调动',
  })
  expect(handoffTasks(data())[0].state).toBe('confirmed')
  expect(handoffTasks(data())[0].ownerId).toBe(replacementId)
  expect(data().planning!.handoffs.at(-1)?.questions).toEqual(before?.questions)
})
import { ScopePanel } from '../../components/workspace/direction/scope-panel'
it('K3 侧栏重开后，可从范围页手工选回有效负责人，不重写产品签名', async () => {
  const { vid, replacementId, before } = await arrange(true)
  await ws.getState().reorderVersions([{ id: vid, state: 'open' }], data().planning!.revision)
  await ws.getState().reload()
  await render(<ScopePanel versionId={vid} onCreate={vi.fn()} />)
  await page
    .getByRole('button', { name: /负责人：/ })
    .first()
    .click()
  await page.getByRole('menuitemradio', { name: /小宁/ }).first().click()
  await expect.poll(async () => (await api.loadWorkspace()).versions[0].ownerId, { timeout: 1800 }).toBe(replacementId)
  await ws.getState().reload()
  const current = data()
  console.log(
    'K3 manual correction',
    current.versions[0].ownerId,
    handoffTasks(current)[0].ownerId,
    current.planning!.handoffs.length,
  )
  expect(current.planning!.handoffs.at(-1)?.questions).toEqual(before?.questions)
})

it('K4 版本负责人单独指定，重复排序不追加交接', async () => {
  const { vid, replacementId, before } = await arrange(true)
  const ownerId = team.getState().actors.find((a) => a.role === 'owner')!.id
  const v = data().versions[0]
  await plan({ kind: 'version', version: { ...v, state: 'open', ownerId } })
  const count = data().planning!.handoffs.length
  await ws.getState().reorderVersions([{ id: vid, state: 'open' }], data().planning!.revision)
  const current = await api.loadWorkspace()
  expect(current.versions[0].ownerId).toBe(ownerId)
  expect(handoffTasks(current).map((t) => t.ownerId)).toEqual([replacementId])
  expect(current.planning!.handoffs).toHaveLength(count)
  expect(current.planning!.handoffs.at(-1)?.questions).toEqual(before?.questions)
})

it.each(['order', 'version'])('K5 接替人也离队，重开后转为待转交 %s', async (entry) => {
  const { vid, engineerId, replacementId, before } = await arrange(true)
  await plan({ kind: 'depart', actorId: replacementId, date, replacementId: 0, transferAssignments: false })
  expect(data().versions[0].ownerId).toBe(engineerId)
  if (entry === 'order') await ws.getState().reorderVersions([{ id: vid, state: 'open' }], data().planning!.revision)
  else await updateVersion('open')
  const current = await api.loadWorkspace()
  expect(current.versions[0].ownerId).toBe(0)
  expect(handoffTasks(current).map((t) => t.state)).toEqual(['transfer'])
  expect(current.planning!.handoffs.at(-1)?.questions).toEqual(before?.questions)
})

it('K6 侧栏右键移回进行中，保存前仍冻结，单独改派整版负责人', async () => {
  const { vid, replacementId, before } = await arrange(true)
  const { SidebarVersionList } = await import('../../components/workspace/sidebar/sidebar-version-list')
  await render(<SidebarVersionList versions={data().versions} mode="manual" versionId={vid}
    onOpen={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />)
  await page.getByText('结算V1', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem',{name:'移回进行中'}).click()
  await expect.element(page.getByText(/留空保存后版本待指派/)).toBeVisible()
  expect((await api.loadWorkspace()).versions[0].state).toBe('released')
  await page.getByRole('button', { name: /负责人：/ }).first().click()
  await page.getByRole('menuitemradio', { name: /本地管理员/ }).first().click()
  await button('保存版本').click()
  await expect.poll(()=>data().versions[0].state).toBe('open')
  const saved=await api.loadWorkspace()
  expect(saved.versions[0].ownerId).toBe(team.getState().actors.find(a=>a.role==='owner')!.id)
  expect(handoffTasks(saved).map(task=>task.ownerId)).toEqual([replacementId])
  expect(saved.planning!.handoffs.at(-1)?.questions).toEqual(before?.questions)
})
