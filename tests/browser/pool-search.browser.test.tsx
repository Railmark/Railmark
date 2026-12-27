import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { Timeline } from '@/components/workspace/pool/timeline'
import { poolFilters, useVersionLists } from '@/components/workspace/version/version-list-state'
import type { Workspace } from '@/lib/mygo'
import { setGlobalArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'
import { makeReq, makeVersion } from './dashboard-fixture'

const version = makeVersion({ id: 1, name: 'v2.8', startDate: '2026-12-15', releaseDate: '2026-12-28' })
const data: Workspace = {
  requirements: [
    makeReq({ id: 21, key: 'OPS-21', title: '门店筛选', versionId: 1 }),
    makeReq({ id: 31, key: 'OPS-31', parentId: 21, title: '筛选条件', versionId: 1, state: 'done', plannedDate: '2026-12-21' }),
  ],
  versions: [version], projects: [], projectGrouping: false, versionSortMode: 'manual', lastVersionId: 1,
}

test.each(['studio', 'island'] as const)('%s 空搜索结果能扩大状态范围，保留子任务编号和版本筛选', async mode => {
  const lists = useVersionLists.getState()
  const workspace = useWorkspace.getState()
  setGlobalArchetype(mode)
  try {
    await page.viewport(390, 844)
    useWorkspace.setState({ data, error: '', view: 'version', versionId: 0 })
    lists.setFilters(0, { ...poolFilters, targetVersionId: 1 })
    await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
    const search = page.getByRole('textbox', { name: '搜索需求池' })
    await expect.element(search).toHaveStyle({ fontSize: '16px' })
    await search.fill('OPS-31')
    await expect.element(page.getByText('当前只搜索「未完成」的需求和子任务。')).toBeVisible()
    await page.getByRole('button', { name: '在全部状态中搜索' }).click()
    await expect.element(page.getByRole('button', { name: /审阅 OPS-21/ })).toBeVisible()
    expect(useVersionLists.getState().filters[0]).toMatchObject({ state: 'all', query: 'OPS-31', targetVersionId: 1 })
    await page.getByRole('tab', { name: '日历' }).click()
    await expect.element(page.getByRole('textbox', { name: '搜索需求池' })).toHaveStyle({ fontSize: '16px' })
    await expect.element(page.getByText('OPS-31', { exact: true })).toBeVisible()
  } finally {
    setGlobalArchetype('studio')
    useVersionLists.setState(lists)
    useWorkspace.setState(workspace)
  }
})

test('版本时间线窄栏隐藏空表头，保留每行的日期，放宽后恢复表头', async () => {
  await page.viewport(1280, 800)
  await render(<div style={{ width: 304 }}>
    <Timeline versions={[version]} value={0} plans={[]} onChange={vi.fn()} />
  </div>)
  const heading = page.getByText('起止日期')
  await expect.element(heading).not.toBeVisible()
  await expect.element(page.getByText('12/15 – 12/28')).toBeVisible()
  const chart = page.getByRole('region', { name: '安排版本' }).element()
  chart.parentElement!.style.width = '540px'
  await expect.element(heading).toBeVisible()
})
