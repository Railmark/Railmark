import { afterEach, expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useWorkspace } from '@/lib/workspace-store'
import { setGlobalArchetype } from '@/lib/page-archetype'
import { Detail, seed, submitQuestions } from './handoff-fixture'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
afterEach(() => {
  document.documentElement.classList.remove('dark')
  setGlobalArchetype('studio')
})
const layout = () => document.querySelector<HTMLElement>('article[data-island]')!
const viewport = () => document.getElementById('requirement-detail-title')!.closest<HTMLElement>('[data-slot=scroll-area-viewport]')!
const waitForLayout = async () => {
  await document.fonts.ready
  await new Promise(resolve => setTimeout(resolve, 350))
}
const capture = async (name: string) => {
  await waitForLayout()
  const node = layout()
  expect(node.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
  for (const pane of node.querySelectorAll<HTMLElement>('[data-slot=scroll-area-viewport]')) {
    expect(pane.scrollWidth, name).toBeLessThanOrEqual(pane.clientWidth + 1)
  }
  await page.screenshot({ path: '../../.vitest/review/detail-' + name + '.png' })
}
async function openDetail() {
  await page.viewport(1366, 820)
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  const req = makeReq({
    id: 2, key: 'PAY-2', versionId: 10, title: '线下退款回写商管', state: 'in_progress', direction: '资金结算',
    updatedAt: '2026-12-19T11:35:00+08:00', assignee: '徐青', plannedDate: '2026-12-17', labels: ['资金结算', '演示'],
    background: '财务完成线下退款后，商管需要展示打款信息，方便商户核对到账情况。',
    implementation: '收到打款回调后，按流水号更新退款记录。商管展示到账时间和流水号。',
    scope: '商管退款详情页、资金结算回写接口',
    acceptance: '线下打款成功后，商管显示实际到账时间和退款流水号。\n同一流水号重复回调，只保留一笔退款记录。',
    projects: [makeDelivery(1, 'merchant-web')],
  })
  const requirements = [req, ...['回写接口按流水号去重', '商管展示线下打款凭证'].map((title, i) =>
    makeReq({ id: 22 + i, key: 'PAY-' + (22 + i), parentId: 2, title, versionId: 10, plannedDate: req.plannedDate, assignee: i ? '徐青' : '陈越' }))]
  localStorage.setItem('railmark.web_workspace.v1:web:1', JSON.stringify({
    projects: [makeProject(1, 'merchant-web')], versions: [makeVersion({ id: 10, name: 'v2.8 交付冲刺' })], requirements,
  }))
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.poll(() => useWorkspace.getState().data?.requirements.length).toBe(3)
  await button('本地项目').click()
  await page.getByText(req.title, { exact: true }).click()
  await expect.element(button('编辑需求内容')).toBeVisible()
}

test('详情正文在切换布局及缩小窗口时不会被属性栏遮挡', async () => {
  await openDetail()
  await capture('studio')
  document.documentElement.classList.add('dark')
  await button('编辑需求内容').click()
  const toolbar = page.getByRole('group', { name: '正文工具栏' })
  await expect.element(toolbar).toBeVisible()
  await capture('editor-open')
  const scroll = viewport().scrollTop
  await toolbar.hover()
  await capture('editor')
  expect(viewport().scrollTop).toBe(scroll)
  const editor = toolbar.element().parentElement!.getBoundingClientRect()
  const strip = layout().querySelector('[data-handoff-collapsed]')!.getBoundingClientRect()
  expect(editor.left).toBeCloseTo(strip.left, 0)
  expect(editor.right).toBeCloseTo(strip.right, 0)
  const bar = viewport().parentElement!.querySelector('[data-slot=scroll-area-scrollbar]')!.getBoundingClientRect()
  const divider = page.getByRole('separator', { name: '调整属性栏宽度' }).element().getBoundingClientRect()
  expect(bar.left - editor.right).toBeGreaterThanOrEqual(3)
  expect(divider.left).toBeGreaterThanOrEqual(bar.right)
  expect(viewport().scrollHeight).toBeGreaterThan(viewport().clientHeight)
  await button('取消').click()
  setGlobalArchetype('island')
  const tab = (name: string) => page.getByRole('tab', { name })
  await expect.element(tab('交接')).toBeVisible()
  await capture('island')
  expect(layout().getBoundingClientRect().bottom - viewport().getBoundingClientRect().bottom).toBeCloseTo(15, 0)
  await tab('属性').click()
  await capture('attributes')
  await tab('讨论 0').click()
  await capture('discussion')
  await page.viewport(390, 800)
  await capture('phone')
  await button('属性').click()
  await expect.element(button('返回正文')).toBeVisible()
  await capture('overlay')
  const overlay = layout().querySelector('[data-overlay=true]')!.getBoundingClientRect()
  expect(overlay.bottom).toBeGreaterThanOrEqual(viewport().getBoundingClientRect().bottom)
  await button('返回正文').click()
  await expect.element(button('编辑需求内容')).toBeVisible()
  await page.viewport(320, 730)
  await button('编辑需求内容').click()
  await expect.element(toolbar).toBeVisible()
  await capture('phone-editor')
})

test('Island 保持交接主操作在右侧，讨论和日志输入区不出现拖动角', async () => {
  await page.viewport(1060, 800)
  await seed()
  const studio = await render(<Detail />)
  await submitQuestions()
  await studio.unmount()
  setGlobalArchetype('island')
  document.documentElement.classList.add('dark')
  await render(<Detail />)
  const confirm = button('产品确认')
  await expect.element(confirm).toBeVisible()
  const right = confirm.element().getBoundingClientRect()
  const transfer = button('转交').element().getBoundingClientRect()
  expect(right.left - transfer.right).toBeCloseTo(8, 0)
  expect(right.right).toBeCloseTo(confirm.element().parentElement!.getBoundingClientRect().right, 0)
  await capture('confirm')
  await page.getByRole('tab', { name: /讨论/ }).click()
  const comment = page.getByRole('textbox', { name: '评论内容' })
  await expect.element(comment).toBeVisible()
  expect(getComputedStyle(comment.element()).resize).toBe('none')
  await comment.fill('需要确认退款流水号')
  await page.getByRole('tab', { name: '属性' }).click()
  await page.getByRole('button', { name: /修改日志/ }).click()
  const note = page.getByRole('textbox', { name: '日志内容' })
  await expect.element(note).toBeVisible()
  expect(getComputedStyle(note.element()).resize).toBe('none')
  const action = button('记一条日志').element()
  expect(action.getBoundingClientRect().top - note.element().getBoundingClientRect().bottom).toBeCloseTo(8, 0)
  await capture('log')
  await page.getByRole('tab', { name: /讨论/ }).click()
  await expect.element(comment).toHaveValue('需要确认退款流水号')
  await comment.fill('')
})
