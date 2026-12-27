import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import type { Workspace } from '@/lib/mygo'
import { makeReq, makeVersion } from './dashboard-fixture'

const empty: Workspace = {
  versions: [], requirements: [], projects: [], lastVersionId: 0, versionSortMode: 'custom', projectGrouping: false,
}
const button = (name: string) => page.getByRole('button', { name, exact: true })
async function open(data: Promise<Workspace>) {
  await page.viewport(1550, 970)
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockReturnValue(data)
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
}

it('keeps the selected page skeleton while loading, then shows a single useful empty state', async () => {
  // An existing session draft offers "继续新建" instead of the first-issue action.
  sessionStorage.clear()
  const pending = Promise.withResolvers<Workspace>()
  await open(pending.promise)
  const skeleton = () => document.querySelector('[data-skeleton-view]')?.getAttribute('data-skeleton-view')
  await button('本地项目').click()
  await expect.poll(skeleton).toBe('projects')
  await page.screenshot({ path: '../../.vitest/review/project-loading.png' })
  expect(page.getByRole('status').element().classList.contains('sr-only')).toBe(true)
  await button('需求池').click()
  await expect.poll(skeleton).toBe('pool')
  await page.screenshot({ path: '../../.vitest/review/pool-loading.png' })
  pending.resolve(empty)
  await expect.poll(skeleton).toBeUndefined()
  await expect.element(page.getByRole('heading', { name: '需求池还是空的' })).toBeVisible()
  await expect.element(button('继续新建')).not.toBeInTheDocument()
  await expect.element(button('创建第一条需求')).toBeVisible()
  await page.screenshot({ path: '../../.vitest/review/pool-empty.png' })
  await button('创建第一条需求').click()
  await expect.element(page.getByRole('textbox', { name: '需求标题' })).toBeVisible()
  await button('放弃草稿').click()
  await button('本地项目').click()
  await expect.element(button('添加第一个项目')).toBeVisible()
  await page.screenshot({ path: '../../.vitest/review/projects-empty.png' })
  await page.getByRole('link', { name: /工作区设置/ }).click()
  await expect.element(button('返回工作区')).toBeVisible()
  const header = document.querySelector('header:has(#open-workspace-settings)')!
  expect(header.querySelector('[aria-current=page]')?.textContent).toBe('工作区设置')
  expect(header.querySelector('[aria-label=当前位置]')).toBeNull()
  await button('返回工作区').click()
  await expect.element(button('添加第一个项目')).toBeVisible()
})

it('preserves the board position for two, one and zero matching risks and scrolls all issues inside', async () => {
  await open(Promise.resolve({
    ...empty,
    versions: ['订单', '支付', '商城'].map((name, i) =>
      makeVersion({ id: i + 1, name, health: i === 2 ? 'on_track' : 'at_risk' })),
    requirements: Array.from({ length: 10 }, (_, i) => makeReq({
      id: i + 1, title: '需求' + i, versionId: i < 8 ? 1 : i - 6,
      direction: i === 0 ? '核心交易' : i === 9 ? '用户增长' : '支付结算',
    })),
  }))
  await page.getByRole('tab', { name: '业务看板' }).click()
  await expect.poll(() => document.querySelector('[data-skeleton-view]')).toBeNull()
  const risks = page.getByRole('region', { name: '需关注的版本' })
  const height = () => risks.element().getBoundingClientRect().height
  const initial = height()
  const list = document.getElementById('dashboard-risk-8')!.closest<HTMLElement>('[data-risk-list]')!
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
  list.scrollTop = list.scrollHeight
  expect(list.scrollTop).toBeGreaterThan(0)
  await button('筛选业务线 核心交易').click()
  expect(risks.element().querySelectorAll('article')).toHaveLength(1)
  await page.screenshot({ path: '../../.vitest/review/filtered.png' })
  expect(height()).toBe(initial)
  await button('筛选业务线 核心交易').click()
  await button('筛选业务线 用户增长').click()
  await expect.element(button('清除业务线筛选')).toBeVisible()
  expect(height()).toBe(initial)
  await button('清除业务线筛选').click()
  expect(height()).toBe(initial)
  expect(risks.element().querySelectorAll('article')).toHaveLength(2)
})

it('returns from a team workflow to the matching team, search and trigger', async () => {
  await open(Promise.resolve(empty))
  const organization = button('组织与 Bot')
  await expect.element(organization).toBeVisible()
  if (organization.element().getAttribute('aria-expanded') === 'false') await organization.click()
  await button('团队与成员').click()
  await expect.element(page.getByRole('navigation', { name: '小团队目录' })).toBeVisible()

  const { squads, workflows } = useTeamStore.getState()
  useTeamStore.setState({ squads: [...squads, { ...squads[0], id: 301, name: '支付组', issuePrefix: 'PAY',
    defaultWorkflowId: workflows[0].id }] })
  const search = page.getByRole('searchbox', { name: '搜索小团队' })
  await search.fill('PAY')
  const trigger = button(workflows[0].name)
  await trigger.click()
  await expect.element(page.getByRole('heading', { name: '编排流', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '组织与 Bot', exact: true }).click()
  await expect.element(search).toHaveValue('PAY')
  await expect.element(page.getByRole('heading', { name: '支付组', exact: true })).toBeVisible()
  await expect.element(trigger).toHaveFocus()
})
