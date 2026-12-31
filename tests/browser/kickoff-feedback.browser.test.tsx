import { expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { KickoffEntry } from '@/components/workspace/kickoff/entry'
import { draftFor } from '@/lib/kickoff/draft'
import { kickoffScope, saveDraft, readDraft } from '@/lib/kickoff/storage'
import { setup } from './kickoff-fixture'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
const button = (name: string) => page.getByRole('button', { name, exact: true })
const click = (name: string) => button(name).click()
const shot = (name: string) => page.screenshot({ path: '../../.vitest/assistant-fix/' + name + '.png' })
const question = '本次需要测试什么功能或流程，预期达到什么结果？'
const answer = '简单测试当前页面样式'
const assumption = '仅进行静态检查，无需修改页面。'
const title = '明确测试需求'
const criteria = ['仅限当前页面样式，不修改页面、代码或数据。', ...Array.from({ length: 7 }, (_, i) => '验收条款内容 ' + (i + 2))]
const acceptance = criteria.join('\n')
const reply = (q = '') => JSON.stringify({ title, question: q, topic: '测试目标', assumption, acceptance, lookup: '', reason: '', choice: '', steps: [] })
const graph = JSON.stringify({
  nodes: [
    { id: 's', kind: 'start', title: '查看当前页面', detail: '查看样式表现', refs: ['A1', 'C1'], inferred: false },
    { id: 't', kind: 'stop', title: '结束静态查看', detail: '不执行任何交互', refs: ['C8'], inferred: false },
  ],
  edges: [{ source: 's', target: 't', kind: 'next', label: '', refs: ['C1'], inferred: false }],
})
const mount = async () => {
  await render(<KickoffEntry />)
  await click('需求助手')
}

it('keeps one primary action and readable pending labels, preserves the reply on failure and avoids duplicate sends', async () => {
  const { calls, clean } = setup()
  const first = Promise.withResolvers<string>()
  const second = Promise.withResolvers<string>()
  calls.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValueOnce(reply())
  await mount()
  await page.getByLabelText('原始需求').fill('测试')
  await click('开始澄清')
  await expect.element(button('正在澄清…')).toBeDisabled()
  await shot('start')
  first.resolve(reply(question))
  const input = page.getByLabelText('补充回答')
  await input.fill(answer)
  const width = button('发送').element().getBoundingClientRect().width
  await click('发送')
  await expect.element(button('正在澄清…')).toBeDisabled()
  expect(button('正在澄清…').element().getBoundingClientRect().width).toBe(width)
  await userEvent.keyboard('{Enter}')
  expect(calls).toHaveBeenCalledTimes(2)
  await shot('waiting')
  second.reject(Error('本次请求失败'))
  await expect.element(button('发送')).toBeEnabled()
  await expect.element(input).toHaveValue(answer)
  await click('发送')
  await expect.element(button('核对草稿')).toBeEnabled()
  expect(button('发送').query()).toBeNull()
  await input.fill('补充')
  expect(button('核对草稿').query()).toBeNull()
  await input.clear()
  await expect.element(button('核对草稿')).toBeEnabled()
  await shot('can-review')
  clean()
})

async function reviewed() {
  const fixture = setup()
  const d = await saveDraft(kickoffScope(), {
    ...draftFor('测试'), title, acceptance, answers: [{ topic: '测试目标', question, answer }], assumption, clarified: true,
  })
  await mount()
  await click('核对草稿')
  return { ...fixture, d }
}

it('exposes individual criteria and only includes the inference on explicit adoption', async () => {
  const { calls, clean, d } = await reviewed()
  const last = page.getByLabelText('验收条件 8', { exact: true })
  await expect.element(last).toHaveValue(criteria[7])
  await last.fill('最后一条很长，'.repeat(18))
  expect(last.element().scrollHeight).toBeLessThanOrEqual(last.element().clientHeight + 1)
  await last.fill('最后一条')
  const viewport = last.element().closest<HTMLElement>('[data-scroll-viewport]')!
  viewport.scrollTop = viewport.scrollHeight
  const visible = viewport.getBoundingClientRect()
  for (const name of ['忽略', '加入验收条件']) {
    const rect = button(name).element().getBoundingClientRect()
    expect(rect.top).toBeGreaterThanOrEqual(visible.top)
    expect(rect.bottom).toBeLessThanOrEqual(visible.bottom + 1)
  }
  await click('加入验收条件')
  await expect.element(page.getByLabelText('验收条件 9')).toHaveValue(assumption)
  await click('确认需求')
  await expect.poll(() => calls.mock.calls.length).toBe(1)
  const saved = readDraft(kickoffScope(), d.id)!
  expect(saved.acceptance).toContain('最后一条\n' + assumption)
  expect(saved.assumption).toBe('')
  clean()
})

it('shows diagram progress, failure after closing, and separate cited counts, and locates the exact acceptance clause', async () => {
  const { calls, clean } = await reviewed()
  const pending = Promise.withResolvers<string>()
  calls.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(graph)
  await shot('review')
  await click('确认需求')
  await expect.element(button('正在生成业务流程图')).toBeEnabled()
  expect(calls.mock.calls[0][2]).not.toContain(assumption)
  expect(calls.mock.calls[0][2]).not.toContain('测试目标')
  await shot('diagram-waiting')
  await click('正在生成业务流程图')
  await expect.element(page.getByText('正在整理业务流程…')).toBeVisible()
  pending.reject(Error('fail'))
  await expect.element(button('重试')).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(button('业务流程图生成失败，查看并重试')).toBeVisible()
  await shot('diagram-failure')
  await click('业务流程图生成失败，查看并重试')
  expect(calls).toHaveBeenCalledTimes(1)
  await click('重试')
  await expect.element(page.getByText('引用 1 条回答、2 条验收条件')).toBeVisible()
  await expect.element(button(answer)).toBeVisible()
  const viewport = button(answer).element().closest<HTMLElement>('[data-scroll-viewport]')!
  expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight + 1)
  await shot('diagram')
  await click('测试目标')
  const questionText = page.getByText(question, { exact: true })
  await expect.element(questionText).toBeVisible()
  expect(questionText.element().clientWidth).toBeGreaterThan(viewport.clientWidth * 0.6)
  await page.getByRole('button', { name: /结束静态查看 ·/ }).click()
  await click(criteria[7])
  await expect.element(page.getByRole('dialog', { name: '业务流程图' })).not.toBeInTheDocument()
  await expect.element(page.getByText(criteria[7], { exact: true })).toHaveAttribute('data-picked', 'true')
  expect(calls).toHaveBeenCalledTimes(2)
  clean()
})

it('allows pasting and merging criteria, keeps ignored assumptions out, and does not call the model before confirmation', async () => {
  await page.viewport(320, 700)
  const { calls, clean } = await reviewed()
  const row = (i: number) => page.getByLabelText('验收条件 ' + i, { exact: true })
  await row(8).fill('检查标题\n检查样式')
  await expect.element(row(9)).toHaveValue('检查样式')
  await row(9).click()
  const el = row(9).element() as HTMLTextAreaElement
  el.setSelectionRange(0, 0)
  await userEvent.keyboard('{Backspace}')
  await expect.element(row(8)).toHaveValue('检查标题检查样式')
  expect(row(9).query()).toBeNull()
  await click('忽略')
  await click('返回')
  await click('核对草稿')
  expect(button('加入验收条件').query()).toBeNull()
  await expect.element(row(8)).toHaveValue('检查标题检查样式')
  expect(calls).not.toHaveBeenCalled()
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320)
  await shot('review-mobile')
  clean()
})

it('keeps node details readable with long questions, multiple citations and repeated narrow resizes', async ({ onTestFinished }) => {
  const errors: string[] = []
  const record = (e: ErrorEvent) => { if (e.message.includes('ResizeObserver')) errors.push(e.message) }
  window.addEventListener('error', record)
  onTestFinished(() => window.removeEventListener('error', record))
  const { calls, clean } = await reviewed()
  const data = JSON.parse(graph)
  data.nodes[0].refs.push(...criteria.slice(1).map((_, i) => 'C' + (i + 2)))
  calls.mockResolvedValueOnce(JSON.stringify(data))
  await click('确认需求')
  await click('查看业务流程图')
  await expect.element(button(answer)).toBeVisible()
  const freeze = () => new Promise(resolve => setTimeout(resolve, 160))
  for (const [width, height] of [[1328, 820], [390, 844], [320, 700], [768, 700], [390, 844]]) {
    await page.viewport(width, height)
    await freeze()
    const viewport = button(answer).element().closest<HTMLElement>('[data-scroll-viewport]')!
    expect(viewport.clientHeight).toBeGreaterThan(0)
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight)
    expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1)
    const dialog = viewport.closest<HTMLElement>('[role="dialog"]')!
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight + 1)
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1)
  }
  const sources = button(answer).element().closest<HTMLElement>('[data-scroll-viewport]')!
  const transform = () => document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform
  const before = transform()
  await page.getByRole('button', { name: '放大画布' }).click()
  await expect.poll(transform).not.toBe(before)
  sources.scrollTop = sources.scrollHeight
  expect(sources.scrollTop).toBeGreaterThan(0)
  await page.getByRole('button', { name: /结束静态查看 ·/ }).click()
  await freeze()
  expect(button(criteria[7]).element().closest('[data-scroll-viewport]')?.scrollTop).toBe(0)
  expect(transform()).not.toBe(before)
  expect(errors).toEqual([])
  clean()
})
