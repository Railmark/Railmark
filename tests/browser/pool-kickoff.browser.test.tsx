import { Editor } from '@tiptap/core'
import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { PoolCompose } from '@/components/workspace/pool/pool-compose'
import { applyAssistantReply } from '@/components/workspace/pool/pool-compose-assistant-document'
import { readPoolDrafts } from '@/components/workspace/pool/pool-compose-draft'
import { poolFilters } from '@/components/workspace/version/version-list-state'
import { kickoffScope, readDraft, saveDraft } from '@/lib/kickoff/storage'
import { documentExtensions, documentFields, templateDocument } from '@/lib/requirement-document'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { makeVersion } from './dashboard-fixture'
import { setup } from './kickoff-fixture'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))

const key = 'pool-kickoff-test'
const button = (name: string) => page.getByRole('button', { name, exact: true })
const tab = (name: string) => page.getByRole('tab', { name, exact: true })
const title = () => page.getByRole('textbox', { name: '需求标题', exact: true })
const body = () => page.getByRole('textbox', { name: '需求正文' })
const answer = () => page.getByRole('textbox', { name: '补充回答' })
const tray = () => document.querySelector<HTMLElement>('[data-floating-inspector-tray]')!.getBoundingClientRect()

beforeEach(async () => {
  sessionStorage.removeItem(key)
  await page.viewport(1328, 820)
})

function fixture() {
  const agent = setup()
  const onCreated = vi.fn()
  const onCancel = vi.fn()
  const save = vi.spyOn(WorkspaceAdapter, 'saveRequirement').mockResolvedValue(51)
  const data = {
    ...useWorkspace.getState().data!,
    versions: ['v2.4.0 支付账单', 'v3.0.0 企业单点登录', 'v2.5.0 批量导入', 'v2.3.2 对账'].map((name, i) =>
      makeVersion({ id: i + 1, name, startDate: '2026-12-02', releaseDate: '2026-12-20' })),
    planning: {
      revision: 1, lines: [{ id: 7, name: '开放平台', tone: 'blue' as const, description: '', ownerId: 0, archivedAt: '' }],
      goals: [], assignments: [], handoffs: [],
    },
  }
  useWorkspace.setState({ data })
  const mount = () => render(
    <div className="h-dvh">
      <PoolCompose data={data} visible onCreated={onCreated}
        preset={{ ...poolFilters, direction: 'line:7', priority: 'high' }}
        onStash={vi.fn()} onCancel={onCancel} storageKey={key} />
    </div>,
  )
  return { agent, save, onCreated, onCancel, mount }
}

async function clarify() {
  await page.getByRole('textbox', { name: '需求补充说明' }).fill('运营人员可以批量导入订单并重试失败记录。')
  await button('开始澄清').click()
  await expect.element(answer()).toBeVisible()
  await expect.poll(() => readPoolDrafts(key)[0]?.draft).toMatchObject({ title: '批量导入', acceptance: '保留成功行' })
  return readPoolDrafts(key)[0].assistantId!
}

test('右舱平齐页签切换需求属性与需求助手保持右缘稳定，且移除正文内联灰块', async () => {
  const { agent, save, mount } = fixture()
  await mount()
  const id = await clarify()
  expect(id).toBeTruthy()
  await expect.element(body()).toMatchTextContent('保留成功行')
  await expect.element(title()).toHaveValue('批量导入')
  await answer().fill('仅重试失败行')
  expect(document.querySelector('[data-assistant-host]')).toBeNull()
  const before = tray()
  await tab('需求属性').click()
  await expect.element(button('创建需求')).toBeVisible()
  expect(tray().width).toBeCloseTo(before.width, 0)
  expect(tray().right).toBeCloseTo(before.right, 0)
  await page.getByRole('button', { name: /^选择 v2.5.0/ }).click()
  await tab('需求助手').click()
  await expect.element(answer()).toHaveValue('仅重试失败行')
  await button('收起面板').click()
  await button('需求助手').click()
  await expect.element(answer()).toHaveValue('仅重试失败行')
  await button('发送').click()
  await expect.element(body()).toMatchTextContent('仅重试失败行')
  expect(body().element().textContent).not.toContain('保留成功行')
  expect(readPoolDrafts(key)[0]).toMatchObject({ assistantId: id, draft: { versionId: 3, businessLineId: 7, priority: 'high' } })
  expect(save).not.toHaveBeenCalled()
  agent.clean()
})

test('窄屏底部入口能展开和关闭，恢复原稿后放弃只删除绑定的助手对话', async () => {
  await page.viewport(390, 844)
  const { mount, onCancel, save } = fixture()
  const first = await mount()
  await button('需求助手').click()
  const id = await clarify()
  await tab('需求属性').click()
  await expect.element(button('创建需求')).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(title()).toBeVisible()
  await first.unmount()
  await mount()
  await button('需求助手').click()
  await tab('需求助手').click()
  await expect.element(page.getByText('部分导入失败怎么办？')).toBeVisible()
  expect(readPoolDrafts(key)[0].assistantId).toBe(id)
  await button('收起面板').click()
  await button('放弃草稿').click()
  await page.getByRole('dialog').getByRole('button', { name: '放弃草稿' }).click()
  await expect.poll(() => onCancel.mock.calls.length).toBe(1)
  expect(readDraft(kickoffScope(), id)).toBeUndefined()
  expect(readPoolDrafts(key)).toHaveLength(0)
  expect(save).not.toHaveBeenCalled()
})

test('已提交给助手的请求不能再从普通表单创建', async () => {
  const { mount, save } = fixture()
  const first = await mount()
  const id = await clarify()
  await first.unmount()
  const scope = kickoffScope()
  await saveDraft(scope, { ...readDraft(scope, id)!, request: 'confirmed-retry' })
  await mount()
  await tab('需求属性').click()
  await expect.element(button('创建需求')).toBeDisabled()
  document.querySelector<HTMLFormElement>('form[data-dock]')!.requestSubmit()
  expect(save).not.toHaveBeenCalled()
})

test('从属性手工创建沿用助手填写的内容并将草稿主键绑定至 issue-51', async () => {
  const { mount, save, onCreated, agent } = fixture()
  await mount()
  const id = await clarify()
  await tab('需求属性').click()
  await page.getByRole('button', { name: /^选择 v2.5.0/ }).click()
  await button('创建需求').click()
  await expect.poll(() => onCreated.mock.calls.length).toBe(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0]).toMatchObject({
    versionId: 3, title: '批量导入', acceptance: '保留成功行', businessLineId: 7, direction: '开放平台', priority: 'high',
  })
  expect(readDraft(kickoffScope(), id)).toBeUndefined()
  expect(readDraft(kickoffScope(), 'issue-51')?.issueId).toBe(51)
  expect(readPoolDrafts(key)).toHaveLength(0)
  agent.clean()
})

test('助手只替换仍未编辑的建议，保留作者标注、勾选项和撤销历史', () => {
  const doc = templateDocument('business')
  doc.content![1].content = [{ type: 'text', text: '手写背景', marks: [{ type: 'bold' }] }]
  doc.content![7] = { type: 'acceptance', attrs: { done: true, blockId: 'manual' },
    content: [{ type: 'text', text: '自定义验收' }] }
  const editor = new Editor({ extensions: documentExtensions, content: doc })
  try {
    const fields = { title: '批量导入', original: '导入订单', acceptance: '检查订单\n通知用户' }
    const checks = applyAssistantReply(editor, fields, 'business')
    const prior = documentFields(editor.state.doc)
    applyAssistantReply(editor, { ...fields, acceptance: '通知用户\n失败可重试' }, 'business', checks)
    const after = documentFields(editor.state.doc)
    expect(after.background).toBe('手写背景')
    expect(after.bodyDocument).toContain('"type":"bold"')
    expect(after.bodyDocument).toContain('"done":true')
    expect(after.acceptance).toBe('自定义验收\n通知用户\n失败可重试')
    editor.commands.undo()
    expect(documentFields(editor.state.doc)).toMatchObject({ acceptance: prior.acceptance })
  } finally {
    editor.destroy()
  }
})

test('第二轮回填正文后，刷新仍保留核对清单内尚未确认的手改内容', async () => {
  const { agent, mount } = fixture()
  const first = await mount()
  const id = await clarify()
  await answer().fill('仅重试失败行')
  await button('发送').click()
  await expect.element(body()).toMatchTextContent('仅重试失败行')
  await button('核对草稿').click()
  await button('验收条件与以上回答一致，单独编辑').click()
  const criteria = page.getByLabelText('验收条件', { exact: true })
  await criteria.fill('手动修改：超过 10 行失败时允许导出清单')
  expect(readPoolDrafts(key)[0].draft.acceptance).toBe('仅重试失败行')
  await first.unmount()
  await mount()
  await button('核对草稿').click()
  await expect.element(criteria).toHaveValue('手动修改：超过 10 行失败时允许导出清单')
  expect(readPoolDrafts(key)[0].assistantId).toBe(id)
  agent.clean()
})

test('需求池澄清确认后在版本后展开宽幅业务流程图并支持独占画布与开工', async () => {
  const { agent, save, mount, onCreated } = fixture()
  await mount()
  const id = await clarify()
  await answer().fill('仅重试失败行')
  await button('发送').click()
  await button('核对草稿').click()
  await button('确认需求').click()
  await expect.element(button('安排开工')).toBeVisible()
  await expect.element(page.getByRole('button', { name: /业务流程图/ }).first()).toBeVisible()
  await page.getByRole('button', { name: /业务流程图/ }).first().click()
  await expect.element(page.getByRole('button', { name: '独占画布' })).toBeVisible()
  await button('独占画布').click()
  await expect.element(button('返回正文对照')).toBeVisible()
  await button('返回正文对照').click()
  await button('收起流程图').click()
  await button('安排开工').click()
  await expect.element(button('预览开工')).toBeEnabled()
  await expect.poll(() => readDraft(kickoffScope(), id)?.arrangement?.bots.length).toBe(1)
  await button('交付流程').click()
  await button('人工处理').click()
  await button('稍后安排').click()
  await expect.element(button('继续安排')).toBeVisible()
  expect(readDraft(kickoffScope(), id)?.manual).toBe(true)
  await button('继续安排').click()
  await button('预览开工').click()
  agent.clean()
  expect(save).not.toHaveBeenCalled()
  await button('确认开工').click()
  await expect.element(button('查看需求')).toBeVisible()
  expect(agent.save).toHaveBeenCalledOnce()
  expect(agent.save.mock.calls[0][4]).toMatchObject({ title: '批量导入', direction: '开放平台', acceptance: '仅重试失败行' })
  await button('查看需求').click()
  await expect.poll(() => onCreated.mock.calls.length).toBe(1)
  expect(readPoolDrafts(key)).toHaveLength(0)
})
