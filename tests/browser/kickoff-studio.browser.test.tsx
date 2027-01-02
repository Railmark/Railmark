import { expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { KickoffDock, KickoffEntry } from '@/components/workspace/kickoff/entry'
import { setup } from './kickoff-fixture'
import { draftFor } from '@/lib/kickoff/draft'
import { discardDraft, kickoffScope, readDraft, saveDraft } from '@/lib/kickoff/storage'
import { businessCachePrefix } from '@/lib/kickoff/business'
import { Automation } from '@/lib/mygo-automation'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
const button = (name: string) => page.getByRole('button', { name, exact: true })
const screenshot = (name: string) => page.screenshot({ path: '../../.vitest/kickoff/' + name + '.png' })
const rules = [
  ['操作权限', '仅限工作区管理员'],
  ['重试入口', '在投递记录详情中操作'],
  ['适用状态', '仅允许重试投递失败的记录'],
  ['次数限制', '每条记录最多重试 3 次'],
  ['重复操作', '投递中禁用重试按钮'],
  ['请求内容', '复用原始请求体'],
  ['投递成功', '投递成功后隐藏重试入口'],
  ['操作记录', '每次重试记录操作人、时间和结果'],
]

it('keeps pencils out of the reading path, edits in place, confirms before generating the diagram, and never dispatches on close', async () => {
  const { calls, clean } = setup()
  const scope = kickoffScope()
  const original = 'Webhook 投递失败后，管理员需要在后台手动重试。'
  const title = '支持手动重试失败的 Webhook 投递'
  const answers = rules.map(([topic, answer]) => ({ topic, answer, question: topic + '如何确定？' }))
  const acceptance = answers.map((a) => a.answer).join('\n')
  const saved = await saveDraft(scope, { ...draftFor(original), title, clarified: true, answers, acceptance })
  await page.viewport(1328, 820)
  await render(<KickoffEntry />)
  await button('需求助手').click()
  await button('核对草稿').click()
  const first = button('修改第 1 条'),
    other = button('修改第 2 条')
  const opacity = () => getComputedStyle(first.element().querySelector('svg')!).opacity
  await expect.poll(opacity).toBe('0')
  await first.hover()
  await expect.poll(opacity).toBe('1')
  expect(getComputedStyle(other.element().querySelector('svg')!).opacity).toBe('0')
  await screenshot('studio-hover-1328')
  expect(calls).not.toHaveBeenCalled()
  await button('确认需求').click()
  await expect.element(page.getByText('需求已确认', { exact: true })).toBeVisible()
  await expect.poll(() => calls.mock.calls.length).toBe(1)
  expect(JSON.parse(calls.mock.calls[0][2]).operation).toBe('diagram')
  expect(readDraft(scope, saved.id)?.confirmed).toBe(true)
  await screenshot('studio-summary-1328')
  await button('查看业务流程图').click()
  await expect.element(page.getByRole('button', { name: /完成 ·/ })).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(button('安排执行')).toBeVisible()
  calls.mockResolvedValueOnce(
    JSON.stringify({
      title,
      question: '',
      topic: '',
      assumption: '',
      acceptance: acceptance.replace('3 次', '5 次'),
      lookup: '',
      choice: '',
      reason: '',
      steps: [],
    }),
  )
  await button('修改第 4 条').click()
  await page.getByLabelText('修改回答').fill('每条记录最多重试 5 次')
  await button('保存修改').click()
  await expect.element(button('确认需求')).toBeVisible()
  expect(readDraft(scope, saved.id)?.answers).toHaveLength(8)
  expect(readDraft(scope, saved.id)?.answers[3].answer).toContain('5 次')
  expect(readDraft(scope, saved.id)?.confirmed).toBe(false)
  expect(button('业务流程图').query()).toBeNull()
  await button('确认需求').click()
  await expect.poll(() => calls.mock.calls.filter((c) => JSON.parse(c[2]).operation === 'diagram').length).toBe(2)
  await button('安排执行').click()
  await expect.element(button('预览开工')).toBeEnabled()
  expect(readDraft(scope, saved.id)?.arrangement?.bots.length).toBe(1)
  await button('稍后安排').click()
  await expect.element(button('继续安排')).toBeVisible()
  await button('继续安排').click()
  await expect.element(button('预览开工')).toBeVisible()
  expect(calls.mock.calls.filter((c) => JSON.parse(c[2]).operation === 'create')).toHaveLength(1)
  clean()
  await button('稍后安排').click()
  await expect.element(button('保存退出')).toBeVisible()
  await button('保存退出').click()
  await discardDraft(scope, saved.id)
  expect(Object.keys(localStorage).filter((k) => k.startsWith(businessCachePrefix(scope, saved.id)))).toHaveLength(0)
})

it('keeps unsent text with its pool draft across unmounts without consuming a model turn', async () => {
  const { calls, clean } = setup()
  let id = ''
  const target = document.createElement('div')
  target.style.cssText = 'height:620px;width:360px'
  document.body.append(target)
  const mount = () =>
    render(
      <KickoffDock
        target={target}
        placement="floating"
        onMove={() => {}}
        onCollapse={() => {}}
        draftId={id || undefined}
        onDraftId={(set) => {
          id = set
        }}
      />,
    )
  try {
    const first = await mount()
    const raw = page.getByLabelText('原始需求')
    await raw.fill('只写到一半的需求')
    await first.unmount()
    expect(id).toBeTruthy()
    const second = await mount()
    await expect.element(raw).toHaveValue('只写到一半的需求')
    expect(calls).not.toHaveBeenCalled()
    await button('开始澄清').click()
    const reply = page.getByLabelText('补充回答')
    await reply.fill('未发出的回复')
    await second.unmount()
    const third = await mount()
    await expect.element(reply).toHaveValue('未发出的回复')
    expect(calls).toHaveBeenCalledTimes(1)
    await third.unmount()
    clean()
  } finally {
    target.remove()
  }
})

it('no execution runtime leaves a real manual path and no automatic private bot generation', async () => {
  const { calls, clean } = setup()
  vi.mocked(Automation.detectBotRunners).mockResolvedValue([])
  const saved = await saveDraft(kickoffScope(), {
    ...draftFor('测试人工交接'),
    title: '手动接手',
    confirmed: true,
    clarified: true,
    acceptance: '可接手',
  })
  await render(<KickoffEntry />)
  await button('需求助手').click()
  await button('安排执行').click()
  await expect.element(button('预览开工')).toBeEnabled()
  expect(readDraft(kickoffScope(), saved.id)?.manual).toBe(true)
  expect(calls).not.toHaveBeenCalled()
  await button('预览开工').click()
  await expect.element(button('开始执行')).toBeVisible()
  const confirm = button('开始执行').element() as HTMLButtonElement
  expect(confirm.disabled).toBe(true)
  confirm.click()
  await expect.element(button('开始执行')).toBeEnabled()
  clean()
})
