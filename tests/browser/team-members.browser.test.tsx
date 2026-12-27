import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamMembersPage } from '@/components/workspace/team/team-members-panel'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'

describe('TeamMembersPage (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
    await useWorkspace.getState().reload()
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  })

  it('offers only local placeholders without generating a cloud invitation', async () => {
    await render(<div className="h-[780px] p-6"><TeamMembersPage /></div>)
    await page.getByRole('button', { name: '添加成员' }).click()
    await expect.element(page.getByRole('button', { name: '生成并复制邀请链接' })).not.toBeInTheDocument()
    await expect.element(page.getByText(/仅在本地/)).toBeVisible()
    await page.getByLabelText(/成员姓名/).fill('小林')
    await page.getByRole('button', { name: '添加占位成员' }).click()
    await expect.element(page.getByRole('grid', { name: '成员名册' }).getByText('小林')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '专属邀请' })).not.toBeInTheDocument()
    expect(useTeamStore.getState().invites).toHaveLength(0)
  })

  it('keeps cloud invites in a 0px-shift anchored popover and issues exclusive claims', async () => {
    const { teams, actors, activeTeamId } = useTeamStore.getState()
    const createInvite = vi.fn(async () => ({
      id: 1, teamId: activeTeamId, token: 'test', expiresAt: '2099-01-01', role: 'member' as const,
    }))
    useTeamStore.setState({
      teams: teams.map(team => ({ ...team, source: 'cloud' })),
      actors: [...actors, { kind: 'human', id: 999, displayName: '张三', enabled: true, teamId: activeTeamId }],
      invites: [{ id: 10, teamId: activeTeamId, token: 'pending-tok', expiresAt: '2099-01-01', role: 'member', targetName: '张三' }],
    })
    vi.spyOn(useTeamStore.getState(), 'createInvite').mockImplementation(createInvite)
    await render(<div className="h-[780px]"><TeamMembersPage embedded /></div>)

    const grid = page.getByRole('grid', { name: '成员名册' })
    await expect.element(grid).toBeVisible()
    const beforeTop = grid.element().getBoundingClientRect().top
    await page.getByRole('button', { name: /待接受邀请/ }).click()
    const invDialog = page.getByRole('dialog', { name: '待接受邀请' })
    await expect.element(invDialog).toBeVisible()
    expect(Math.abs(grid.element().getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(1)
    await userEvent.keyboard('{Escape}')
    await expect.element(invDialog).not.toBeInTheDocument()

    await page.getByRole('button', { name: '邀请 / 添加成员' }).click()
    await page.getByText('核心交付小队').last().click()
    await page.getByRole('button', { name: '生成并复制邀请链接' }).click()
    await expect.element(page.getByText('邀请链接已就绪')).toBeVisible()
    expect(createInvite).toHaveBeenCalledWith('member', undefined, [useTeamStore.getState().squads[0].id])
    await userEvent.keyboard('{Escape}')

    await grid.getByRole('row', { name: /张三/ }).getByRole('button', { name: '专属邀请' }).click()
    expect(createInvite).toHaveBeenCalledWith('member', 999, [])
  })

  it('adds a local member, toggles squads, groups active work by business line / version, and previews removal', async () => {
    const teamId = useTeamStore.getState().activeTeamId
    const owner = useTeamStore.getState().actors.find(a => a.kind === 'human')!
    const current = useWorkspace.getState().data!
    useWorkspace.setState({
      data: {
        ...current,
        versions: [{ id: 11, name: 'V2.8', state: 'open', health: 'on_track', startDate: '2027-01-01', releaseDate: '2027-01-31', description: '', sortOrder: 1, pinned: false }],
        requirements: [
          {
            id: 701, parentId: 0, versionId: 11, state: 'in_progress', title: '结算对账优化', key: 'PAY-1',
            assigneeActorId: owner.id, assignee: owner.displayName, priority: 'high', category: 'business',
            direction: '资金结算', squadId: 0, workflowId: 0, labels: [], sortOrder: 1,
            background: '', implementation: '', scope: '', acceptance: '', sourceUrl: '', projects: [], updatedAt: '', latestLog: '',
          },
        ],
        planning: {
          revision: current.planning?.revision ?? 0, handoffs: [], goals: [], lines: [],
          assignments: [
            { id: 81, versionId: 11, actorId: owner.id, role: '研发', squadId: 0, revision: 1, startDate: '2027-01-02', endDate: '2027-01-20', percent: 65 },
          ],
        },
      },
    })
    await render(<div className="h-[780px] p-4"><TeamMembersPage /></div>)

    const grid = page.getByRole('grid', { name: '成员名册' })
    const inspector = page.getByRole('complementary', { name: '成员检视' })
    await expect.element(inspector.getByText('资金结算')).toBeVisible()
    await expect.element(inspector.getByText('结算对账优化')).toBeVisible()
    await inspector.getByRole('tab', { name: '按版本' }).click()
    await expect.element(inspector.getByText('V2.8').first()).toBeVisible()

    // Inspector tray header right-alignment (#419)
    const trayRect = inspector.element().getBoundingClientRect()
    const closeRect = inspector.getByRole('button', { name: '成员目录' }).element().getBoundingClientRect()
    expect(trayRect.right - closeRect.right).toBeLessThanOrEqual(24)

    // 0px shift on 编辑资料 anchored popover
    const loadSection = inspector.getByRole('region', { name: '版本负荷' })
    const loadTopBefore = loadSection.element().getBoundingClientRect().top
    await inspector.getByRole('button', { name: '编辑资料' }).click()
    const profileDialog = page.getByRole('dialog', { name: '编辑资料' })
    await expect.element(profileDialog).toBeVisible()
    expect(Math.abs(loadSection.element().getBoundingClientRect().top - loadTopBefore)).toBeLessThanOrEqual(1)
    await userEvent.keyboard('{Escape}')
    await expect.element(profileDialog).not.toBeInTheDocument()

    // Anti-line-wrap pill height guardrail <= 30px
    const pills = document.querySelectorAll('[class*="statusPill"], [class*="prefixPill"]')
    expect(pills.length).toBeGreaterThan(0)
    for (const pill of pills) {
      expect(pill.getBoundingClientRect().height).toBeLessThanOrEqual(30)
    }

    await page.getByRole('button', { name: '添加成员' }).click()
    await page.getByLabelText(/成员姓名/).fill('张三')
    await page.getByLabelText(/邮箱/).fill('zhangsan@example.com')
    await page.getByRole('button', { name: '添加占位成员' }).click()

    await expect.element(grid.getByText('张三')).toBeVisible()
    await expect.element(page.getByText('2 位成员 · 1 已绑定 · 1 本地占位')).toBeVisible()

    await grid.getByRole('row', { name: /张三/ }).click()
    await inspector.getByRole('button', { name: '调整 张三 所属小团队' }).click()
    await page.getByRole('listbox', { name: '张三 所属小团队' }).getByText('核心交付小队').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(inspector.getByText(/核心交付小队/)).toBeVisible()

    const removeTrigger = inspector.getByRole('button', { name: '移除 张三' })
    await removeTrigger.click()
    const confirmDialog = page.getByRole('alertdialog', { name: '移除成员「张三」？' })
    await expect.element(confirmDialog).toBeVisible()
    await expect.element(confirmDialog.getByText('小团队 · 核心交付小队')).toBeVisible()
    await confirmDialog.getByRole('button', { name: '取消' }).click()
    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect.element(removeTrigger).toHaveFocus()

    await removeTrigger.click()
    await page.getByRole('alertdialog', { name: '移除成员「张三」？' }).getByRole('button', { name: '确认移除' }).click()
    await expect.element(grid.getByText('张三')).not.toBeInTheDocument()
    const departed = useTeamStore.getState().actors.find(a => a.teamId === teamId && a.displayName === '张三')
    expect(departed?.enabled).toBe(false)
    expect(useTeamStore.getState().squads[0].actorIds).not.toContain(departed?.id)
  })

  it('restores focus after Escape closes InviteMemberDialog and shows conditional squad filter', async () => {
    const teamId = useTeamStore.getState().activeTeamId
    await useTeamStore.getState().saveSquad({
      teamId, name: '支付研发组', issuePrefix: 'PAY', description: '支付域', actorIds: [],
    })

    await render(<div className="h-[780px] p-4"><TeamMembersPage /></div>)

    const inviteTrigger = page.getByRole('button', { name: '添加成员' })
    await inviteTrigger.click()
    await expect.element(page.getByRole('dialog', { name: '添加成员' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog', { name: '添加成员' })).not.toBeInTheDocument()
    await expect.element(inviteTrigger).toHaveFocus()

    const squadFilter = page.getByRole('button', { name: /全部小团队/ })
    await expect.element(squadFilter).toBeVisible()
    await squadFilter.click()
    await page.getByRole('option', { name: 'PAY · 支付研发组' }).click()
    await expect.element(page.getByText('没有匹配的成员')).toBeVisible()

    await page.getByRole('button', { name: '查看全部成员' }).click()
    await expect.element(page.getByRole('textbox', { name: '搜索成员' })).toHaveFocus()
    await expect.element(page.getByRole('complementary', { name: '成员检视' })).toBeVisible()
  })
})
