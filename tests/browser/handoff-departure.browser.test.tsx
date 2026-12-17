import { beforeEach, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { seed, Detail, submitQuestions } from './handoff-fixture'
import { useTeamStore as team } from '../../lib/cloud/team-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'
import { useWorkspace as ws } from '../../lib/workspace-store'
import { handoffTasks } from '../../lib/planning/handoff-tasks'
import { departurePreview } from '../../components/workspace/team/departure-preview'
import type { Command } from '../../lib/planning/types'

const data = () => ws.getState().data!
const plan = (c: Command) => ws.getState().plan(c, data().planning!.revision)
const version = (state: string) => plan({ kind: 'version', version: { ...data().versions[0], state } })
const date = '2026-12-17'
const leave = (actorId: number, replacementId: number) =>
  plan({ kind: 'depart', actorId, replacementId, date, transferAssignments: false })
const btn = (name: string) => page.getByRole('button', { name, exact: true })
beforeEach(async () => {
  sessionStorage.clear()
  await page.viewport(1280, 850)
})
async function signed() {
  const ids = await seed()
  await team.getState().addPlaceholderMember('接班人')
  const replacement = team.getState().actors.find((a) => a.displayName === '接班人')!.id
  const versionId = await api.saveVersion({
    id: 0,
    name: '目标版',
    state: 'open',
    startDate: '2027-01-01',
    releaseDate: '2027-01-31',
    sortOrder: 1,
    pinned: false,
    description: '',
    health: 'on_track',
  })
  await ws.getState().reload()
  await ws.getState().saveRequirementEdit(ids.id, { versionId })
  await render(<Detail />)
  await submitQuestions()
  await page.getByLabelText('产品结论 1').fill('三次')
  await page.getByLabelText('产品结论 2').fill('客服')
  await btn('最终确认').click()
  await expect.element(btn('继续研发')).toBeVisible()
  return { ...ids, replacement, versionId, signature: structuredClone(data().planning!.handoffs.at(-1)!) }
}

it.each(['done', 'frozen'] as const)(
  'transfers engineering once, preserving the historical owner and signature on %s',
  async (mode) => {
    const { id, engineerId, replacement, signature, versionId } = await signed()
    if (mode === 'done') await ws.getState().updateRequirementState(id, 'done')
    else await version('released')
    const before = structuredClone(data().requirements[0])
    const preview = departurePreview(data(), engineerId, replacement, date)
    expect(preview.obligations.join(' ')).toContain('在途交接')
    if (mode === 'frozen') expect(preview.obligations.join(' ')).toContain('冻结')
    await leave(engineerId, replacement)
    await ws.getState().reload()
    if (mode === 'frozen') {
      expect(data().planning!.handoffs.at(-1)).toEqual(signature)
      expect(data().requirements[0]).toEqual(before)
      expect(handoffTasks(data())[0].frozen).toBe(true)
      await ws.getState().reorderVersions([{ id: versionId, state: 'open' }], data().planning!.revision)
    }
    expect(handoffTasks(data())).toMatchObject([{ ownerId: replacement, state: 'confirmed', frozen: false }])
    const events = data().planning!.handoffs
    expect(events.at(-2)).toEqual(signature)
    expect(events.at(-1)!.questions).toEqual(signature.questions)
    expect(data().requirements[0]).toMatchObject({ assigneeActorId: engineerId, engineerId: replacement })
    await version('released')
    await version('open')
    expect(data().planning!.handoffs).toHaveLength(events.length)
    await btn('继续研发').click()
    await expect.element(page.getByText('研发已继续').first()).toBeVisible()
    expect(handoffTasks(data())).toHaveLength(0)
    expect(data().planning!.handoffs.at(-1)!.actorId).toBe(replacement)
  },
)

it('falls back to explicit transfer if the successor also leaves while frozen', async () => {
  const { engineerId, replacement, signature, productActorId } = await signed()
  await version('released')
  await leave(engineerId, replacement)
  await leave(replacement, 0)
  await version('open')
  await ws.getState().reload()
  expect(handoffTasks(data())).toMatchObject([{ ownerId: 0, state: 'transfer' }])
  await expect.element(btn('继续研发')).not.toBeInTheDocument()
  await plan({
    kind: 'handoff',
    action: 'transfer',
    requirementId: signature.requirementId,
    productActorId,
    engineerId: productActorId,
    reason: '重新选择',
    expectedRound: signature.revision,
  })
  expect(handoffTasks(data())).toMatchObject([{ ownerId: productActorId, state: 'confirmed' }])
  expect(data().planning!.handoffs.at(-1)!.questions).toEqual(signature.questions)
  await expect.element(btn('继续研发')).toBeVisible()
})

it('flags a legacy inactive recipient even before another write', async () => {
  const { engineerId } = await signed()
  team.setState((s) => ({ actors: s.actors.map((a) => (a.id === engineerId ? { ...a, enabled: false } : a)) }))
  expect(handoffTasks(data())).toMatchObject([{ ownerId: 0, state: 'transfer' }])
  await expect.element(btn('继续研发')).not.toBeInTheDocument()
  await expect.element(btn('转交')).toBeVisible()
})
