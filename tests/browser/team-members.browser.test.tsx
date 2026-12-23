import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamMembersPage } from '@/components/workspace/team/team-members-panel'
import { useWorkspace } from '@/lib/workspace-store'
import { useTeamStore } from '@/lib/cloud/team-store'

describe('TeamMembersPage (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
    await useWorkspace.getState().reload()
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  })

  it('offers only local placeholders without generating a cloud invitation', async () => {
    await render(<div className="p-6"><TeamMembersPage /></div>)
    await page.getByRole('button', { name: '添加成员' }).click()
    await expect.element(page.getByRole('button', { name: '生成并复制邀请链接' })).not.toBeInTheDocument()
    await expect.element(page.getByText(/仅在本地/)).toBeVisible()
    await page.getByLabelText(/成员姓名/).fill('小林')
    await page.getByRole('button', { name: '添加占位成员' }).click()
    await expect.element(page.getByText('小林')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '专属邀请' })).not.toBeInTheDocument()
    expect(useTeamStore.getState().invites).toHaveLength(0)
  })

  it('keeps the invite and claim controls for cloud administrators', async () => {
    const { teams, actors, activeTeamId } = useTeamStore.getState()
    const createInvite = vi.fn(async () => ({
      id: 1, teamId: activeTeamId, token: 'test', expiresAt: '2099-01-01', role: 'member' as const,
    }))
    useTeamStore.setState({
      teams: teams.map(team => ({ ...team, source: 'cloud' })),
      actors: [...actors, { kind: 'human', id: 999, displayName: '张三', enabled: true, teamId: activeTeamId }],
    })
    vi.spyOn(useTeamStore.getState(), 'createInvite').mockImplementation(createInvite)
    await render(<TeamMembersPage />)
    await page.getByRole('button', { name: '邀请 / 添加成员' }).click()
    await page.getByText('核心交付小队').last().click()
    await page.getByRole('button', { name: '生成并复制邀请链接' }).click()
    await expect.element(page.getByText('邀请链接已就绪')).toBeVisible()
    expect(createInvite).toHaveBeenCalledWith('member', undefined, [useTeamStore.getState().squads[0].id])
    await userEvent.keyboard('{Escape}')
    await page.getByRole('button', { name: '专属邀请' }).click()
    expect(createInvite).toHaveBeenCalledWith('member', 999, [])
  })

  it('adds a local member, toggles squads and previews removal', async () => {
    await render(
      <div className="p-6">
        <TeamMembersPage />
      </div>,
    )

    await expect.element(page.getByText('1 位成员 · 1 已绑定 · 0 本地占位')).toBeVisible()

    await page.getByRole('button', { name: '添加成员' }).click()
    await page.getByLabelText(/成员姓名/).fill('张三')
    await page.getByLabelText(/邮箱/).fill('zhangsan@example.com')
    await page.getByRole('button', { name: '添加占位成员' }).click()

    await expect.element(page.getByText('张三')).toBeVisible()
    await expect.element(page.getByText('本地占位', { exact: true })).toBeVisible()
    await expect.element(page.getByText('2 位成员 · 1 已绑定 · 1 本地占位')).toBeVisible()

    await page.getByRole('button', { name: '调整 张三 所属小团队' }).click()
    await page.getByRole('listbox', { name: '张三 所属小团队' }).getByText('核心交付小队').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('核心交付小队').nth(1)).toBeVisible()

    const removeTrigger = page.getByRole('button', { name: '移除 张三' })
    await removeTrigger.click()
    const confirmDialog = page.getByRole('alertdialog', { name: '移除成员「张三」？' })
    await expect.element(confirmDialog).toBeVisible()
    await expect.element(confirmDialog.getByText('小团队 · 核心交付小队')).toBeVisible()
    await confirmDialog.getByRole('button', { name: '取消' }).click()
    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect.element(removeTrigger).toHaveFocus()
    await expect.element(page.getByText('张三')).toBeVisible()

    await removeTrigger.click()
    await page.getByRole('alertdialog', { name: '移除成员「张三」？' }).getByRole('button', { name: '确认移除' }).click()
    await expect.element(page.getByText('张三')).not.toBeInTheDocument()
    const departed = useTeamStore.getState().actors.find(a => a.displayName === '张三')
    expect(departed?.enabled).toBe(false)
    expect(useTeamStore.getState().squads[0].actorIds).not.toContain(departed?.id)
  })

  it('restores focus after Escape closes InviteMemberDialog, shows conditional squad filter, and dismisses squad popover safely', async () => {
    const teamId = useTeamStore.getState().activeTeamId
    await useTeamStore.getState().saveSquad({
      teamId,
      name: '支付研发组',
      issuePrefix: 'PAY',
      description: '支付域',
      actorIds: [],
    })

    await render(
      <div className="p-6">
        <TeamMembersPage />
      </div>,
    )

    const inviteTrigger = page.getByRole('button', { name: '添加成员' })
    await inviteTrigger.click()
    await expect.element(page.getByRole('dialog', { name: '添加成员' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog', { name: '添加成员' })).not.toBeInTheDocument()
    await expect.element(inviteTrigger).toHaveFocus()

    const squadFilter = page.getByRole('button', { name: /全部小团队/ })
    await expect.element(squadFilter).toBeVisible()
    const filterValue = squadFilter.element().querySelector('.select__value')!
    const filterInd = squadFilter.element().querySelector('.select__indicator')!
    expect(filterValue.getBoundingClientRect().right).toBeLessThanOrEqual(filterInd.getBoundingClientRect().left + 1)
    await squadFilter.click()
    await page.getByRole('option', { name: 'PAY · 支付研发组' }).click()
    await expect.element(page.getByText('没有匹配的成员')).toBeVisible()

    await page.getByRole('button', { name: '查看全部成员' }).click()
    await expect.element(page.getByRole('textbox', { name: '搜索成员' })).toHaveFocus()
    await expect.element(page.getByText('我（本地管理员）')).toBeVisible()

    const member = page.getByRole('button', { name: /查看 我（本地管理员）.*的工作/ })
    member.element().focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('heading', { name: /我（本地管理员）/ })).toHaveFocus()
    // O2 companion inspector keeps the member ledger visible side-by-side and shows KPI tiles
    await expect.element(page.getByRole('textbox', { name: '搜索成员' })).toBeVisible()
    const inspector = page.getByRole('complementary', { name: '伴随检视' })
    await expect.element(inspector).toBeVisible()
    await expect.element(inspector.getByText('当前负荷')).toBeVisible()
    await expect.element(page.getByLabelText(/当前总负荷 \d+%/)).toBeVisible()
    await page.getByRole('button', { name: '成员目录' }).click()
    await expect.element(member).toHaveFocus()

    await page.getByRole('button', { name: '调整 我（本地管理员） 所属小团队' }).click()
    const popoverListbox = page.getByRole('listbox', { name: '我（本地管理员） 所属小团队' })
    await expect.element(popoverListbox).toBeVisible()
    await popoverListbox.getByText('支付研发组').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(popoverListbox).not.toBeInTheDocument()
    await expect.element(page.getByText('支付研发组').first()).toBeVisible()
  })
})
