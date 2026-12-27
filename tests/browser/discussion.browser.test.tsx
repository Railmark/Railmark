import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Detail, seed } from './handoff-fixture'
import { WorkspaceAdapter as api } from '@/lib/workspace-adapter'
import { appLocale, setAppLocale } from '@/lib/i18n'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const body = () => page.getByLabelText('评论内容', { exact: true })

it('C1 刷新恢复草稿，丢失响应后只保存一条，不影响日志和签署依据', async () => {
  const { id } = await seed()
  const before = await api.loadWorkspace()
  const doc = await render(<Detail />)
  await body().fill('跨境订单也允许重试吗？')
  await doc.unmount()
  await render(<Detail />)
  await expect.element(body()).toHaveValue('跨境订单也允许重试吗？')
  const save = api.postComment
  vi.spyOn(api, 'postComment').mockImplementationOnce(async (...args) => {
    await save(...args)
    throw new Error('连接已断开')
  })
  await button('发送评论').click()
  await button('重试发送').click()
  await expect.element(body()).toHaveValue('')
  const rows = await api.comments(id)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ authorName: '本地记录', body: '跨境订单也允许重试吗？', requirementId: id })
  expect((await api.loadWorkspace()).requirements).toEqual(before.requirements)
  expect((await api.loadWorkspace()).planning).toEqual(before.planning)
  expect((await api.loadLogs(id)).some((log) => log.text === rows[0].body)).toBe(false)
})

it('C2 回复具体评论，提及选择的同名成员，保留另一份草稿', async () => {
  const { id } = await seed()
  const { useTeamStore } = await import('@/lib/cloud/team-store')
  await useTeamStore.getState().addPlaceholderMember('小林')
  const last = useTeamStore
    .getState()
    .actors.filter((a) => a.displayName === '小林')
    .at(-1)!
  await api.postComment(id, { id: crypto.randomUUID(), body: '国内重试次数？' })
  await render(<Detail />)
  await body().fill('未发送的草稿')
  await button('回复').click()
  await body().fill('同意 @小林')
  await page.getByRole('option', { name: new RegExp('#' + last.id) }).click()
  await button('发送回复').click()
  await expect.element(body()).toHaveValue('未发送的草稿')
  const [first, second] = await api.comments(id)
  expect(second).toMatchObject({ replyTo: first.id, rootId: first.id, mentions: [last.id] })
  expect((await api.loadWorkspace()).planning!.handoffs).toEqual([])
})

it('C4 引用两条评论，取消不建待办，正式确认后双向定位', async () => {
  const { id } = await seed()
  for (const text of ['只处理国内零售', '同意，跨境另议']) await api.postComment(id, { id: crypto.randomUUID(), body: text })
  const rows = await api.comments(id)
  const view = await render(<Detail />)
  const convert = page.getByRole('button', { name: '转为待确认事项' }).first()
  await convert.click()
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
  expect((await api.loadWorkspace()).planning!.handoffs).toEqual([])
  await convert.click()
  await page.getByRole('dialog').getByText(/只处理国内零售/).click()
  await expect.element(page.getByLabelText('引用第 1 条评论')).toBeChecked()
  await page
    .getByRole('dialog')
    .getByText(/同意，跨境另议/)
    .click()
  await expect.element(page.getByLabelText('引用第 2 条评论')).toBeChecked()
  await expect.element(page.getByRole('dialog').getByText('必填').first()).toBeVisible()
  await expect.element(button('提交给产品确认')).toBeDisabled()
  await page.getByLabelText('待确认问题').fill('国内零售每笔退款上限')
  await page.getByLabelText('适用范围').fill('国内零售')
  await page.getByLabelText('研发建议', { exact: true }).fill('额外三次')
  await button('提交给产品确认').click()
  await page.getByLabelText('产品结论 1').fill('每笔额外三次，首次不计入')
  await button('暂存结论').click()
  await expect.element(page.getByText('结论已暂存')).toBeVisible()
  await button('最终确认').click()
  await button('继续研发').click()
  await expect.poll(async () => (await api.loadWorkspace()).planning!.handoffs.at(-1)?.status).toBe('continued')
  const events = (await api.loadWorkspace()).planning!.handoffs
  expect(events.filter((h) => h.action === 'confirm')).toHaveLength(1)
  expect(events.at(-1)?.questions[0].sources).toEqual(rows.map((r) => ({ requirementId: id, commentId: r.id })))
  await page
    .getByRole('button', { name: '查看正式结论 · 第 1 版', exact: true })
    .first()
    .click()
  await page
    .getByRole('button', { name: /引用评论 2/ })
    .first()
    .click()
  await expect.poll(() => document.activeElement?.id).toBe(rows[1].id)
  const locale = appLocale
  try {
    setAppLocale('en-US')
    await view.rerender(<Detail />)
    await expect.element(button('View decision · Rev. 1').first()).toBeVisible()
  } finally {
    setAppLocale(locale)
  }
}, 30000)

it('C5 子任务独立，跨需求回复和伪造引用被拒，移版转交仍保留问题来源', async () => {
  const { id, productActorId } = await seed()
  const data = await api.quickCreateSubIssue(id, '重复保护', 'none', '', undefined, 1)
  const child = data.requirements.find((r) => r.parentId === id)!
  const msg = { id: crypto.randomUUID(), body: '子任务原话' }
  await api.postComment(child.id, msg)
  expect(await api.comments(id)).toEqual([])
  await expect(api.postComment(id, { ...msg, id: crypto.randomUUID(), replyTo: msg.id })).rejects.toThrow()
  const q = {
    id: crypto.randomUUID(),
    revision: 0,
    question: '上限',
    impact: '国内',
    required: true,
    answer: '',
    suggestion: '三次',
    sources: [{ requirementId: child.id, commentId: msg.id }],
  }
  const submit = {
    kind: 'handoff' as const,
    action: 'submit' as const,
    requirementId: id,
    summary: '核实',
    expectedRound: 0,
    questions: [q],
  }
  const key = crypto.randomUUID(),
    rev = data.planning!.revision
  await expect(
    api.plan({ ...submit, questions: [{ ...q, sources: [{ requirementId: id, commentId: msg.id }] }] }, rev),
  ).rejects.toThrow()
  await api.plan(submit, rev, key)
  const posted = await api.plan(submit, rev, key)
  expect(posted.planning!.handoffs).toHaveLength(1)
  const vid = await api.saveVersion({
    id: 0,
    name: 'V2',
    state: 'open',
    health: 'on_track',
    description: '',
    sortOrder: 0,
    pinned: false,
    startDate: '',
    releaseDate: '',
  })
  const current = async () => (await api.loadWorkspace()).planning!.revision
  await api.plan({ kind: 'batch', ids: [id], versionId: vid }, await current())
  const { useTeamStore } = await import('@/lib/cloud/team-store')
  const engineerId = useTeamStore.getState().actors.find((a) => a.role === 'owner')!.id
  const transfer = await api.plan(
    { kind: 'handoff', action: 'transfer', requirementId: id, engineerId, productActorId, reason: '轮岗', expectedRound: 1 },
    await current(),
  )
  expect(transfer.planning!.handoffs.at(-1)!.questions[0].sources).toEqual(q.sources)
  await api.reorderVersions([{ id: vid, state: 'released' }], await current())
  const released = { id: crypto.randomUUID(), body: '发布后跟进', replyTo: msg.id }
  await api.postComment(child.id, released)
  expect((await api.comments(child.id)).at(-1)).toMatchObject({ ...released, rootId: msg.id })
  await api.reorderVersions([{ id: vid, state: 'open' }], await current())
  expect((await api.comments(child.id))[0].id).toBe(msg.id)
  const latestChild = (await api.loadWorkspace()).requirements.find(r => r.id === child.id)!
  await api.updateRequirementState(child.id, 'canceled', latestChild.revision!)
  const canceled = { id: crypto.randomUUID(), body: '取消后记录原因', replyTo: released.id }
  await api.postComment(child.id, canceled)
  expect((await api.comments(child.id)).at(-1)).toMatchObject({ ...canceled, rootId: msg.id })
  expect((await api.loadWorkspace()).requirements.find(r => r.id === child.id)?.state).toBe('canceled')
})

it('选中原文后发起讨论、解决与重开仅改变讨论记录，取消后可回复', async () => {
  const { id } = await seed()
  const doc = await render(<Detail />)
  const original = (await api.loadWorkspace()).requirements.find(row => row.id === id)!
  const passage = page.getByText('退款失败允许再次提交', { exact: true }).first()
  await expect.element(passage).toBeVisible()
  passage.element().scrollIntoView({ block: 'center' })
  const range = document.createRange()
  range.selectNodeContents(passage.element())
  document.getSelection()!.removeAllRanges()
  document.getSelection()!.addRange(range)
  await button('评论').click()
  await body().fill('能否重复提交？')
  await button('发送评论').click()
  await button('解决讨论').click()
  await button('重新打开讨论').click()
  const [root] = await api.comments(id)
  expect(root.anchor?.map(p => p.text)).toEqual(['退款失败允许再次提交'])
  expect(root.resolutions?.map(event => event.resolved)).toEqual([true, false])
  expect((await api.loadWorkspace()).requirements.find(row => row.id === id)).toEqual(original)
  await doc.unmount()
  await api.updateRequirementState(id, 'canceled', original.revision!)
  const { useWorkspace } = await import('@/lib/workspace-store')
  await useWorkspace.getState().reload()
  await render(<Detail />)
  await button('回复').click()
  await body().fill('已取消，保留讨论。')
  await button('发送回复').click()
  await expect.element(page.getByText('已取消，保留讨论。', { exact: true })).toBeVisible()
  expect((await api.comments(id))[1].rootId).toBe(root.id)
  await expect.element(button('转为待确认事项')).not.toBeInTheDocument()
  await expect.element(button('编辑需求内容')).not.toBeInTheDocument()
})
