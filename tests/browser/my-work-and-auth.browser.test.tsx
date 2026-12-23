import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { Sidebar } from '@/components/workspace/sidebar/sidebar'
import { AuthDialog } from '@/components/workspace/team/auth-dialog'
import { MyWorkPage } from '@/components/workspace/team/my-work-page'
import { useTeamStore } from '@/lib/cloud/team-store'
import { setAppLocale } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'

function makeWorkspace(actorId: number, displayName: string): Workspace {
  return {
    versions: [{ id: 1, name: 'v1.0', state: 'open', startDate: '2026-12-01', releaseDate: '2026-12-30', health: 'on_track', description: '', pinned: false, sortOrder: 1, revision: 1 }],
    requirements: [{
      id: 10, key: 'RM-10', title: '完成个人工作台', state: 'in_progress', priority: 'high', versionId: 1,
      parentId: 0, assignee: displayName, assigneeActorId: actorId, description: '', direction: '',
      plannedDate: '2026-12-24', sortOrder: 1, revision: 1, projects: [], logs: [], deliveries: [],
    }] as unknown as Workspace['requirements'],
    projects: [],
    lastVersionId: 1,
    projectGrouping: false,
    versionSortMode: 'custom',
    planning: {
      revision: 1,
      assignments: [{ id: 1, revision: 1, versionId: 1, actorId, squadId: 1, role: '前端', startDate: '2026-12-01', endDate: '2026-12-30', percent: 60 }],
      handoffs: [],
    },
  } as unknown as Workspace
}

describe('MyWorkPage & AuthDialog V3 (browser)', () => {
  beforeEach(async () => {
    setAppLocale('zh-CN')
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false, cloudConfigured: false, user: null })
    await useTeamStore.getState().bootstrap()
  })

  it('navigates to 我的工作 from Sidebar', async () => {
    const onMyWork = vi.fn()
    await render(
      <SidebarProvider>
        <Sidebar versions={[]} versionId={0} view="dashboard"
          onDashboard={vi.fn()} onMyWork={onMyWork} onDirection={vi.fn()} onNewDirection={vi.fn()}
          onVersion={vi.fn()} onNewVersion={vi.fn()} onEditVersion={vi.fn()} onProjects={vi.fn()} onTeamSection={vi.fn()} />
      </SidebarProvider>,
    )
    const btn = page.getByRole('button', { name: '我的工作' })
    await expect.element(btn).toBeVisible()
    await btn.click()
    expect(onMyWork).toHaveBeenCalledTimes(1)
  })

  it('renders MyWorkPage sections, capacity KPI, and jumps to joined squad', async () => {
    const state = useTeamStore.getState()
    const myActor = state.actors.find(a => a.kind === 'human')!
    const squad = state.squads[0]
    const data = makeWorkspace(myActor.id, myActor.displayName)
    useWorkspace.setState({ data })
    const onOpenReq = vi.fn()
    const onOpenSquad = vi.fn()

    await render(
      <MyWorkPage data={data} onOpenRequirement={onOpenReq} onOpenSquad={onOpenSquad} onOpenTeam={vi.fn()} />,
    )

    await expect.element(page.getByText('当前总负荷 60%')).toBeVisible()
    await expect.element(page.getByText('完成个人工作台')).toBeVisible()
    await expect.element(page.getByRole('complementary', { name: '个人负荷与编组' })).toBeVisible()
    await page.getByRole('button', { name: /完成个人工作台/ }).click()
    expect(onOpenReq).toHaveBeenCalledTimes(1)
    if (squad) {
      await page.getByRole('button', { name: new RegExp(squad.name) }).click()
      expect(onOpenSquad).toHaveBeenCalledWith(squad.id)
    }
  })

  it('keeps AuthDialog tabs 1:1 symmetric and OAuth full-width in zh-CN & en', async () => {
    useTeamStore.setState({ cloudConfigured: true, user: null })
    const { rerender } = await render(<AuthDialog open onClose={vi.fn()} />)

    const checkSymmetry = () => {
      const loginTab = document.querySelector<HTMLElement>('[role="tab"]:first-of-type')!
      const regTab = document.querySelector<HTMLElement>('[role="tab"]:last-of-type')!
      expect(Math.abs(loginTab.getBoundingClientRect().width - regTab.getBoundingClientRect().width)).toBeLessThanOrEqual(2)
      const gh = page.getByRole('button', { name: /GitHub/ }).element()
      const gg = page.getByRole('button', { name: /Google/ }).element()
      expect(Math.abs(gh.getBoundingClientRect().width - gg.getBoundingClientRect().width)).toBeLessThanOrEqual(2)
    }

    await expect.element(page.getByText('或使用邮箱账号')).toBeVisible()
    checkSymmetry()

    const toggle = page.getByRole('button', { name: '显示密码' })
    await toggle.click()
    await expect.element(page.getByRole('button', { name: '隐藏密码' })).toBeVisible()
    expect(document.getElementById('auth-login-pass')?.getAttribute('type')).toBe('text')

    setAppLocale('en-US')
    await rerender(<AuthDialog open onClose={vi.fn()} />)
    await expect.element(page.getByRole('tab', { name: /Email sign-in|Sign in/i })).toBeVisible()
    checkSymmetry()
  })
})
