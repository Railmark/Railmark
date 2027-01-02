import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { KickoffDock, KickoffEntry } from '@/components/workspace/kickoff/entry'
import { setup } from './kickoff-fixture'
import { draftFor } from '@/lib/kickoff/draft'
import { kickoffScope, readDraft, saveDraft } from '@/lib/kickoff/storage'
import { Automation } from '@/lib/mygo-automation'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
const button = (name: string) => page.getByRole('button', { name, exact: true })

function seed(title: string, versionId = 0, sourceUrl = '') {
  return {
    id: 0,
    parentId: 0,
    title,
    versionId,
    direction: '支付',
    state: 'todo',
    priority: 'none',
    category: 'business',
    labels: [],
    assignee: '',
    implementation: '',
    background: '',
    scope: '',
    acceptance: '',
    sourceUrl,
    squadId: 0,
    workflowId: 0,
  }
}

it('never inherits an unrelated pool draft or pending submission inside a new version editor', async () => {
  const { clean, calls } = setup()
  await saveDraft(kickoffScope(), {
    ...draftFor('旧需求'),
    seed: seed('旧需求', 3),
    versionId: 3,
    confirmed: true,
    title: '旧需求',
    acceptance: '仅处理失败项',
    clarified: true,
  })
  await render(<KickoffEntry seed={seed('', 8)} />)
  await button('需求助手').click()
  await expect.element(page.getByLabelText('原始需求')).toHaveValue('')
  expect(button('安排执行').query()).toBeNull()
  expect(calls).not.toHaveBeenCalled()
  clean()
})

it('rejects invalid handoff links before recording intent and allows correction in the source editor', async () => {
  const { clean } = setup()
  vi.mocked(Automation.detectBotRunners).mockResolvedValue([])
  const scope = kickoffScope()
  const invalid = seed('运营批量导入', 0, 'abc')
  const draft = await saveDraft(scope, {
    ...draftFor(invalid.title),
    seed: invalid,
    confirmed: true,
    clarified: true,
    title: invalid.title,
    acceptance: '确认结果',
  })
  const target = document.createElement('div')
  document.body.append(target)
  const view = (url: string) => (
    <KickoffDock
      target={target}
      draftId={draft.id}
      placement="floating"
      onCollapse={() => {}}
      onMove={() => {}}
      seed={{ ...invalid, sourceUrl: url }}
    />
  )
  try {
    const ui = await render(view('abc'))
    await button('安排执行').click()
    await expect.element(page.getByText(/请在「交接与来源」/)).toBeVisible()
    expect(readDraft(scope, draft.id)?.intent).toBeUndefined()
    expect(readDraft(scope, draft.id)?.request).toBeUndefined()
    await ui.rerender(view('https://example.org/requirements/1'))
    await button('安排执行').click()
    await button('预览开工').click()
    await expect.element(button('开始执行')).toBeVisible()
    clean()
    await ui.unmount()
  } finally {
    target.remove()
  }
})

it('uses editor-owned delivery branches through clarification and resume and retains unsent review edits', async () => {
  const { clean } = setup()
  const scope = kickoffScope()
  const target = document.createElement('div')
  document.body.append(target)
  let id = ''
  const view = (branch: string) => (
    <KickoffDock
      target={target}
      draftId={id}
      placement="floating"
      onCollapse={() => {}}
      onMove={() => {}}
      onDraftId={(key) => {
        id = key
      }}
      seed={seed('导入订单')}
      links={[
        {
          branch,
          projectName: 'api',
          projectId: 1,
          directoryId: 1,
          path: '',
          group: 'frontend',
          state: 'todo',
          baseBranch: 'main',
          pushTarget: '',
        },
      ]}
    />
  )
  try {
    const ui = await render(view('main'))
    await button('开始澄清').click()
    await expect.element(button('发送')).toBeVisible()
    await ui.rerender(view('feature/order'))
    await button('对话选项').click()
    await page.getByRole('menuitem', { name: '项目查证' }).click()
    await expect.element(page.getByText(/feature\/order/)).toBeVisible()
    expect(page.getByLabelText('开发分支').query()).toBeNull()
    await button('返回').click()
    await page.getByLabelText('补充回答').fill('跳过失败项')
    await button('发送').click()
    await button('核对草稿').click()
    await page.getByLabelText('需求标题', { exact: true }).fill('修订后的标题')
    await page.getByLabelText('验收条件', { exact: true }).fill('新增人工验收')
    expect(readDraft(scope, id)?.targets[0].branch).toBe('feature/order')
    await ui.unmount()
    const restored = await render(view('feature/order'))
    await button('核对草稿').click()
    await expect.element(page.getByLabelText('需求标题', { exact: true })).toHaveValue('修订后的标题')
    await expect.element(page.getByLabelText('验收条件', { exact: true })).toHaveValue('新增人工验收')
    clean()
    await restored.unmount()
  } finally {
    target.remove()
  }
})
