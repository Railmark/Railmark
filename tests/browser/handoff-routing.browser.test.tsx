import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useTeamStore } from '../../lib/cloud/team-store'
import { useWorkspace } from '../../lib/workspace-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'
import { HandoffInbox } from '../../components/workspace/requirement/handoff-inbox'
import { ReleaseCheckDialog } from '../../components/workspace/version/release-check-dialog'
import { filterRequirements } from '../../components/workspace/version/requirement-filters'
import { emptyVersionFilters } from '../../components/workspace/version/version-list-state'
import { Detail, seed, submitQuestions } from './handoff-fixture'

const btn = (name: string) => page.getByRole('button', { name, exact: true })
const waiting = () => {
  const data = useWorkspace.getState().data!
  return filterRequirements(
    data.requirements,
    new Map(),
    { ...emptyVersionFilters, waiting: true },
    new Set(),
    data.versions,
    data,
    useTeamStore.getState().actors,
  ).filtered.map((r) => r.id)
}

it('routes stale, resubmitted, transferred and canceled requests consistently across the three views', async () => {
  const { id, productActorId, engineerId } = await seed()
  await useTeamStore.getState().addPlaceholderMember('产品接手')
  const other = useTeamStore.getState().actors.find((a) => a.displayName === '产品接手')!.id
  await render(
    <>
      <Detail />
      {[productActorId, engineerId, other].map((actorId) => (
        <div key={actorId} data-testid={'actor-' + actorId}>
          <HandoffInbox actorId={actorId} />
        </div>
      ))}
    </>,
  )
  const task = (actorId: number) => page.getByTestId('actor-' + actorId).getByRole('button', { name: /退款失败/ })
  await submitQuestions()
  expect(waiting()).toEqual([id])
  await expect.element(task(productActorId)).toBeVisible()
  await useWorkspace.getState().saveRequirementEdit(id, { scope: '跨境' })
  expect(waiting()).toEqual([])
  await expect.element(task(engineerId)).toBeVisible()
  await expect.element(task(productActorId)).not.toBeInTheDocument()
  await btn('补充并重新提交').click()
  await btn('提交确认请求').click()
  await expect.element(task(productActorId)).toBeVisible()
  expect(waiting()).toEqual([id])
  await btn('转交').click()
  await page.getByRole('button', { name: /产品确认人/ }).click()
  await page.getByRole('option', { name: /产品接手/ }).click()
  await page.getByLabelText('转交原因').fill('产品轮岗')
  await btn('确认转交').click()
  await expect.element(task(other)).toBeVisible()
  await expect.element(task(productActorId)).not.toBeInTheDocument()
  expect(waiting()).toEqual([id])
  await useWorkspace.getState().updateRequirementState(id, 'canceled')
  await expect.element(task(other)).not.toBeInTheDocument()
  await expect.element(btn('最终确认')).not.toBeInTheDocument()
  expect(waiting()).toEqual([])
})

it.each([
  ['product', '待产品确认', '小周'],
  ['returned', '待研发补充', '小林'],
  ['confirmed', '已确认，待研发继续', '小林'],
  ['transfer', '待转交', '管理员处理转交'],
] as const)('shows the actual owner of a %s round in the release check', async (status, label, owner) => {
  const { id } = await seed()
  const versionId = await api.saveVersion({
    id: 0,
    name: '发布核查',
    state: 'open',
    description: '',
    startDate: '',
    releaseDate: '',
    sortOrder: 1,
    health: 'on_track',
    pinned: false,
  })
  const store = useWorkspace.getState()
  await store.reload()
  await store.saveRequirementEdit(id, { versionId })
  await render(<Detail />)
  await submitQuestions()
  const data = useWorkspace.getState().data!
  const planning = data.planning!
  const round = { ...planning.handoffs[0], status }
  if (status === 'transfer') round.engineerId = 0
  useWorkspace.setState({ data: { ...data, planning: { ...planning, handoffs: [...planning.handoffs, round] } } })
  await render(<ReleaseCheckDialog versionId={versionId} name="发布核查" onDone={vi.fn()} />)
  const list = page.getByRole('region', { name: '在途交接明细' })
  const idText = status === 'transfer' ? '' : ' #' + (status === 'product' ? round.productActorId : round.engineerId)
  await expect.element(list.getByText(label + ' · ' + owner + idText, { exact: true })).toBeVisible()
  await expect.element(list.getByText(data.requirements[0].key + ' · 退款失败允许重试', { exact: true })).toBeVisible()
  expect(list.getByRole('listitem').elements()).toHaveLength(1)
  expect(waiting()).toEqual(status === 'product' ? [id] : [])
})
