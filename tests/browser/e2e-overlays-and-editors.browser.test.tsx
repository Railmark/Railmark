import { StrictMode, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectEditor } from '@/components/editors/project-editor'
import { VersionEditor } from '@/components/editors/version-editor'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DeleteRequirementDialog } from '@/components/workspace/requirement/delete-requirement-dialog'
import { Tracker } from '@/lib/mygo-tracker'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { makeProject, makeReq, makeVersion } from './dashboard-fixture'

afterEach(() => {
  vi.restoreAllMocks()
})

it('B-01: ProjectEditor auto-probed defaults stay clean and discard closes deterministically', async () => {
  vi.spyOn(Tracker, 'inspectProjectDirectory').mockResolvedValue({
    path: '/repo/demo',
    name: 'demo',
    isGit: true,
    remote: '',
    branch: 'main',
    dirtyCount: 0,
    matchedProjectId: 0,
    matchedProjectName: '',
    matchedDirectoryId: 0,
    suggestedGroup: 'backend',
    defaultBaseBranch: 'main',
    suggestedPrefix: 'feat/',
    verifyCandidates: ['go test ./...'],
    childRepos: [],
  })

  const onCloseClean = vi.fn()
  const preview = { path: '/repo/demo', name: 'demo', remote: '', branch: 'main', projectId: 0, directoryId: 0 }
  const first = await render(
    <StrictMode>
      <ProjectEditor input={{ kind: 'import', preview }} onClose={onCloseClean} onSaved={vi.fn()} />
    </StrictMode>,
  )
  await expect.element(page.getByRole('combobox', { name: /默认校验命令/ })).toHaveValue('go test ./...')
  await page.getByText('取消', { exact: true }).click()
  await expect.element(page.getByText('放弃未保存的修改？')).not.toBeInTheDocument()
  await expect.poll(() => onCloseClean.mock.calls.length, { timeout: 1500 }).toBe(1)
  await first.unmount()

  const onCloseDirty = vi.fn()
  const second = await render(
    <StrictMode>
      <ProjectEditor input={{ kind: 'import', preview }} onClose={onCloseDirty} onSaved={vi.fn()} />
    </StrictMode>,
  )
  await expect.element(page.getByRole('combobox', { name: /默认校验命令/ })).toHaveValue('go test ./...')
  const nameInput = page.getByRole('textbox', { name: /项目显示名/ })
  await nameInput.fill('   ')
  await page.getByRole('button', { name: '确认导入', exact: true }).click()
  await expect.element(page.getByText('请填写项目显示名')).toBeVisible()
  await expect.element(nameInput).toHaveFocus()
  await nameInput.fill('demo-renamed')
  await page.getByText('取消', { exact: true }).click()
  await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect.poll(() => onCloseDirty.mock.calls.length, { timeout: 1500 }).toBe(1)
  await expect.element(page.getByText('导入本地项目')).not.toBeInTheDocument()
  await second.unmount()
})

it('P-08a: ProjectEditor rename shows inline validation error for whitespace-only names', async () => {
  const project = makeProject(1, 'service')
  await render(<ProjectEditor input={{ kind: 'rename', project }} onClose={vi.fn()} onSaved={vi.fn()} />)
  const nameInput = page.getByRole('textbox', { name: /项目显示名/ })
  await nameInput.fill('   ')
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect.element(page.getByText('请填写项目显示名')).toBeVisible()
  await expect.element(nameInput).toHaveFocus()
})

it('S-02: controlled Dialog unmounts backdrop even when ancestor hides immediately on cancel', async () => {
  function TabWithDialog() {
    const [open, setOpen] = useState(true)
    const [tabHidden, setTabHidden] = useState(false)
    return (
      <div hidden={tabHidden}>
        <Dialog open={open} onOpenChange={next => { if (!next) setOpen(false) }}>
          <DialogContent>
            <DialogHeader><DialogTitle>新建小团队</DialogTitle></DialogHeader>
            <DialogFooter>
              <Button type="button" onClick={() => { setOpen(false); setTabHidden(true) }}>取消新建</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  await render(<TabWithDialog />)
  await expect.element(page.getByRole('heading', { name: '新建小团队' })).toBeVisible()
  await page.getByRole('button', { name: '取消新建', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: '新建小团队' })).not.toBeInTheDocument()
})

it('S-04b: VersionEditor validates empty name and inverted schedule dates explicitly', async () => {
  const saved = vi.fn()
  const first = await render(<VersionEditor onClose={vi.fn()} onSaved={saved} />)
  await page.getByRole('button', { name: '创建版本', exact: true }).click()
  await expect.element(page.getByText('请填写版本名称')).toBeVisible()
  await expect.element(page.getByRole('textbox', { name: /版本名称/ })).toHaveFocus()
  await page.getByRole('textbox', { name: /版本名称/ }).fill('   ')
  await page.getByRole('button', { name: '创建版本', exact: true }).click()
  await expect.element(page.getByText('请填写版本名称')).toBeVisible()
  expect(saved).not.toHaveBeenCalled()
  await first.unmount()

  const inverted = makeVersion({ id: 2, name: 'v2.9', startDate: '2026-12-20', releaseDate: '2026-12-10' })
  await render(<VersionEditor version={inverted} onClose={vi.fn()} onSaved={saved} />)
  await page.getByRole('button', { name: '保存版本', exact: true }).click()
  await expect.element(page.getByText('发布日期不能早于开始日期')).toBeVisible()
  expect(saved).not.toHaveBeenCalled()
})

it('P-08b: DeleteRequirementDialog includes CJK-number spacing before log count', async () => {
  vi.spyOn(WorkspaceAdapter, 'loadLogs').mockResolvedValue([
    { id: 1, kind: 'note', text: 'a', createdAt: '2026-12-20T00:00:00Z' },
    { id: 2, kind: 'note', text: 'b', createdAt: '2026-12-20T00:00:00Z' },
    { id: 3, kind: 'note', text: 'c', createdAt: '2026-12-20T00:00:00Z' },
    { id: 4, kind: 'note', text: 'd', createdAt: '2026-12-20T00:00:00Z' },
  ])
  const req = makeReq({ id: 9, versionId: 1, title: '结算对账' })
  await render(<DeleteRequirementDialog requirement={req} onClose={vi.fn()} restoreFocus={vi.fn()} />)
  await expect.element(page.getByText('将一并删除该需求的 4 条日志。')).toBeVisible()
})
