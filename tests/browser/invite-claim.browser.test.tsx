import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { InviteClaimDialog } from '../../components/workspace/team/invite-claim-dialog'
import { clearPendingInvite } from '../../lib/cloud/invite-session'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('InviteClaimDialog (browser)', () => {
  beforeEach(() => {
    clearPendingInvite()
    window.history.replaceState(null, '', '/?invite=inv_demo_token')
  })

  it('prompts for sign-in when unauthenticated and accepts invite when authenticated', async () => {
    const acceptSpy = vi.fn().mockResolvedValue(42)
    useTeamStore.setState({
      initialized: true,
      cloudConfigured: true,
      user: null,
      acceptInviteToken: acceptSpy,
    })

    const onJoined = vi.fn()
    const view = await render(<InviteClaimDialog onJoined={onJoined} />)

    await expect.element(page.getByText('收到团队邀请')).toBeVisible()
    await expect.element(page.getByText('请先登录云端账号')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '去登录 / 注册' })).toBeVisible()
    expect(window.location.search).toBe('')

    useTeamStore.setState({
      user: { id: 'usr_1', email: 'dev@railmark.app', name: '李四' },
    })
    await view.rerender(<InviteClaimDialog onJoined={onJoined} />)

    const nameInput = page.getByLabelText(/团队内显示名称/)
    await expect.element(nameInput).toHaveValue('李四')
    await page.getByRole('button', { name: '接受邀请并加入' }).click()

    expect(acceptSpy).toHaveBeenCalledWith('inv_demo_token', '李四')
    expect(onJoined).toHaveBeenCalledTimes(1)
  })
})
