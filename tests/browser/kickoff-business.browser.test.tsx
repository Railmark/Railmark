import { expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { BusinessFlow } from '@/components/workspace/kickoff/business'
import { bindingFor } from '@/lib/kickoff/agent'
import { businessRequest, loadBusinessGraph } from '@/lib/kickoff/business-agent'
import type { BusinessGraph, BusinessNode, BusinessEdge } from '@/lib/kickoff/business'
import { draftFor } from '@/lib/kickoff/draft'
import { agentKey, kickoffScope, saveDraft } from '@/lib/kickoff/storage'
import { Automation } from '@/lib/mygo-automation'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
const btn = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

async function fixture() {
  const scope = kickoffScope()
  const binding = { provider: 'codex', ref: 'a'.repeat(64) }
  localStorage.setItem(agentKey(scope), JSON.stringify(binding))
  const answers = [
    ['操作权限', '仅限工作区管理员'], ['重试入口', '在投递记录详情中操作'],
    ['适用状态', '仅允许重试投递失败的记录'], ['次数限制', '每条记录最多重试 3 次'],
    ['重复操作', '投递中禁用重试按钮'], ['请求内容', '复用原始请求体'],
    ['投递成功', '投递成功后隐藏重试入口'], ['操作记录', '每次重试记录操作人、时间和结果'],
  ].map(([question, answer]) => ({ question, answer }))
  const d = await saveDraft(scope, {
    ...draftFor('原始内部资料'),
    title: '支持手动重试失败的 Webhook 投递', answers, acceptance: answers.map(a => a.answer).join('\n'),
    clarified: true, confirmed: true, assumption: '待验证结论',
  })
  const node = (id: string, kind: BusinessNode['kind'], title: string, detail: string, ...refs: string[]) =>
    ({ id, kind, title, detail, inferred: !refs.length, refs })
  const edge = (source: string, target: string, kind: BusinessEdge['kind'], label: string, ...refs: string[]) =>
    ({ source, target, kind, label, inferred: !refs.length, refs })
  const graph: BusinessGraph = {
    nodes: [
      node('n1', 'start', '打开投递详情', '工作区管理员', 'A1', 'A2'),
      node('n2', 'decision', '允许重试？', '投递失败 · 最多 3 次', 'A3', 'A4'),
      node('n3', 'action', '发起手动重试', '复用原始请求体 · 投递中禁用按钮', 'A5', 'A6'),
      node('n4', 'action', '记录重试结果', '操作人、时间和结果', 'A8'),
      node('n5', 'decision', '投递成功？', '按本次投递结果判断', 'A7'),
      node('n6', 'stop', '不发起重试', '未满足重试条件', 'A3'),
      node('n7', 'success', '隐藏重试入口', '投递成功', 'A7'),
      node('n8', 'failure', '再次投递失败', '仍受重试次数限制', 'A4'),
    ],
    edges: [
      edge('n1', 'n2', 'next', '', 'A2'), edge('n2', 'n3', 'branch', '是', 'A3'),
      edge('n2', 'n6', 'branch', '否', 'A3'), edge('n3', 'n4', 'next', '', 'A8'),
      edge('n4', 'n5', 'next', '', 'A7'), edge('n5', 'n7', 'branch', '是', 'A7'),
      edge('n5', 'n8', 'branch', '否', 'A4'), edge('n8', 'n1', 'return', '再次手动发起', 'A4'),
    ],
  }
  const call = vi.spyOn(Automation, 'kickoffTurn').mockResolvedValue(JSON.stringify(graph))
  return { scope, binding, d, graph, call }
}

it('generates once after confirmation, renders branches and returns at both sizes and locates an answer', async () => {
  const { scope, binding, d, call } = await fixture()
  const locate = vi.fn()
  await page.viewport(1328, 820)
  const view = await render(<BusinessFlow d={d} scope={scope} onLocate={locate} auto />)
  await expect.poll(() => call.mock.calls.length).toBe(1)
  expect(call.mock.calls[0].slice(0, 2)).toEqual([binding.provider, binding.ref])
  expect(call.mock.calls[0][2]).not.toMatch(/原始内部资料|待验证结论/)
  expect(JSON.parse(call.mock.calls[0][2])).toMatchObject({ operation: 'diagram', confirmed: true })
  await btn('查看业务流程图').click()
  await expect.element(btn(/允许重试？/)).toBeVisible()
  await expect.poll(() => document.querySelectorAll('.react-flow__edge-path').length).toBe(8)
  for (const [width, height] of [[1328, 820], [390, 844], [320, 700]]) {
    await page.viewport(width, height)
    await document.fonts.ready
    await expect.poll(() => {
      const canvas = document.querySelector('.react-flow')!.getBoundingClientRect()
      const cards = document.querySelectorAll('.react-flow__node-business')
      return [...cards].every(card => {
        const rect = card.getBoundingClientRect()
        return rect.top >= canvas.top && rect.bottom <= canvas.bottom && rect.left >= canvas.left && rect.right <= canvas.right
      })
    }).toBe(true)
    await page.screenshot({ path: '../../.vitest/review/business-' + width + 'x' + height + '.png' })
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  }
  await page.viewport(1328, 820)
  await btn(/记录重试结果/).click()
  await expect.element(btn('每次重试记录操作人、时间和结果')).toBeVisible()
  const scale = () => document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform
  const before = scale()
  await btn('放大画布').click()
  await expect.poll(scale).not.toBe(before)
  await btn('适配画布').click()
  await expect.poll(scale).toBe(before)
  await btn('每次重试记录操作人、时间和结果').click()
  expect(locate).toHaveBeenCalledWith(7)
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  await view.unmount()
  await render(<BusinessFlow d={{ ...d, result: { status: 'manual', id: 5, versionId: 0 } }} scope={scope} />)
  await btn('查看业务流程图').click()
  await expect.element(btn(/投递成功？/)).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  expect(call).toHaveBeenCalledTimes(1)
}, 90000)

it('requires consent on old drafts and preserves the verified binding through model failures and retries', async () => {
  const { d, scope, call, binding } = await fixture()
  const previous = await render(<BusinessFlow d={{ ...d, confirmed: false }} scope={scope} auto />)
  expect(btn('业务流程图').query()).toBeNull()
  await previous.unmount()
  call.mockRejectedValueOnce(Error('private agent output'))
  await render(<BusinessFlow d={d} scope={scope} />)
  await btn('业务流程图').click()
  await expect.element(btn('生成业务流程图')).toBeVisible()
  expect(call).not.toHaveBeenCalled()
  await btn('生成业务流程图').click()
  await expect.element(btn('重试')).toBeVisible()
  expect(bindingFor(scope)).toEqual(binding)
  expect(document.body.textContent).not.toContain('private agent output')
  await btn('重试').click()
  await expect.element(btn(/投递成功？/)).toBeVisible()
  expect(call).toHaveBeenCalledTimes(2)
})

it('joins identical pending turns, discards edited drafts, and isolates Agent and workspace caches', async () => {
  const { d, call, graph, scope, binding } = await fixture()
  let finish!: (out: string) => void
  call.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const input = businessRequest(d, scope, binding)
  const first = loadBusinessGraph(input, 'auto')
  const second = loadBusinessGraph(input, 'read')
  expect(call).toHaveBeenCalledTimes(1)
  const changed = await saveDraft(scope, { ...d, title: '改成自动重试' })
  finish(JSON.stringify(graph))
  await expect(Promise.all([first, second])).rejects.toThrow()
  expect(localStorage.getItem(input.key)).toBeNull()
  const updated = businessRequest(changed, scope, binding)
  await expect(loadBusinessGraph(updated, 'read')).resolves.toBeUndefined()
  await expect(loadBusinessGraph(updated, 'retry')).resolves.toEqual(graph)
  const replacement = { provider: 'claude', ref: 'b'.repeat(64) }
  localStorage.setItem(agentKey(scope), JSON.stringify(replacement))
  await expect(loadBusinessGraph(updated, 'read')).rejects.toThrow()
  await expect(loadBusinessGraph(businessRequest(changed, scope, replacement), 'read')).resolves.toBeUndefined()
  await expect(loadBusinessGraph(businessRequest(changed, 'other', binding), 'auto')).rejects.toThrow()
  expect(call).toHaveBeenCalledTimes(2)
})
