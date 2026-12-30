import { it, expect, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { AgentBinding, KickoffNotice } from '@/components/workspace/kickoff/agent-binding'
import { Automation } from '@/lib/mygo-automation'
import { ask } from '@/lib/kickoff/agent'
import { draftFor } from '@/lib/kickoff/draft'
import { kickoffScope } from '@/lib/kickoff/storage'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
vi.mock('@/components/automation/automation-settings-state', () => ({
  useAutomationConfiguration: () => ({
    capabilities: {
      providers: [
        { id: 'codex', available: true },
        { id: 'claude', available: true },
      ],
    },
    directProviders: [],
  }),
}))
it('requires an explicit successful Agent verification and keeps drafts separate from credentials', async () => {
  const scope = kickoffScope()
  const call = vi
    .spyOn(Automation, 'kickoffTurn')
    .mockRejectedValueOnce(new Error('请登录'))
    .mockResolvedValueOnce('a'.repeat(64))
  const open = vi.fn()
  const screen = await render(
    <>
      <KickoffNotice open={open} />
      <AgentBinding />
    </>,
  )
  await expect(ask(scope, draftFor('hello'), 'clarify')).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  await page.getByRole('button', { name: '绑定 Agent', exact: true }).click()
  expect(open).toHaveBeenCalled()
  const select = page.getByLabelText('选择开工 Agent')
  const bind = page.getByRole('button', { name: '验证并绑定' })
  await select.selectOptions('codex')
  await bind.click()
  await expect.element(page.getByText('请登录')).toBeVisible()
  await select.selectOptions('claude')
  await bind.click()
  await expect.element(page.getByText(/已绑定 · claude/)).toBeVisible()
  expect(call.mock.calls).toEqual([
    ['codex', '', ''],
    ['claude', '', ''],
  ])
  await screen.unmount()
  await render(<KickoffNotice open={open} />)
  await expect.element(page.getByRole('button', { name: '绑定 Agent', exact: true })).not.toBeInTheDocument()
  call.mockRejectedValueOnce(new Error('expired'))
  await expect(ask(scope, draftFor('hello'), 'clarify')).rejects.toThrow()
  await expect.element(page.getByRole('button', { name: '绑定 Agent', exact: true })).toBeVisible()
})
