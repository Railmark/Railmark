import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamWorkflowPage } from '@/components/workspace/team/team-workflow-canvas'
import { useTeamStore } from '@/lib/cloud/team-store'

const stored = () => {
  const raw = window.localStorage.getItem('railmark.teams.v1') ?? window.localStorage.getItem('railmark.desktop.profile.v1')
  return raw ? JSON.parse(raw) as { workflows?: { id: number }[], squads?: { defaultWorkflowId?: number }[] } : {}
}
const mount = (id?: number) => render(
  <div className="h-[780px] w-[1120px] p-4">
    <TeamWorkflowPage initialWorkflowId={id} />
  </div>,
)

describe('Workflow deletion and gallery labels (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('keeps the delete button on the default workflow but only shows a toast', async () => {
    const def = useTeamStore.getState().workflows.find(w => w.isDefault)!
    await mount(def.id)
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByText('默认编排流不能删除，请先将其他编排流设为默认')).toBeVisible()
    expect(page.getByRole('alertdialog').query()).toBeNull()
    expect(useTeamStore.getState().workflows.some(w => w.id === def.id)).toBe(true)
    await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()
  })

  it('deletes a non-default workflow after confirmation, clears squad references, and returns to the gallery', async () => {
    const created = await useTeamStore.getState().createWorkflow('待删除编排流', '')
    await mount(created.id)
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await page.getByRole('alertdialog').getByText('取消', { exact: true }).click()
    expect(useTeamStore.getState().workflows.some(w => w.id === created.id)).toBe(true)
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await page.getByRole('button', { name: '确认删除' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    await expect.element(page.getByText('已删除编排流「待删除编排流」')).toBeVisible()
    expect(useTeamStore.getState().workflows.some(w => w.id === created.id)).toBe(false)
    expect(useTeamStore.getState().squads.some(s => s.defaultWorkflowId === created.id)).toBe(false)
    expect(page.getByRole('button', { name: '打开编排流 待删除编排流' }).query()).toBeNull()
  })

  it('discards an unsaved draft when deleted without storing anything', async () => {
    const before = useTeamStore.getState().workflows.length
    await mount()
    await page.getByRole('button', { name: '新建流' }).click()
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    expect(page.getByRole('alertdialog').query()).toBeNull()
    expect(useTeamStore.getState().workflows.length).toBe(before)
    expect(stored().workflows?.length ?? before).toBe(before)
  })

  it('places the accent default label in the bottom row with no top strip', async () => {
    await useTeamStore.getState().createWorkflow('第二条编排流', '')
    await mount()
    const list = document.querySelector('[aria-label="编排流列表"]')!
    const label = [...list.querySelectorAll('.chip')].find(el => el.textContent === '默认')!
    expect(label).toBeTruthy()
    expect(label.className).toContain('accent')
    expect(label.parentElement?.parentElement?.textContent).toContain('节点')
    expect(list.querySelector('[class*="surface-lane"]')).toBeNull()
    const shot = await page.screenshot({ path: '.vitest/attachments/gallery-bottom-default.png' })
    expect(shot).toContain("gallery-bottom-default.png")
  })
})
