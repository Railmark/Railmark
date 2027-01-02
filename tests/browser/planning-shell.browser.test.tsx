import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

test('首页全局 C 打开需求表单，保存后在需求池回读标题、业务线和正文', async ({ onTestFinished }) => {
  const workspace = useWorkspace.getState()
  const team = useTeamStore.getState()
  onTestFinished(() => {
    useWorkspace.setState(workspace)
    useTeamStore.setState(team)
  })
  await page.viewport(1280, 820)
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.element(page.getByRole('region', { name: '版本工作台' })).toBeVisible()
  expect(useWorkspace.getState().view).toBe('dashboard')
  await userEvent.keyboard('c')
  const form = page.getByRole('dialog', { name: '新建需求' })
  await form.getByRole('textbox', { name: /需求标题/ }).fill('提现进度通知')
  await form.getByRole('textbox', { name: '需求背景' }).fill('到账后及时通知商户')
  await form.getByLabelText(/业务线 \/ 方向/).fill('资金结算')
  await form.getByRole('button', { name: '创建需求' }).click()
  await expect.element(form).not.toBeInTheDocument()
  const reader = page.getByRole('article', { name: '需求详情' })
  await expect.element(reader.getByRole('heading', { name: /提现进度通知/ })).toBeVisible()
  await expect.element(reader.getByText('到账后及时通知商户', { exact: true })).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).requirements).toMatchObject([
    { title: '提现进度通知', direction: '资金结算', background: '到账后及时通知商户', versionId: 0 },
  ])
})

test('新空间收集首条需求、打开详情、返回需求池、切团队、原空间回读', async ({ onTestFinished }) => {
  const { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } = await import('@/lib/page-archetype')
  setGlobalArchetype('studio')
  onTestFinished(() => localStorage.removeItem(ARCHETYPE_GLOBAL_KEY))
  await page.viewport(1280, 820)
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  const pool = page.getByRole('button', { name: '需求池', exact: true })
  await expect.element(pool).toBeVisible()
  await expect.poll(() => !!useWorkspace.getState().data).toBe(true)
  await pool.click()
  await expect.element(page.getByRole('tab', { name: '评审队列' })).toBeVisible()
  await userEvent.keyboard('c')
  const input = page.getByRole('textbox', { name: /需求标题/ })
  await input.fill('退款失败允许重试')
  await page.getByRole('button', { name: /未归属.* 业务线$/ }).click()
  await page.getByRole('option', { name: /新建业务线/ }).click()
  await page.getByRole('textbox', { name: '新业务线名称' }).fill('支付')
  const body = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(body).toBeVisible()
  await page.elementLocator(body.element().querySelector('p')!).click()
  await userEvent.keyboard('失败时展示重试入口')
  await page.getByRole('button', { name: '创建需求', exact: true }).click()
  const row = page.getByRole('button', { name: /^审阅 .* 退款失败允许重试$/ })
  await expect.element(row).toHaveAttribute('aria-current', 'true')
  await row.hover()
  const details = page.getByRole('button', { name: '退款失败允许重试', exact: true })
  await expect.element(details).toBeVisible()
  await details.click()
  await expect.element(page.getByRole('heading', { name:'待确认事项' })).toBeVisible()
  await page.getByRole('button', { name: /返回 需求池/ }).click()
  await expect.element(row).toBeVisible()
  await useTeamStore.getState().createTeam('另一个团队', 'QA')
  await pool.click()
  await expect.element(page.getByRole('heading', { name:'需求池' })).toBeVisible()
  await expect.element(row).not.toBeInTheDocument()
  await useTeamStore.getState().selectTeam(1)
  await pool.click()
  await expect.element(row).toBeVisible()
  await expect.element(page.getByText('失败时展示重试入口', { exact: true })).toBeVisible()
  await page.screenshot({ path:'../../.vitest/review/planning-shell.png' })
})

test('无远端地址的两个项目可同时关联，改分支并仅移除其中一个', async () => {
  const { ProjectFieldset } = await import('@/components/editors/project-fieldset')
  const { useState } = await import('react')
  const projects = [7, 8].map(id => ({
    id, name: '项目' + id, sortOrder: id, defaultGroup: 'frontend', defaultBaseBranch: '', branchPrefix: '', verifyCommand: '',
    directories: [{ id: 0, projectId: id, remote: '', path: '云端仓库' }],
  }))
  function Editor() {
    const [links, setLinks] = useState<import('@/components/editors/link-draft').LinkDraft[]>([])
    return <ProjectFieldset projects={projects} requirements={[]} links={links} onChange={setLinks} error="" />
  }
  await render(<Editor />)
  for (const id of [7, 8]) {
    await page.getByRole('button', { name: /前端关联已有项目/ }).click()
    await page.getByRole('option', { name: new RegExp('项目' + id) }).click()
  }
  await page.getByRole('button', { name: '项目8 的进度与分支' }).click()
  const branch = page.getByRole('textbox', { name: /预期开发分支/ })
  await branch.fill('feat/refund')
  await page.getByRole('button', { name: '移除项目 项目7' }).click()
  await expect.element(branch).toHaveValue('feat/refund')
  await expect.element(page.getByRole('button', {name: '移除项目 项目8'})).toBeVisible()
  await expect.element(page.getByRole('button', {name: /新建分支|导入目录/})).not.toBeInTheDocument()
})
