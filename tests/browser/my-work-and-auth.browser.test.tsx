import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { WorkspaceHeaderProvider } from '@/components/workspace/shell/workspace-header-layout'
import { WorkspaceToolbar } from '@/components/workspace/shell/workspace-toolbar'
import { Sidebar } from '@/components/workspace/sidebar/sidebar'
import { AuthDialog } from '@/components/workspace/team/auth-dialog'
import { MyWorkPage } from '@/components/workspace/team/my-work-page'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollab } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'
import { setAppLocale } from '@/lib/i18n'
import { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } from '@/lib/page-archetype'
import type { Workspace } from '@/lib/mygo'
import { encodeHandoffSource } from '@/lib/planning/handoff'
import { useWorkspace } from '@/lib/workspace-store'

function makeWorkspace(actorId: number, displayName: string): Workspace {
  const req10 = {
    id: 10, key: 'RM-10', title: '完成个人工作台', state: 'in_progress', priority: 'high', versionId: 1,
    parentId: 0, assignee: displayName, assigneeActorId: actorId, engineerId: actorId, productActorId: actorId,
    background: '重构双栏个人执行舱并支持就地推进状态。', implementation: '', scope: '',
    acceptance: '- [x] 双栏队列与执行舱联动\n- [ ] 状态切换零跳动',
    direction: '', plannedDate: '2026-12-24', sortOrder: 1, revision: 3, squadId: 1, workflowId: 0,
    category: 'feature', labels: [], sourceUrl: '', updatedAt: '2026-12-26T10:00:00Z', latestLog: '已完成 W1 原型确认',
    projects: [{ directoryId: 11, projectId: 5, projectName: 'railmark-web', path: '/tmp/web', group: 'frontend', state: 'in_progress', branch: 'feat/w1-my-work', baseBranch: 'main', pushTarget: 'origin', conflicts: [] }],
  }
  const req11 = {
    id: 11, key: 'RM-11', title: '确认交接验收方案', state: 'todo', priority: 'medium', versionId: 1,
    parentId: 0, assignee: displayName, assigneeActorId: actorId, engineerId: actorId, productActorId: actorId,
    background: '待研发接手并继续开发。', implementation: '', scope: '', acceptance: '',
    direction: '', plannedDate: '2026-12-28', sortOrder: 2, revision: 2, squadId: 1, workflowId: 0,
    category: 'feature', labels: [], sourceUrl: '', updatedAt: '2026-12-26T10:00:00Z', latestLog: '', projects: [],
  }
  const req12 = {
    id: 12, key: 'RM-12', title: '补齐双母版键盘流', state: 'in_progress', priority: 'medium', versionId: 1,
    parentId: 0, assignee: displayName, assigneeActorId: actorId, engineerId: actorId, productActorId: actorId,
    background: '在个人工作台中原地推进需求状态。', implementation: '', scope: '', acceptance: '',
    direction: '', plannedDate: '2026-12-29', sortOrder: 3, revision: 4, squadId: 1, workflowId: 0,
    category: 'feature', labels: [], sourceUrl: '', updatedAt: '2026-12-26T10:00:00Z', latestLog: '', projects: [],
  }
  const snapshot11 = encodeHandoffSource({ ...req11, children: [] } as never)
  return {
    versions: [{ id: 1, name: 'v1.0', state: 'open', startDate: '2026-12-01', releaseDate: '2026-12-30', health: 'on_track', description: '', pinned: false, sortOrder: 1, revision: 1 }],
    requirements: [req10, req11, req12] as unknown as Workspace['requirements'],
    projects: [{ id: 5, name: 'railmark-web', sortOrder: 1, defaultGroup: 'frontend', defaultBaseBranch: 'main', branchPrefix: 'feat/', verifyCommand: '', directories: [] }],
    lastVersionId: 1,
    projectGrouping: false,
    versionSortMode: 'custom',
    planning: {
      revision: 7, lines: [], goals: [],
      assignments: [{ id: 1, revision: 1, versionId: 1, actorId, squadId: 1, role: '前端', startDate: '2026-12-01', endDate: '2026-12-30', percent: 60 }],
      handoffs: [{
        requirementId: 11, revision: 2, summary: '接口字段已确认完毕', reason: '可进入实现阶段',
        questions: [{ id: 'q1', revision: 1, question: '状态变更是否原地生效？', clause: '§2.1', suggestion: '', impact: '', required: true, answer: '是，原地更新并提示状态变化。' }],
        status: 'confirmed', productActorId: actorId, engineerId: actorId, actorId, actorName: displayName,
        action: 'confirm', snapshot: snapshot11, createdAt: '2026-12-26T09:00:00Z', local: false,
      }],
    },
  } as unknown as Workspace
}

function makeGateSession(actorId: number): CollabSession {
  return {
    id: 'sess-gate-1', requirementId: 10, requirementKey: 'RM-10', name: '验收个人工作台 W1',
    workflowId: 1, stages: [{ id: 's1', title: '最终验收', actorId, slot: 'acceptance' }],
    stageIndex: 0, status: 'blocked',
    gate: { id: 'g-1', kind: 'acceptance', ownerActorId: actorId, reason: '请确认 W1 交互与正式文案无误' },
    messages: [{ id: 'm1', type: 'summary', actorId, stageIndex: 0, text: '所有自测用例均已通过。', createdAt: '2026-12-26T10:00:00Z' }],
    docs: [], comments: [], assets: [],
    updatedAt: new Date(Date.now() - 12 * 60_000).toISOString(), revision: 1,
  } as unknown as CollabSession
}

describe('MyWorkPage dual archetype & AuthDialog V3 (browser)', () => {
  beforeEach(async () => {
    setAppLocale('zh-CN')
    await page.viewport(1280, 820)
    localStorage.clear()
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

  it('renders deduplicated dual-column studio with unified req.title, capacity popover, state update, and handoff accept', async ({ onTestFinished }) => {
    setGlobalArchetype('studio')
    onTestFinished(() => localStorage.removeItem(ARCHETYPE_GLOBAL_KEY))
    const state = useTeamStore.getState()
    const myActor = state.actors.find(a => a.kind === 'human')!
    const squad = state.squads[0]
    const data = makeWorkspace(myActor.id, myActor.displayName)
    const updateSpy = vi.fn().mockResolvedValue(undefined)
    const planSpy = vi.fn().mockResolvedValue(undefined)
    useWorkspace.setState({ data, updateRequirementState: updateSpy, plan: planSpy })
    const prevCollab = useCollab.getState()
    onTestFinished(() => useCollab.setState(prevCollab, true))
    useCollab.setState({ key: scopeKey(), sessions: [makeGateSession(myActor.id)] })
    const onOpenReq = vi.fn()
    const onOpenSquad = vi.fn()
    const onGit = vi.fn()

    await render(
      <SidebarProvider>
        <WorkspaceHeaderProvider>
          <div style={{ height: '780px', width: '100%', display: 'flex', flexDirection: 'column' }}>
            <WorkspaceToolbar
              area="我的工作" details={false} onHome={vi.fn()} onSearch={vi.fn()}
              loaded settingsOpen={false} onSettings={vi.fn()}
            />
            <MyWorkPage
              data={data} onOpenRequirement={onOpenReq} onOpenSquad={onOpenSquad}
              onOpenTeam={vi.fn()} onGit={onGit}
            />
          </div>
        </WorkspaceHeaderProvider>
      </SidebarProvider>,
    )

    expect(document.body.textContent ?? '').not.toContain('拍板')

    const allTab = page.getByRole('tab', { name: /全部事项/ })
    await expect.element(allTab).toBeVisible()
    await expect.element(page.getByRole('tab', { name: /待我处理/ })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: /进行中/ })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: /跟进验收/ })).toBeVisible()

    // RM-10 is deduplicated across buckets and uses req.title as heading; session.name appears in stage body.
    expect(document.querySelectorAll('[aria-current], button')).toBeTruthy()
    await expect.element(page.getByRole('heading', { name: '完成个人工作台' })).toBeVisible()
    await expect.element(page.getByText('验收个人工作台 W1')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '前往协作处理' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: /RM-10/ })).toHaveLength(1)

    await page.getByRole('button', { name: /railmark-web/ }).click()
    expect(onGit).toHaveBeenCalledTimes(1)

    // Capacity capsule opens anchored popover without layout shift & jumps to joined squad.
    const capBtn = page.getByRole('button', { name: /当前总负荷 60%/ })
    await expect.element(capBtn).toBeVisible()
    const beforeRect = document.querySelector('[data-list-pane]')!.getBoundingClientRect()
    await capBtn.click()
    await expect.element(page.getByRole('dialog', { name: '个人负荷与排期' })).toBeVisible()
    const afterRect = document.querySelector('[data-list-pane]')!.getBoundingClientRect()
    expect(Math.abs(afterRect.top - beforeRect.top)).toBeLessThanOrEqual(1)
    if (squad) {
      await page.getByRole('button', { name: new RegExp(squad.name) }).click()
      expect(onOpenSquad).toHaveBeenCalledWith(squad.id)
    }

    // Confirmed handoff item -> in-place accept & continue.
    await page.getByRole('button', { name: /交接就绪.*RM-11/ }).click()
    await expect.element(page.getByRole('button', { name: '确认接手并继续' })).toBeVisible()
    await page.getByRole('button', { name: '确认接手并继续' }).click()
    expect(planSpy).toHaveBeenCalledWith(
      { kind: 'handoff', action: 'continue', requirementId: 11, expectedRound: 2 },
      7,
    )
    await expect.element(page.getByText('已确认接手：RM-11')).toBeVisible()

    // Select RM-12 requirement from queue, advance state in-place, and open details.
    await page.getByRole('button', { name: /RM-12.*补齐双母版键盘流/ }).click()
    await expect.element(page.getByText('在个人工作台中原地推进需求状态。')).toBeVisible()
    await page.getByRole('button', { name: '提交评审' }).click()
    expect(updateSpy).toHaveBeenCalledWith(12, 'in_review', 4)
    await expect.element(page.getByText('状态已更新：RM-12 → 待评审')).toBeVisible()

    await page.getByRole('button', { name: '打开需求详情' }).click()
    expect(onOpenReq).toHaveBeenCalledTimes(1)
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
