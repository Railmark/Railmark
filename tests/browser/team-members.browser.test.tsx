import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamMembersPage } from '../../components/workspace/team/team-members-panel'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('TeamMembersPage (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  })

  it('uses unified InviteMemberDialog for invites and placeholder members, toggles squads, and cleans up on delete', async () => {
    await render(
      <div className="p-6">
        <TeamMembersPage />
      </div>,
    )

    await expect.element(page.getByText('1 位成员 · 1 已绑定 · 0 待认领')).toBeVisible()

    await page.getByRole('button', { name: '邀请 / 添加成员' }).click()
    await page.getByText('核心交付小队').last().click()
    await page.getByRole('button', { name: '生成并复制邀请链接' }).click()
    await expect.element(page.getByText('邀请链接已就绪')).toBeVisible()

    await page.getByRole('tab', { name: '添加占位成员' }).click()
    await page.getByLabelText(/成员姓名/).fill('张三')
    await page.getByLabelText(/邮箱/).fill('zhangsan@example.com')
    await page.getByRole('button', { name: '添加占位成员' }).click()

    await expect.element(page.getByText('张三')).toBeVisible()
    await expect.element(page.getByText('占位待认领')).toBeVisible()
    await expect.element(page.getByText('2 位成员 · 1 已绑定 · 1 待认领')).toBeVisible()

    await page.getByRole('button', { name: '调整 张三 所属小团队' }).click()
    await page.getByRole('listbox', { name: '张三 所属小团队' }).getByText('核心交付小队').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('核心交付小队').nth(1)).toBeVisible()

    await page.getByRole('button', { name: '专属邀请' }).click()
    const invitesToggle = page.getByRole('button', { name: /有效邀请链接/ })
    await invitesToggle.click()
    await expect.element(page.getByText('认领占位：张三')).toBeVisible()

    const removeTrigger = page.getByRole('button', { name: '移除 张三' })
    await removeTrigger.click()
    const confirmDialog = page.getByRole('alertdialog', { name: '移除成员「张三」？' })
    await expect.element(confirmDialog).toBeVisible()
    await expect.element(confirmDialog.getByText('专属认领邀请链接')).toBeVisible()
    await confirmDialog.getByRole('button', { name: '取消' }).click()
    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect.element(removeTrigger).toHaveFocus()
    await expect.element(page.getByText('张三')).toBeVisible()

    await removeTrigger.click()
    await page.getByRole('alertdialog', { name: '移除成员「张三」？' }).getByRole('button', { name: '确认移除' }).click()
    await expect.element(page.getByText('张三')).not.toBeInTheDocument()
    await expect.element(page.getByText('认领占位：张三')).not.toBeInTheDocument()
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

    const inviteTrigger = page.getByRole('button', { name: '邀请 / 添加成员' })
    await inviteTrigger.click()
    await expect.element(page.getByRole('dialog', { name: '邀请 / 添加成员' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog', { name: '邀请 / 添加成员' })).not.toBeInTheDocument()
    await expect.element(inviteTrigger).toHaveFocus()

    const squadFilter = page.getByRole('button', { name: /全部小团队/ })
    await expect.element(squadFilter).toBeVisible()
    await squadFilter.click()
    await page.getByRole('option', { name: 'PAY · 支付研发组' }).click()
    await expect.element(page.getByText('没有匹配的成员')).toBeVisible()

    await page.getByRole('button', { name: '查看全部成员' }).click()
    await expect.element(page.getByText('我（本地管理员）')).toBeVisible()

    await page.getByRole('button', { name: '调整 我（本地管理员） 所属小团队' }).click()
    const popoverListbox = page.getByRole('listbox', { name: '我（本地管理员） 所属小团队' })
    await expect.element(popoverListbox).toBeVisible()
    await popoverListbox.getByText('支付研发组').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(popoverListbox).not.toBeInTheDocument()
    await expect.element(page.getByText('支付研发组').first()).toBeVisible()
  })
})
