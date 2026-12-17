import { expect, it, vi, beforeEach } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { seed, submitQuestions } from './handoff-fixture'
import { useWorkspace } from '../../lib/workspace-store'
import { useTeamStore } from '../../lib/cloud/team-store'
import { WorkspaceApp } from '../../components/workspace/shell/workspace-app'
import { loadLocalTeamSnapshot } from '../../lib/cloud/local-team-store'

vi.mock(import('../../lib/cloud/team-repository'), async (original) => ({
  ...(await original()),
  createCloudTeam: vi.fn(async () => {
    throw new Error('unexpected cloud write')
  }),
}))

const btn = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
beforeEach(async () => {
  sessionStorage.clear()
  await page.viewport(1280, 850)
})
it.each(['answer', 'return'] as const)(
  'cancels creation before any workspace write and retains the unsaved %s',
  async (kind) => {
    const { id } = await seed()
    await render(
      <div className="h-dvh">
        <WorkspaceApp />
      </div>,
    )
    await expect.element(btn('需求池')).toBeVisible()
    useWorkspace.getState().openRequirement(id, 0)
    await submitQuestions()
    await page.getByLabelText('产品结论 1').fill('现有结论草稿')
    if (kind === 'return') {
      await btn('退回补充').click()
      await page.getByText('补充问题 2').click()
      await page.getByLabelText('退回原因').fill('需要补充跨境规则')
    }
    const before = loadLocalTeamSnapshot()
    const original = useTeamStore.getState().activeTeamId
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await btn(/工作空间：个人研发空间/).click()
    await page.getByText('新建工作空间', { exact: true }).click()
    await page.getByRole('textbox', { name: /工作空间名称/ }).fill('不应创建')
    await btn('创建工作空间').click()
    await expect.poll(() => confirm.mock.calls.length, { timeout: 1000 }).toBe(1)
    expect(useTeamStore.getState().activeTeamId).toBe(original)
    expect(loadLocalTeamSnapshot()).toEqual(before)
    await expect.element(page.getByLabelText('产品结论 1')).toHaveValue('现有结论草稿')
    if (kind === 'return') {
      await expect.element(page.getByLabelText('退回原因')).toHaveValue('需要补充跨境规则')
      await expect.element(page.getByRole('checkbox', { name: '补充问题 2' })).toBeChecked()
    }
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    confirm.mockReturnValue(true)
    await btn(/工作空间：个人研发空间/).click()
    await page.getByText('新建工作空间', { exact: true }).click()
    await page.getByRole('textbox', { name: /工作空间名称/ }).fill('确认创建')
    await btn('创建工作空间').click()
    await expect.element(btn(/工作空间：确认创建/)).toBeVisible()
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(loadLocalTeamSnapshot().teams).toHaveLength(before.teams.length + 1)
  },
)

it('does not start cloud workspace creation when the local leave prompt is declined', async () => {
  const { createCloudTeam } = await import('../../lib/cloud/team-repository')
  const initial = useTeamStore.getState()
  const before = initial.activeTeamId
  const { unmount } = await render(<form data-workspace-dirty="true" />)
  try {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    useTeamStore.setState({ cloudConfigured: true, user: { id: 'qa', name: '测试', email: '' } })
    await useTeamStore.getState().createTeam('不应创建', 'TEST')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(createCloudTeam).not.toHaveBeenCalled()
    expect(useTeamStore.getState().activeTeamId).toBe(before)
  } finally {
    await unmount()
    useTeamStore.setState(initial)
  }
})
