import { expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { DashboardLoading } from '@/components/workspace/dashboard/dashboard-loading'
import { WorkspaceHeaderProvider } from '@/components/workspace/shell/workspace-header-layout'
import { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } from '@/lib/page-archetype'
import type { View } from '@/lib/types'

const pages = ['projects', 'project', 'collab', 'my-work', 'team-squads', 'team-members', 'team-staffing',
  'team-bots', 'team-workflow', 'pool', 'requirement', 'direction', 'version'] as const

function stage(view: View | 'pool', loading = true) {
  return <WorkspaceHeaderProvider>
    <div style={{ height: 720 }}>
      <DashboardLoading loading={loading} page={view}><button>Ready</button></DashboardLoading>
    </div>
  </WorkspaceHeaderProvider>
}

it('keeps route-specific placeholders contained and skips stale exits after navigation', async ({ onTestFinished }) => {
  onTestFinished(() => localStorage.removeItem(ARCHETYPE_GLOBAL_KEY))
  const result = await render(stage('projects'))
  for (const width of [1320, 390]) {
    await page.viewport(width, 800)
    for (const view of pages) {
      await result.rerender(stage(view))
      const root = result.container.querySelector<HTMLElement>(`[data-skeleton-view="${view}"]`)!
      expect(root.getAttribute('aria-hidden')).toBe('true')
      expect(root.clientHeight).toBeGreaterThan(0)
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1)
      if (width === 1320 && ['projects', 'collab', 'team-bots'].includes(view)) {
        // The initial narrow layout fills the whole viewport with the list until ResizeObserver runs.
        await expect.poll(() => root.querySelector('[data-detail-pane]')?.clientWidth ?? 0).toBeGreaterThan(440)
        expect(root.querySelector('[data-list-pane]')!.clientWidth).toBeGreaterThan(200)
      }
    }
  }
  await page.viewport(1320, 800)
  setGlobalArchetype('studio')
  await result.rerender(stage('pool'))
  const studioPool = result.container.querySelector<HTMLElement>('[data-skeleton-view="pool"]')!
  await expect.poll(() => studioPool.querySelector('[data-detail-pane]')?.clientWidth ?? 0).toBeGreaterThan(440)
  expect(studioPool.querySelector('[data-list-pane]')!.clientWidth).toBeGreaterThan(200)
  await result.rerender(stage('version', false))
  await result.rerender(stage('collab', false))
  expect(result.container.querySelector('[data-skeleton-view]')).toBeNull()
  await expect.element(page.getByRole('button', { name: 'Ready' })).toBeVisible()
})
