import { beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementEditor } from '@/components/editors/requirement-editor'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'

beforeEach(async () => {
  await useTeamStore.getState().bootstrap()
  await page.viewport(1280, 860)
})

it('requires a line and body but no release or repository', async () => {
  const onSaved = vi.fn()
  await render(<RequirementEditor versionId={0} projects={[]} versions={[]} requirements={[]}
    onClose={vi.fn()} onSaved={onSaved} />)
  await page.getByRole('textbox', { name: /需求标题/ }).fill('退款失败允许重试')
  await expect.element(page.getByText('待排期').first()).toBeVisible()
  await page.getByRole('button', { name: '创建需求' }).click()
  expect(onSaved).not.toHaveBeenCalled()
  await page.getByRole('textbox', { name: '需求背景' }).fill('订单详情页支持重试')
  await page.getByLabelText(/业务线 \/ 方向/).fill('支付结算')
  await page.getByRole('button', { name: '创建需求' }).click()
  await expect.poll(() => onSaved.mock.calls.length).toBe(1)
  const { requirements } = await WorkspaceAdapter.loadWorkspace()
  expect(requirements).toMatchObject([{ title: '退款失败允许重试', versionId: 0, projects: [] }])
  expect(onSaved).toHaveBeenCalledWith(requirements[0].id, 0)
})

it('assigns the second namesake, a separate product signer and a calendar date', async () => {
  const { addPlaceholderMember } = useTeamStore.getState()
  await addPlaceholderMember('小林')
  await addPlaceholderMember('小林')
  await addPlaceholderMember('小周')
  const { actors, squads } = useTeamStore.getState()
  const engineer = actors.filter(a => a.displayName === '小林')[1]
  const product = actors.find(a => a.displayName === '小周')!
  const onSaved = vi.fn()
  await render(<RequirementEditor versionId={0} projects={[]} versions={[]} requirements={[]}
    initialSquadId={squads[0].id} onClose={vi.fn()} onSaved={onSaved} />)
  await page.getByRole('textbox', { name: /需求标题/ }).fill('区分同名成员')
  await expect.element(page.getByText('产品确认人'), { timeout: 1200 }).toBeVisible()
  await page.getByRole('button', { name: '负责人：未指定' }).click()
  await page.getByRole('menuitemradio', { name: new RegExp('小林.*#' + engineer.id) }).click()
  await page.getByRole('button', { name: /产品确认人/ }).click()
  await page.getByRole('option', { name: /小周/ }).click()
  await page.getByRole('textbox', { name: '需求背景' }).fill('通过内部标识区分签收人')
  await page.getByLabelText(/业务线 \/ 方向/).fill('支付结算')
  await page.getByLabelText('计划日').fill('2027-01-11')
  await page.getByRole('button', { name: '创建需求' }).click()
  await expect.poll(() => onSaved.mock.calls.length).toBe(1)
  expect((await WorkspaceAdapter.loadWorkspace()).requirements).toMatchObject([{
    assigneeActorId: engineer.id, productActorId: product.id, plannedDate: '2027-01-11', squadId: squads[0].id,
  }])
})

it('keeps all planning fields reachable when the editor narrows', async () => {
  await render(<RequirementEditor versionId={0} projects={[]} versions={[]} requirements={[]}
    onClose={vi.fn()} onSaved={vi.fn()} />)
  await page.getByRole('textbox', { name: /需求标题/ }).fill('退款失败允许重试')
  for (const width of [1280, 390]) {
    await page.viewport(width, 900)
    await expect.element(page.getByRole('button', { name: '创建需求' })).toBeVisible()
    await expect.poll(() => page.getByRole('dialog').element().getBoundingClientRect().right).toBeLessThanOrEqual(width)
    await page.screenshot({ path: '../../.vitest/review/requirement-editor-' + width + '.png' })
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  }
})
