import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamMembersPage } from '@/components/workspace/team/team-members-panel'
import { StaffingPanel } from '@/components/workspace/team/staffing-panel'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Version, Workspace } from '@/lib/mygo'
import type { Assignment, Command } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'

const versions: Version[] = [1, 2].map(id => ({
  id, name: 'V' + id, state: 'open', health: 'on_track', startDate: '2027-01-01', releaseDate: '2027-01-31',
  description: '', sortOrder: id, pinned: false,
}))
const save = vi.fn<(command: Command, revision: number) => Promise<void>>()

function seed(assignments: Assignment[] = []) {
  const data: Workspace = {
    versions, lastVersionId: 1, versionSortMode: 'manual', projectGrouping: false,
    projects: [], requirements: [], planning: { revision: 7, assignments, handoffs: [], goals: [], lines: [] },
  }
  useWorkspace.setState({ data, plan: save })
}

describe('Version staffing (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({
      initialized: true, user: null, activeTeamId: 1,
      teams: [{ id: 1, name: '规划', role: 'owner', source: 'local', issuePrefix: 'PLAN' }],
      actors: [
        { id: 10, teamId: 1, displayName: '小林', kind: 'human', enabled: true, role: 'owner', userId: 'local-owner' },
        { id: 11, teamId: 1, displayName: '小林', kind: 'human', enabled: true, jobs: ['研发', '测试'] },
        { id: 12, teamId: 1, displayName: '流程助手', kind: 'bot', enabled: true },
        { id: 13, teamId: 1, displayName: '离队', kind: 'human', enabled: false },
      ],
      squads: [
        { id: 1, teamId: 1, name: '支付', issuePrefix: 'PAY', description: '', actorIds: [10, 11, 12] },
        { id: 2, teamId: 1, name: '交易', issuePrefix: 'TRADE', description: '', actorIds: [11, 13] },
      ],
    })
    save.mockReset().mockResolvedValue(undefined)
    seed()
  })

  it('adds the second namesake as a pending participant, without reserving capacity', async () => {
    await render(<div className="p-4"><StaffingPanel versionId={1} /></div>)
    await page.getByRole('button', { name: '添加安排' }).click()
    const form = page.getByRole('dialog')
    await form.getByRole('button', { name: /选择成员/ }).click()
    await page.getByRole('option', { name: /小林.*#11/ }).click()
    await form.getByRole('tab', { name: '待排时间' }).click()
    await form.getByLabelText('版本职责').fill('测试')
    await form.getByRole('button', { name: '保存安排' }).click()
    expect(save).toHaveBeenCalledWith({
      kind: 'assign', remove: [], save: [{
        actorId: 11, role: '测试', versionId: 1, id: 0, revision: 0, squadId: 0,
        startDate: '', endDate: '', percent: 0,
      }],
    }, 7)
  })

  it('exposes both overload sources and requires a new confirmation when changing dates', async () => {
    seed([
      { id: 21, versionId: 1, actorId: 11, role: '研发', squadId: 1, revision: 3, startDate: '2027-01-04', endDate: '2027-01-15', percent: 60 },
      { id: 22, versionId: 2, actorId: 11, role: '测试', squadId: 0, revision: 1, startDate: '2027-01-11', endDate: '2027-01-22', percent: 50 },
    ])
    await render(<div className="p-4"><StaffingPanel versionId={1} /></div>)
    await page.getByRole('button', { name: /2027-01-11 至 2027-01-15.*110%/ }).click()
    await page.getByRole('button', { name: /调整 V2.*50%/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText(/确认超配/).click()
    await expect.element(dialog.getByRole('button', { name: '保存安排' })).toBeEnabled()
    await dialog.getByLabelText('投入 (%)').fill('52')
    await expect.element(dialog.getByRole('button', { name: '保存安排' })).toBeDisabled()
    await dialog.getByLabelText('投入 (%)').fill('40')
    await expect.element(dialog.getByRole('checkbox')).not.toBeInTheDocument()
    await dialog.getByRole('button', { name: '保存安排' }).click()
    expect(save).toHaveBeenCalledWith({
      kind: 'assign', remove: [], save: [expect.objectContaining({ id: 22, percent: 40, revision: 1, versionId: 2 })],
    }, 7)
  })

  it('brings in two squads once, retaining manual rates and excluding bots or disabled members', async () => {
    seed([{ id: 21, versionId: 1, actorId: 10, role: '研发', squadId: 0, revision: 3,
      startDate: '2027-01-04', endDate: '2027-01-15', percent: 60 }])
    await render(<div className="p-4"><StaffingPanel versionId={1} /></div>)
    await page.getByRole('button', { name: '从小队带入' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('支付', { exact: true }).click()
    await dialog.getByText('交易', { exact: true }).click()
    await expect.element(dialog.getByText(/保留.*60%/)).toBeVisible()
    await expect.element(dialog.getByText('流程助手')).not.toBeInTheDocument()
    await expect.element(dialog.getByText('离队')).not.toBeInTheDocument()
    await dialog.getByRole('button', { name: '确认新增 1 人' }).click()
    expect(save).toHaveBeenCalledWith({
      kind: 'assign', save: [expect.objectContaining({ actorId: 11, versionId: 1, squadId: 1, percent: 0 })], remove: [],
    }, 7)
  })

  it('opens a namesake’s personal page and edits the same schedule without changing the other person', async () => {
    seed([{ id: 25, versionId: 1, actorId: 11, role: '研发', squadId: 0, revision: 3,
      startDate: '2027-01-04', endDate: '2027-01-15', percent: 60 }])
    await render(<div className="h-[780px] p-4"><TeamMembersPage /></div>)
    await page.getByRole('grid', { name: '成员名册' }).getByRole('row', { name: /小林.*#11/ }).click()
    await expect.element(page.getByText(/待我确认/)).toBeVisible()
    await page.getByRole('button', { name: /编辑.*60%/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabelText('投入 (%)').fill('45')
    await dialog.getByRole('button', { name: '保存安排' }).click()
    expect(save).toHaveBeenCalledWith({
      kind: 'assign', remove: [], save: [expect.objectContaining({ actorId: 11, id: 25, revision: 3, percent: 45 })],
    }, 7)
    await page.getByRole('complementary', { name: '成员检视' }).getByRole('button', { name: '编辑资料' }).click()
    const profileDialog = page.getByRole('dialog', { name: '编辑资料' })
    await profileDialog.getByLabelText(/成员姓名/).fill('林测试')
    await profileDialog.getByLabelText('岗位').fill('测试、产品、测试')
    await profileDialog.getByRole('button', { name: '保存资料' }).click()
    expect(save).toHaveBeenLastCalledWith({
      kind: 'profile', actorId: 11, displayName: '林测试', jobs: ['测试', '产品'],
    }, 7)
  })

  it('previews a departure without touching the roster until confirmation', async () => {
    seed([{ id: 25, versionId: 1, actorId: 11, role: '研发', squadId: 0, revision: 3,
      startDate: '2099-01-04', endDate: '2099-01-15', percent: 60 }])
    await render(<div className="h-[780px] p-4"><TeamMembersPage /></div>)
    await page.getByRole('grid', { name: '成员名册' }).getByRole('row', { name: /小林.*#11/ }).click()
    await page.getByRole('complementary', { name: '成员检视' }).getByRole('button', { name: /移除 小林/ }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText(/V1.*60%/)).toBeVisible()
    await dialog.getByRole('button', { name: /接替成员/ }).click()
    await page.getByRole('option', { name: /小林.*#10/ }).click()
    await dialog.getByText('交给接替人').click()
    expect(save).not.toHaveBeenCalled()
    await dialog.getByRole('button', { name: '确认移除' }).click()
    expect(save).toHaveBeenCalledWith({
      kind: 'depart', actorId: 11, replacementId: 10, transferAssignments: true, date: expect.any(String),
    }, 7)
  })

  it('compares both versions across the same member row and drills into an individual cell', async () => {
    seed([
      { id: 21, versionId: 1, actorId: 11, role: '研发', squadId: 1, revision: 3, startDate: '2027-01-04', endDate: '2027-01-15', percent: 60 },
      { id: 22, versionId: 2, actorId: 11, role: '测试', squadId: 0, revision: 1, startDate: '2027-01-11', endDate: '2027-01-22', percent: 50 },
    ])
    await render(<div className="p-4"><StaffingPanel /></div>)
    const table = page.getByRole('table', { name: '成员与版本投入' })
    await expect.element(table.getByRole('button', { name: /#11.*V1/ }).getByText(/60%/)).toBeVisible()
    await table.getByRole('button', { name: /#11.*V2/ }).click()
    await expect.element(page.getByRole('button', { name: /编辑.*50%/ })).toBeVisible()
    await expect.element(page.getByRole('button', { name: /编辑.*60%/ })).not.toBeInTheDocument()
    await page.getByRole('button', { name: /2027-01-11 至 2027-01-15.*110%/ }).click()
    await expect.element(page.getByRole('button', { name: /调整 V1.*60%/ })).toBeVisible()
  })

  it('filters by the exact overload day and never offers organization writes to members', async () => {
    seed([
      { id: 21, versionId: 1, actorId: 11, role: '研发', squadId: 1, revision: 1, startDate: '2027-01-04', endDate: '2027-01-15', percent: 60 },
      { id: 22, versionId: 2, actorId: 11, role: '测试', squadId: 0, revision: 1, startDate: '2027-01-11', endDate: '2027-01-22', percent: 50 },
    ])
    useTeamStore.setState(state => ({ teams: state.teams.map(t => ({ ...t, role: 'member' })) }))
    await render(<StaffingPanel versionId={1} />)
    await expect.element(page.getByRole('button', { name: '添加安排' })).not.toBeInTheDocument()
    await page.getByRole('button', { name: /按投入状态筛选/ }).click()
    await page.getByRole('option', { name: '跨版超配' }).click()
    await page.getByLabelText('按参与日期筛选').fill('2027-01-11')
    await expect.element(page.getByRole('button', { name: /110%/ })).toBeVisible()
    await page.getByLabelText('按参与日期筛选').fill('2027-01-10')
    await expect.element(page.getByText('没有匹配的安排'), { timeout: 1500 }).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  })
})
