import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamMembersPage } from '../../components/workspace/team/team-members-panel'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('TeamMembersPage (browser)', () => {
  beforeEach(async () => {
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
    await page.getByLabelText('邮箱（选填）').fill('zhangsan@example.com')
    await page.getByRole('button', { name: '添加占位成员' }).click()

    await expect.element(page.getByText('张三')).toBeVisible()
    await expect.element(page.getByText('占位待认领')).toBeVisible()
    await expect.element(page.getByText('2 位成员 · 1 已绑定 · 1 待认领')).toBeVisible()

    await page.getByRole('button', { name: '调整 张三 所属小团队' }).click()
    await page.getByText('核心交付小队').last().click()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('核心交付小队').nth(1)).toBeVisible()

    await page.getByRole('button', { name: '专属邀请' }).click()
    const invitesToggle = page.getByRole('button', { name: /有效邀请链接/ })
    await invitesToggle.click()
    await expect.element(page.getByText('认领占位：张三')).toBeVisible()

    await page.getByRole('button', { name: '移除 张三' }).click()
    await expect.element(page.getByText('张三')).not.toBeInTheDocument()
    await expect.element(page.getByText('认领占位：张三')).not.toBeInTheDocument()
  })
})
