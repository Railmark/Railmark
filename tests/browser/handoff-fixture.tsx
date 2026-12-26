import { expect, vi } from 'vitest'
import { page } from 'vitest/browser'
import { RequirementDetail } from '@/components/workspace/requirement/requirement-detail'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

export function Detail() {
  const data = useWorkspace(s => s.data)!
  return (
    <div className="h-dvh min-h-0 p-4">
      <RequirementDetail requirement={data.requirements[0]} requirements={data.requirements} projects={data.projects}
        versions={data.versions} onBack={vi.fn()} backLabel="返回需求池" onChanged={vi.fn()} onOpenRequirement={vi.fn()}
        onProject={vi.fn()} onGit={vi.fn()} />
    </div>
  )
}

export async function seed() {
  await useTeamStore.getState().bootstrap()
  await useTeamStore.getState().addPlaceholderMember('小林')
  await useTeamStore.getState().addPlaceholderMember('小周')
  const { actors } = useTeamStore.getState()
  const engineerId = actors.find(a => a.displayName === '小林')!.id
  const productActorId = actors.find(a => a.displayName === '小周')!.id
  const id = await WorkspaceAdapter.saveRequirement({
    id: 0, versionId: 0, parentId: 0, title: '退款失败允许重试', category: 'business', state: 'todo', direction: '',
    priority: 'medium', assignee: '小林', assigneeActorId: engineerId, productActorId, squadId: 0, workflowId: 0,
    labels: [], background: '', implementation: '重试入口与重复提交保护', scope: '', acceptance: '退款失败允许再次提交',
    sourceUrl: '', projects: [],
  })
  await useWorkspace.getState().reload()
  return { id, engineerId, productActorId }
}

export async function submitQuestions() {
  // Narrow Studio keeps the action inside the expanded handoff.
  const submit = page.getByRole('button', { name: '发给产品确认' })
  if (!submit.query()) await page.getByRole('button', { name: /交接详情/ }).click()
  await expect.element(submit, { timeout: 1500 }).toBeVisible()
  await submit.click()
  await page.getByLabelText('拆分摘要').fill('重试入口与重复提交保护')
  await page.getByLabelText('问题 1').fill('重试次数上限是多少？')
  await page.getByLabelText('研发建议 1').fill('最多 3 次')
  await page.getByLabelText('影响范围 1').fill('退款服务')
  await page.getByRole('button', { name: '添加问题' }).click()
  await page.getByLabelText('问题 2').fill('超限怎么办？')
  await page.getByLabelText('研发建议 2').fill('禁用按钮')
  await page.getByRole('button', { name: '提交确认请求' }).click()
  await expect.element(page.getByText('待产品确认', { exact: true }).first()).toBeVisible()
}
