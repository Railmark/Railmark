import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamWorkflowPage } from '@/components/workspace/team/team-workflow-canvas'
import { useTeamStore } from '@/lib/cloud/team-store'
import { setGlobalArchetype } from '@/lib/page-archetype'

const storedDefaults = () => {
  const raw = window.localStorage.getItem('railmark.teams.v1')
  const snap = raw ? JSON.parse(raw) as { workflows?: { id: number, isDefault: boolean }[] } : {}
  return snap.workflows?.filter(w => w.isDefault).map(w => w.id)
}

describe('Workflow default selection (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    window.localStorage.clear()
    setGlobalArchetype('studio')
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('marks only the default workflow with the accent label in the live directory', async () => {
    await useTeamStore.getState().createWorkflow('第二条编排流', '')
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    const labels = [...document.querySelectorAll('[aria-label="编排流列表"] .chip')]
    expect(labels.map(el => el.textContent)).toEqual(['默认'])
    expect(labels[0].className).toContain('accent')
  })

  it('sets the open workflow as default from the header, persists it, and shows a toast', async () => {
    const created = await useTeamStore.getState().createWorkflow('编辑页默认流', '')
    const before = useTeamStore.getState().workflows.find(w => w.isDefault)!.id
    expect(before).not.toBe(created.id)
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage initialWorkflowId={created.id} />
      </div>,
    )

    await page.getByRole('button', { name: '设为默认' }).click()
    await expect.element(page.getByRole('button', { name: '设为默认' })).not.toBeInTheDocument()
    await expect.poll(() => useTeamStore.getState().workflows.filter(w => w.isDefault).map(w => w.id)).toEqual([created.id])
    await expect.element(page.getByText('已将「编辑页默认流」设为默认编排流')).toBeVisible()
    expect(storedDefaults()).toEqual([created.id])
  })

  it('does not offer set-default for an unsaved new workflow draft', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )
    await page.getByRole('button', { name: '新建编排流' }).click()
    await expect.element(page.getByText('未保存改动')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '设为默认' })).not.toBeInTheDocument()
  })
})
