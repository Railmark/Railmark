import { afterEach, expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useWorkspace } from '@/lib/workspace-store'
import { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } from '@/lib/page-archetype'
import { Detail, seed, submitQuestions } from './handoff-fixture'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
afterEach(() => {
  document.documentElement.classList.remove('dark')
  localStorage.removeItem(ARCHETYPE_GLOBAL_KEY)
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

function selectText(root: Element, needle: string) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const start = node.textContent?.indexOf(needle) ?? -1
    if (start < 0) continue
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + needle.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    ;(root as HTMLElement).focus()
    document.dispatchEvent(new Event('selectionchange'))
    return
  }
  throw new Error(`Text not found: ${needle}`)
}

async function openDetail() {
  await page.viewport(1366, 820)
  setGlobalArchetype('studio')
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
  await expect.element(page.getByRole('textbox', { name: '需求正文' })).toBeVisible()
}

test('默认直编、划词 BubbleMenu 零跳动，Island 单一 18px 主壳含内嵌 17px 副岛与唯一收起钮', async () => {
  await openDetail()
  await expect.element(button('编辑需求内容')).not.toBeInTheDocument()
  await expect.element(button('编辑属性')).not.toBeInTheDocument()
  await expect.element(page.getByRole('navigation', { name: '切换需求' })).not.toBeInTheDocument()
  await capture('studio')

  document.documentElement.classList.add('dark')
  const doc = page.getByRole('textbox', { name: '需求正文' })
  const beforeFocusY = doc.element().getBoundingClientRect().top
  await doc.click()
  await expect.element(page.getByRole('toolbar', { name: '快捷格式' })).not.toBeInTheDocument()
  expect(Math.abs(doc.element().getBoundingClientRect().top - beforeFocusY)).toBeLessThanOrEqual(0.5)

  selectText(doc.element(), '线下退款')
  await expect.element(page.getByRole('toolbar', { name: '快捷格式' })).toBeVisible()
  expect(Math.abs(doc.element().getBoundingClientRect().top - beforeFocusY)).toBeLessThanOrEqual(0.5)
  await capture('editor-inline')

  // Switch to Island archetype: single 18px .detail shell, borderless topbar, inset 17px rail inside studioBody
  setGlobalArchetype('island')
  await waitForLayout()
  await expect.element(page.getByRole('tab', { name: '交接' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('tab', { name: /讨论/ })).not.toBeInTheDocument()
  await expect.element(page.getByRole('tab', { name: '属性' })).toHaveAttribute('aria-selected', 'true')
  await expect.element(page.getByRole('tab', { name: '变更与日志' })).toHaveAttribute('aria-selected', 'false')
  await expect.element(page.getByRole('region', { name: '需求属性' })).toBeVisible()
  await expect.element(page.getByRole('button', { name: /版本：v2\.8 交付冲刺/ })).toBeVisible()

  const detailShell = layout().querySelector<HTMLElement>('[class*="detail"]')!
  const railFrame = layout().querySelector<HTMLElement>('aside[aria-label="属性与助手"]')!
  expect(getComputedStyle(detailShell).borderRadius).toBe('18px')
  expect(getComputedStyle(railFrame).borderRadius).toBe('17px')
  expect(detailShell.contains(railFrame)).toBe(true)
  await expect.element(page.getByText('属性即改即存')).not.toBeInTheDocument()
  const firstHeading = doc.element().querySelector('h2')
  if (firstHeading) expect(getComputedStyle(firstHeading).marginTop).toBe('0px')
  const closeBtns = page.getByRole('button', { name: '收起右侧面板', exact: true }).elements()
  expect(closeBtns).toHaveLength(1)
  await capture('island')

  // Collapse & expand right rail from topbar toggle
  await button('收起右侧面板').click()
  await expect.element(button('展开右侧面板')).toBeVisible()
  await button('展开右侧面板').click()
  await expect.element(button('收起右侧面板')).toBeVisible()

  // Phone overlay check
  await page.viewport(390, 800)
  await capture('phone')
  await button('打开属性').click()
  await expect.element(button('返回正文')).toBeVisible()
  await capture('overlay')
  const overlay = layout().querySelector('[data-overlay=true]')!.getBoundingClientRect()
  expect(overlay.bottom).toBeGreaterThanOrEqual(viewport().getBoundingClientRect().bottom - 1)
  await button('返回正文').click()
  await expect.element(page.getByRole('textbox', { name: '需求正文' })).toBeVisible()

  await page.viewport(320, 730)
  await capture('phone-narrow')
})

test('Island 保持交接和讨论常驻中岛，右副岛常驻展开变更与日志 Timeline 并可提交日志', async () => {
  await page.viewport(1060, 800)
  setGlobalArchetype('studio')
  await seed()
  const studio = await render(<Detail />)
  await submitQuestions()
  await studio.unmount()

  setGlobalArchetype('island')
  document.documentElement.classList.add('dark')
  await render(<Detail />)

  await page.getByRole('button', { name: /交接详情/ }).click()
  const confirm = button('产品确认')
  await expect.element(confirm).toBeVisible()
  const transfer = button('转交')
  await expect.element(transfer).toBeVisible()
  const confirmRect = confirm.element().getBoundingClientRect()
  const transferRect = transfer.element().getBoundingClientRect()
  expect(confirmRect.right).toBeCloseTo(confirm.element().parentElement!.getBoundingClientRect().right, 0)
  expect(transferRect.right).toBeCloseTo(transfer.element().parentElement!.getBoundingClientRect().right, 0)
  await capture('confirm')

  const comment = page.getByRole('textbox', { name: '评论内容' })
  await expect.element(comment).toBeVisible()
  expect(getComputedStyle(comment.element()).resize).toBe('none')
  await comment.fill('需要确认退款流水号')

  // Activity Timeline is a peer tab right after 属性, inside a stationary rounded insetCard
  await page.getByRole('tab', { name: '变更与日志' }).click()
  const timeline = page.getByRole('region', { name: '变更与日志' })
  await expect.element(timeline).toBeVisible()
  const note = page.getByRole('textbox', { name: '日志内容' })
  await expect.element(note).toBeVisible()
  expect(getComputedStyle(note.element()).resize).toBe('none')
  await note.fill('已核对商管打款流水号字段')
  await button('记一条日志').click()
  await expect.element(timeline.getByText('已核对商管打款流水号字段')).toBeVisible()
  await capture('log')

  await expect.element(comment).toHaveValue('需要确认退款流水号')
  await comment.fill('')
})
