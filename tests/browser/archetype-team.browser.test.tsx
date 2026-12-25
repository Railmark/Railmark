import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { StaffingPanel } from '@/components/workspace/team/staffing-panel'
import { TeamBotsPage } from '@/components/workspace/team/team-bots-panel'
import { TeamMembersPage } from '@/components/workspace/team/team-members-panel'
import { TeamSquadsPage } from '@/components/workspace/team/team-squads-panel'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Version, Workspace } from '@/lib/mygo'
import { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'

const versions: Version[] = [
  { id: 1, name: 'V1.0', state: 'open', health: 'on_track', startDate: '2027-01-01', releaseDate: '2027-01-31', description: '', sortOrder: 1, pinned: false },
  { id: 2, name: 'V2.0', state: 'open', health: 'on_track', startDate: '2027-02-01', releaseDate: '2027-02-28', description: '', sortOrder: 2, pinned: false },
]

describe('Team & Bots Island HeroUI Table sorting (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1440, 900)
    window.localStorage.clear()
    window.localStorage.setItem(ARCHETYPE_GLOBAL_KEY, 'island')
    useTeamStore.setState({ initialized: false, user: null })
    await useTeamStore.getState().bootstrap()
    const state = useTeamStore.getState()
    const teamId = state.activeTeamId
    useTeamStore.setState({
      actors: [
        ...state.actors,
        { id: 501, teamId, kind: 'human', displayName: '林小满', role: 'member', jobs: ['前端'], enabled: true },
        { id: 2, teamId, kind: 'human', displayName: '陈默', role: 'admin', jobs: ['后端'], enabled: true },
      ],
      squads: [
        ...state.squads,
        { id: 601, teamId, name: '资金结算', issuePrefix: 'PAY', description: '清分核心', actorIds: [501, 2] },
      ],
    })
    const data: Workspace = {
      versions, lastVersionId: 1, versionSortMode: 'manual', projectGrouping: false,
      projects: [], requirements: [],
      planning: {
        revision: 1, handoffs: [], goals: [], lines: [],
        assignments: [
          { id: 1, versionId: 1, actorId: 501, role: '前端', squadId: 601, revision: 1, startDate: '2027-01-02', endDate: '2027-01-20', percent: 80 },
          { id: 2, versionId: 2, actorId: 2, role: '后端', squadId: 601, revision: 1, startDate: '2027-02-02', endDate: '2027-02-20', percent: 40 },
        ],
      },
    }
    useWorkspace.setState({ data })
    setGlobalArchetype('island')
  })

  it('renders sortable HeroUI Table and inspector for Squads in island mode', async () => {
    await render(<div className="h-[800px] w-full"><TeamSquadsPage embedded onOpenWorkflow={vi.fn()} /></div>)
    const table = page.getByRole('grid', { name: '小团队列表' })
    await expect.element(table).toBeVisible()
    const col = table.getByRole('columnheader', { name: '小团队与职责' })
    await expect.element(col).toHaveAttribute('aria-sort', 'ascending')
    await col.click()
    await expect.element(col).toHaveAttribute('aria-sort', 'descending')
    await table.getByText('资金结算').click()
    await expect.element(page.getByRole('complementary', { name: '小团队检视' }).getByText('资金结算')).toBeVisible()
  })

  it('renders sortable HeroUI Table and inspector for Members in island mode', async () => {
    await render(<div className="h-[800px] w-full"><TeamMembersPage embedded /></div>)
    const table = page.getByRole('grid', { name: '成员名册' })
    await expect.element(table).toBeVisible()
    const loadCol = table.getByRole('columnheader', { name: '实时总负荷' })
    await loadCol.click()
    await expect.element(loadCol).toHaveAttribute('aria-sort', 'ascending')
    await table.getByRole('row', { name: /林小满/ }).click()
    await expect.element(page.getByRole('complementary', { name: '成员检视' }).getByText(/林小满/)).toBeVisible()
  })

  it('renders sortable HeroUI Table and inspector for Staffing in island mode', async () => {
    await render(<div className="h-[800px] w-full"><StaffingPanel standalone /></div>)
    const table = page.getByRole('grid', { name: '成员与版本投入' })
    await expect.element(table).toBeVisible()
    const totalCol = table.getByRole('columnheader', { name: '总负荷' })
    await expect.element(totalCol).toHaveAttribute('aria-sort', 'descending')
    await totalCol.click()
    await expect.element(totalCol).toHaveAttribute('aria-sort', 'ascending')
    await expect.element(page.getByRole('complementary', { name: '投入检视' })).toBeVisible()
  })

  it('renders sortable HeroUI Table and floating editor tray for Bots in island mode', async () => {
    await render(<div className="h-[800px] w-full"><TeamBotsPage onOpenWorkflow={vi.fn()} /></div>)
    const table = page.getByRole('grid', { name: 'Bot 机器列表' })
    await expect.element(table).toBeVisible()
    const nameCol = table.getByRole('columnheader', { name: 'Bot 与角色定位' })
    await expect.element(nameCol).toHaveAttribute('aria-sort', 'ascending')
    await nameCol.click()
    await expect.element(nameCol).toHaveAttribute('aria-sort', 'descending')
    const inspector = page.getByRole('complementary', { name: 'Bot 检视与编辑' })
    await expect.element(inspector).toBeVisible()
    await expect.poll(() => table.element().querySelectorAll('tr[data-selected="true"]').length).toBe(1)

    const nameInput = inspector.getByRole('textbox', { name: 'Bot 名称' })
    const originalName = (nameInput.element() as HTMLInputElement).value
    await nameInput.fill(`${originalName} 草稿`)
    await table.getByRole('row').nth(2).click()
    await expect.element(page.getByText('其他 1 台 Bot 含未保存草稿')).toBeVisible()
    await page.getByRole('button', { name: '恢复全部草稿' }).click()
    await expect.element(page.getByText('其他 1 台 Bot 含未保存草稿')).not.toBeInTheDocument()

    await inspector.getByRole('button', { name: /已启用|已停用/ }).click()
    await expect.element(inspector.getByRole('button', { name: '已停用' })).toHaveAttribute('data-tone', 'off')
    await inspector.getByRole('button', { name: '已停用' }).click()

    await inspector.getByRole('button', { name: /Skills \(/ }).click()
    await expect.element(page.getByRole('dialog', { name: '挂载 Skills 与社区检索' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await page.getByRole('searchbox', { name: '搜索 Bot' }).fill('no-such-bot-xyz')
    await expect.element(page.getByText('当前筛选下没有匹配的 Bot')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选', exact: true }).click()
    await expect.element(table).toBeVisible()
    await expect.poll(() => table.element().querySelectorAll('tr[data-selected="true"]').length).toBe(1)
  })
})
