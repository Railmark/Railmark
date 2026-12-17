import { beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { VersionView } from '../../components/workspace/version/version-view'
import { useVersionLists } from '../../components/workspace/version/version-list-state'
import { useTeamStore } from '../../lib/cloud/team-store'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { useWorkspace } from '../../lib/workspace-store'

function VersionPage() {
  const data = useWorkspace(s => s.data)!
  return <VersionView version={data.versions[0]} projects={[]} requirements={[]} newRequirementId={0}
    onOpen={vi.fn()} onProject={vi.fn()} onGit={vi.fn()} onCreate={vi.fn()} />
}

const tab = (name: string) => page.getByRole('tab', { name, exact: true })
const button = (name: string) => page.getByRole('button', { name, exact: true })
const goal = () => page.getByLabelText('本期目标')

async function loadVersion() {
  const versionId = await WorkspaceAdapter.saveVersion({
    id: 0, name: 'V1', state: 'open', health: 'on_track', description: '', sortOrder: 0, pinned: false,
    startDate: '2027-01-04', releaseDate: '2027-01-15',
  })
  await useWorkspace.getState().reload()
  for (const name of ['支付', '订单', '会员', '商家', '风控', '售后']) {
    await useWorkspace.getState().plan({
      kind: 'line', line: { id: 0, name, ownerId: 0, archivedAt: '', tone: 'indigo', description: '' },
    }, useWorkspace.getState().data!.planning!.revision)
  }
  await useWorkspace.getState().plan({
    kind: 'goal', goal: { businessLineId: 1, versionId, ownerId: 0, goal: '已保存目标' },
  }, useWorkspace.getState().data!.planning!.revision)
}

beforeEach(async () => {
  await page.viewport(1280, 820)
  window.sessionStorage.clear()
  useVersionLists.setState(useVersionLists.getInitialState())
  await useTeamStore.getState().bootstrap()
  await loadVersion()
})

it('keeps per-cell drafts through staffing, marks unsaved cells and only commits on Save', async () => {
  await render(<VersionPage />)
  await tab('范围').click()
  await button('支付 × V1').click()
  await goal().fill('退款上限与人工处理')
  await button('订单 × V1').click()
  await goal().fill('售后进度')
  await tab('人员').click()
  await tab('范围').click()
  await button('支付 × V1').click()
  await expect.element(goal(), {timeout:1200}).toHaveValue('退款上限与人工处理')
  await expect.element(button('支付 × V1').getByText('未保存')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.goals[0].goal).toBe('已保存目标')
  await button('保存目标').click()
  await expect.element(button('支付 × V1').getByText('未保存')).not.toBeInTheDocument()
  await button('订单 × V1').click()
  await expect.element(goal()).toHaveValue('售后进度')
  await button('取消').click()
  await expect.element(button('订单 × V1').getByText('未保存')).not.toBeInTheDocument()
})

it('isolates goal drafts across teams with the same numeric IDs', async () => {
  const original = useTeamStore.getState().activeTeamId
  const view = await render(<VersionPage />)
  await tab('范围').click()
  await button('支付 × V1').click()
  await goal().fill('原团队专用草稿')
  await view.unmount()
  await useTeamStore.getState().createTeam('另一个团队', 'ALT')
  await loadVersion()
  const other = await render(<VersionPage />)
  await tab('范围').click()
  await button('支付 × V1').click()
  await expect.element(goal()).toHaveValue('已保存目标')
  await other.unmount()
  await useTeamStore.getState().selectTeam(original)
  await useWorkspace.getState().reload()
  await render(<VersionPage />)
  await tab('范围').click()
  await button('支付 × V1').click()
  await expect.element(goal()).toHaveValue('原团队专用草稿')
})

it('lets narrow screens scroll through the full scope without a nested vertical viewport', async () => {
  await page.viewport(390, 844)
  await render(<div className="p-4"><VersionPage /></div>)
  await tab('范围').click()
  await expect.element(button('售后 × V1')).toBeInTheDocument()
  const grid = page.getByRole('region', { name: '业务线版本规划' }).element().querySelector('table')!.parentElement!
  expect(grid.scrollHeight).toBeLessThanOrEqual(grid.clientHeight + 1)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  await button('支付 × V1').click()
  const editor = goal().element().getBoundingClientRect()
  expect(editor.top).toBeLessThan(844)
})

it('fills the desktop workspace with staff rows and drops the inner scroll on mobile', async () => {
  const { StaffingPanel } = await import('../../components/workspace/team/staffing-panel')
  const human = useTeamStore.getState().actors.find(a => a.kind === 'human')!
  const actors = Array.from({ length: 19 }, (_, i) => ({ ...human, id: i + 1, displayName: '成员 ' + (i + 1) }))
  useTeamStore.setState({ actors })
  await page.viewport(1440, 900)
  await render(<div className="pt-24"><StaffingPanel /></div>)
  const grid = page.getByRole('table', { name: '成员与版本投入' }).element().parentElement!
  await expect.poll(() => grid.clientHeight, { timeout: 1000 }).toBeGreaterThan(540)
  expect(grid.getBoundingClientRect().bottom).toBeLessThanOrEqual(900)
  const hint = page.getByText('下滑查看更多').element()
  expect(hint.getBoundingClientRect().top).toBeGreaterThanOrEqual(grid.getBoundingClientRect().bottom)
  await page.viewport(390, 844)
  await expect.poll(() => grid.scrollHeight - grid.clientHeight).toBeLessThanOrEqual(1)
})

it('restores a draft with its original revision and protects newer goal content', async () => {
  const view = await render(<VersionPage />)
  await tab('范围').click()
  await button('支付 × V1').click()
  await goal().fill('我的目标草稿')
  await view.unmount()
  const data = useWorkspace.getState().data!
  await useWorkspace.getState().plan({
    kind: 'goal', goal: { ...data.planning!.goals[0], goal: '团队最新目标' },
  }, data.planning!.revision)
  await render(<VersionPage />)
  await button('支付 × V1').click()
  await expect.element(goal()).toHaveValue('我的目标草稿')
  await expect.element(page.getByText(/当前目标为「团队最新目标」/)).toBeVisible()
  await expect.element(button('保存目标')).toBeDisabled()
  await button('保留草稿，重新核对').click()
  await button('保存目标').click()
  await expect.element(page.getByText('目标已保存')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.goals[0].goal).toBe('我的目标草稿')
})
