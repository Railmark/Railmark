import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { StaffingPanel } from '@/components/workspace/team/staffing-panel'
import { TeamBotsPage } from '@/components/workspace/team/team-bots-panel'
import { TeamMembersPage } from '@/components/workspace/team/team-members-panel'
import { TeamOrganization } from '@/components/workspace/team/team-organization'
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

  it('renders 2-tab TeamOrganization (coercing legacy team-staffing) and unified 02A Squads studio', async () => {
    const onSectionChange = vi.fn()
    const org = await render(
      <div className="h-[800px] w-full">
        <TeamOrganization section="team-staffing" onSectionChange={onSectionChange} onOpenWorkflow={vi.fn()} onOpenBots={vi.fn()} />
      </div>,
    )
    expect(onSectionChange).toHaveBeenCalledWith('team-members')
    await expect.element(page.getByRole('tab', { name: '小团队' })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '成员名册' })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '人员与版本' })).not.toBeInTheDocument()
    await org.unmount()

    await render(<div className="h-[800px] w-full"><TeamSquadsPage embedded onOpenWorkflow={vi.fn()} /></div>)
    await expect.element(page.getByRole('navigation', { name: '小团队目录' })).toBeVisible()
    await page.getByRole('navigation', { name: '小团队目录' }).getByText('资金结算').click()
    await expect.element(page.getByRole('heading', { name: '资金结算' })).toBeVisible()
    await expect.element(page.getByRole('region', { name: '编组成员' }).getByText(/均载 \d+%/)).toBeVisible()
  })

  it('renders sortable HeroUI Table and inspector for Members in island mode', async () => {
    await render(<div className="h-[800px] w-full"><TeamMembersPage embedded /></div>)
    const table = page.getByRole('grid', { name: '成员名册' })
    await expect.element(table).toBeVisible()
    const loadCol = table.getByRole('columnheader', { name: '实时总负荷' })
    await loadCol.click()
    await expect.element(loadCol).toHaveAttribute('aria-sort', 'ascending')
    await table.getByRole('row', { name: /林小满/ }).click()
    const inspector = page.getByRole('complementary', { name: '成员检视' })
    await expect.element(inspector.getByText(/林小满/)).toBeVisible()
    expect(inspector.element().getBoundingClientRect().left).toBeGreaterThan(table.element().getBoundingClientRect().right)
  })

  it('clears a keyword independently and resets the combined filters with focus intact', async () => {
    const { squads, activeTeamId } = useTeamStore.getState()
    useTeamStore.setState({ squads: [...squads, {
      id: 602, teamId: activeTeamId, name: '同城履约', issuePrefix: 'DSP', description: '', actorIds: [501],
    }] })
    await render(<div style={{ width: 965, height: 760 }}><TeamMembersPage embedded /></div>)
    const search = page.getByRole('textbox', { name: '搜索成员' })
    const tab = page.getByRole('tab', { name: /本地占位|待认领/ })
    await tab.click()
    const squad = page.getByRole('button', { name: /全部小团队/ })
    const label = squad.element().querySelector('.select__value')!
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1)
    await squad.click()
    await page.getByRole('option', { name: /DSP · 同城履约/ }).click()
    await search.fill('林小满')
    await userEvent.keyboard('{Escape}')
    await expect.element(search).toHaveValue('')
    await expect.element(tab).toHaveAttribute('aria-selected', 'true')
    await search.fill('陈默')
    await page.getByRole('button', { name: '重置全部筛选' }).click()
    await expect.element(search).toHaveFocus()
    await expect.element(search).toHaveValue('')
    await expect.element(page.getByRole('tab', { name: /全部/ })).toHaveAttribute('aria-selected', 'true')
    const grid = page.getByRole('grid', { name: '成员名册' }).element()
    const viewport = grid.closest('.table__scroll-container')!
    expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1)
    const inspector = page.getByRole('complementary', { name: '成员检视' })
    await expect.element(inspector).toBeVisible()
    expect(inspector.element().getBoundingClientRect().top).toBeGreaterThan(viewport.getBoundingClientRect().bottom)
  })

  it('keeps the member inspector in sync and respects an explicit close', async () => {
    await render(<div className="h-[800px] w-full"><TeamMembersPage embedded /></div>)
    const search = page.getByRole('textbox', { name: '搜索成员' })
    const inspector = page.getByRole('complementary', { name: '成员检视' })
    await search.fill('林小满')
    await expect.element(inspector.getByRole('heading', { name: /林小满/ })).toBeVisible()
    await search.fill('陈默')
    await expect.element(inspector.getByRole('heading', { name: /陈默/ })).toBeVisible()
    await search.fill('no match')
    await expect.element(inspector).not.toBeInTheDocument()
    await search.fill('')
    await page.getByRole('button', { name: '成员目录' }).click()
    await expect.element(inspector).not.toBeInTheDocument()
    await page.getByRole('row', { name: /林小满/ }).click()
    await expect.element(inspector.getByRole('heading', { name: /林小满/ })).toBeVisible()
  })

  it('resolves namesakes by id and assignment role, then shows all segments', async () => {
    const { actors } = useTeamStore.getState()
    const member = actors.find(a => a.id === 501)!
    useTeamStore.setState({ actors: [...actors, { ...member, id: 502 }] })
    const data = useWorkspace.getState().data!
    const planning = data.planning!
    const first = planning.assignments[0]
    useWorkspace.setState({ data: { ...data, planning: { ...planning, assignments: [
      ...planning.assignments, { ...first, id: 52, role: '交付跟进', percent: 10, startDate: '2027-01-21', endDate: '2027-01-25' },
    ] } } })
    await render(<div className="h-[800px]"><StaffingPanel standalone /></div>)
    const search = page.getByRole('searchbox', { name: '搜索人员投入' })
    await search.fill('#502')
    const grid = page.getByRole('grid', { name: '成员与版本投入' })
    await expect.element(grid.getByText(/林小满 · #502/)).toBeVisible()
    await search.fill('交付跟进')
    await expect.element(grid.getByText(/林小满 · #501/)).toBeVisible()
    await grid.getByRole('button', { name: /90%/ }).click()
    await expect.element(page.getByRole('group', { name: 'V1.0' })).toHaveFocus()
    await expect.element(page.getByText('交付跟进')).toBeVisible()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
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

  it('always renders unified horizontal F2 Tiptap workbench for Bots regardless of global archetype', async () => {
    await render(<div className="h-[800px] w-full"><TeamBotsPage onOpenWorkflow={vi.fn()} /></div>)
    await expect.element(page.getByRole('searchbox', { name: '搜索 Bot' })).toBeVisible()
    await expect.element(page.getByRole('textbox', { name: 'Bot 执行规则 Prompt' })).toBeVisible()
    await expect.element(page.getByRole('tablist', { name: '规则视图切换' })).toBeVisible()
    await expect.element(page.getByRole('toolbar', { name: '格式工具栏' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: /^保存修改/ })).not.toBeInTheDocument()

    const guardBtn = page.getByRole('button', { name: '先复述再动手' })
    await expect.element(guardBtn).toBeVisible()
    await guardBtn.click()
    await expect.element(page.getByRole('button', { name: /^保存修改/ })).toBeVisible()
    await page.getByRole('button', { name: '恢复原值', exact: true }).click()
    await expect.element(page.getByRole('button', { name: /^保存修改/ })).not.toBeInTheDocument()
  })
})
