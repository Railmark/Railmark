import { afterEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { MyWorkPage } from '@/components/workspace/team/my-work-page'
import { InboxPage } from '@/components/workspace/inbox/page'
import { InboxProvider } from '@/components/workspace/inbox/provider'
import { Messages } from '@/components/workspace/discussion/messages'
import { useTeamStore } from '@/lib/cloud/team-store'
import * as client from '@/lib/cloud/supabase-client'
import { INBOX_CHANGED, useInbox } from '@/lib/discussion/inbox'
import { setAppLocale } from '@/lib/i18n'
import { inboxMember } from '@/lib/inbox/model-pending'
import { useWorkspace } from '@/lib/workspace-store'
import { seed } from './handoff-fixture'

vi.mock('@/lib/cloud/supabase-client', { spy: true })
const button = (name: string) => page.getByRole('button', { name, exact: true })

afterEach(() => {
  setAppLocale('zh-CN')
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  useInbox.setState(useInbox.getInitialState(), true)
})

it('I1/I3/I4/I5 我的工作内切换收件箱，铃铛直达，两栏预览标已读零位移，返回聚焦原行', async () => {
  await page.viewport(1280, 880)
  const { id } = await seed()
  const productActorId = inboxMember(useTeamStore.getState())!.id
  const { plan, data } = useWorkspace.getState()
  await plan({ kind: 'handoff', action: 'submit', productActorId, requirementId: id,
    expectedRound: 0, summary: '请核实退款规则',
    questions: [{ id: '1', revision: 0, question: '最多几次', suggestion: '', impact: '', required: true, answer: '' }],
  }, data!.planning!.revision)
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  const inboxTab = page.getByRole('tab', { name: /^收件箱/ })
  const workTab = page.getByRole('tab', { name: '工作事项' })
  await expect.element(button('我的工作').getByText('未读 1', { exact: true })).toBeVisible()
  await expect.element(button('收件箱')).not.toBeInTheDocument()
  await button('我的工作').click()
  await expect.element(workTab).toHaveAttribute('aria-selected', 'true')
  await expect.element(inboxTab.getByText('1', { exact: true })).toBeVisible()
  await page.screenshot({ path: '../../.vitest/work-inbox/work.png' })
  const query = page.getByRole('searchbox', { name: '筛选事项、编号或分支…' })
  await query.fill('退款')
  await inboxTab.click()
  await expect.element(inboxTab).toHaveAttribute('aria-selected', 'true')
  await expect.element(button('我的工作')).toHaveAttribute('aria-current', 'page')
  await expect.element(page.getByLabelText('收件箱预览')).toBeVisible()
  await page.screenshot({ path: '../../.vitest/work-inbox/inbox.png' })
  expect(useWorkspace.getState().view).toBe('my-work')
  expect(useWorkspace.getState().myWorkSection).toBe('inbox')
  await workTab.click()
  await expect.element(query).toHaveValue('退款')
  await button('收件箱，1 条未读').click()
  await expect.element(inboxTab).toHaveAttribute('aria-selected', 'true')
  const row = page.getByRole('button', { name: /请核实退款规则/ })
  const beforeRect = row.element().getBoundingClientRect()
  await button('全部标为已读（1）').click()
  await expect.element(button('收件箱，0 条未读')).toBeVisible()
  const afterRect = row.element().getBoundingClientRect()
  expect(Math.abs(afterRect.left - beforeRect.left)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(afterRect.height - beforeRect.height)).toBeLessThanOrEqual(0.5)
  await expect.element(page.getByLabelText('收件箱预览').getByText('已读', { exact: true })).toBeVisible()
  await button('待我处理 1').click()
  await row.click()
  await expect.element(row).toHaveAttribute('aria-current', 'true')
  await button('前往处理').click()
  await expect.element(button('返回收件箱')).toBeVisible()
  await button('返回收件箱').click()
  await expect.element(inboxTab).toHaveAttribute('aria-selected', 'true')
  await expect.element(button('待我处理 1')).toHaveAttribute('aria-pressed', 'true')
  await expect.element(row).toHaveFocus()
  await button('需求池').click()
  await button('我的工作').click()
  await expect.element(workTab).toHaveAttribute('aria-selected', 'true')
  await inboxTab.click()
  await expect.element(button('未读 0')).toBeVisible()
  expect(useWorkspace.getState().data?.planning?.handoffs).toHaveLength(1)
})

it('窄屏未绑席位时也能用键盘切到收件箱并读取本人回复', async () => {
  await page.viewport(320, 740)
  const { id } = await seed()
  const data = useWorkspace.getState().data!
  const { teams } = useTeamStore.getState()
  useTeamStore.setState({ teams: teams.map(team => ({ ...team, source: 'cloud' })), actors: [],
    user: { id: 'no-seat', name: '小周', email: '' } })
  useWorkspace.setState({ data })
  useWorkspace.getState().openMyWork()
  const rpc = vi.fn(async name => name === 'personal_inbox' ? { data: { events: [], readIds: [] } } : { data: [{
    id: crypto.randomUUID(), requirementId: id, authorId: 2, authorName: '小林', excerpt: '回复给账号',
    createdAt: '2026-12-30T12:00:00Z', mentioned: false, repliedToMe: true,
  }] })
  vi.mocked(client.getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof client.getSupabase>)
  await render(<div className="h-dvh"><InboxProvider blocked={false} show={useWorkspace.getState().openInbox} navigate={vi.fn()}>
    <MyWorkPage data={data} onOpenRequirement={vi.fn()} onOpenSquad={vi.fn()} onOpenTeam={vi.fn()} />
  </InboxProvider></div>)
  await expect.element(button('前往团队与成员')).toBeVisible()
  const work = page.getByRole('tab', { name: '工作事项' })
  const inbox = page.getByRole('tab', { name: /^收件箱/ })
  await expect.element(inbox).toBeVisible()
  const trigger = work.element() as HTMLElement
  trigger.focus()
  await userEvent.keyboard('{ArrowRight}{Enter}')
  await expect.element(inbox).toHaveAttribute('aria-selected', 'true')
  await expect.element(page.getByRole('button', { name: /回复给账号/ })).toBeVisible()
  await page.screenshot({ path: '../../.vitest/work-inbox/mobile.png' })
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth)
  await work.click()
  await expect.element(button('前往团队与成员')).toBeVisible()
})

it('I1/I4 窄屏分页时加入新回复，批量只提交点击时的快照，失败仅重试原记录', async () => {
  await page.viewport(390, 844)
  const { id } = await seed()
  const data = useWorkspace.getState().data
  const { teams } = useTeamStore.getState()
  useTeamStore.setState({ teams: teams.map(team => ({ ...team, source: 'cloud' })), user: { id: 'reader', name: '小林', email: '' } })
  useWorkspace.setState({ data })
  const seen = new Set<string>()
  const make = (i: number) => ({
    id: String(i), requirementId: id, authorName: '小周', authorId: 2,
    createdAt: new Date(1700000000000 + i * 1000).toISOString(), mentioned: true, repliedToMe: true, excerpt: '回复 #' + i,
  })
  const rows = Array.from({ length: 31 }, (_, i) => make(i + 1))
  const writes: string[][] = []
  const rpc = vi.fn(async (name, args) => {
    if (name === 'personal_inbox') return { data: { events: [], readIds: [] } }
    if (args.seen) {
      writes.push(args.seen)
      if (writes.length === 1) {
        rows.push(make(33))
        return { error: { message: 'retry' } }
      }
      for (const key of args.seen) seen.add(key)
    }
    return { data: rows.map(row => ({ ...row, readAt: seen.has(row.id) ? row.createdAt : undefined })) }
  })
  vi.mocked(client.getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof client.getSupabase>)
  await render(<div className="h-dvh"><InboxProvider blocked={false} show={vi.fn()} navigate={vi.fn()}>
    <Messages /><InboxPage />
  </InboxProvider></div>)
  await button('未读 31').click()
  await button('加载更早的消息').click()
  await expect.element(page.getByText(/回复 #1$/).first()).toBeInTheDocument()
  rows.push(make(32))
  window.dispatchEvent(new Event(INBOX_CHANGED))
  await expect.element(button('有新消息，点击查看')).toBeVisible()
  await expect.element(page.getByText(/回复 #32/)).not.toBeInTheDocument()
  await button('全部标为已读（32）').click()
  await expect.element(button('仅重试失败项')).toBeVisible()
  window.dispatchEvent(new Event(INBOX_CHANGED))
  await expect.element(button('未读 33')).toBeVisible()
  await button('仅重试失败项').click()
  await expect.element(button('未读 1')).toBeVisible()
  expect(writes[1]).toEqual(writes[0])
  expect(seen.size).toBe(32)
  expect(seen.has('33')).toBe(false)
  await button('有新消息，点击查看').click()
  await expect.element(page.getByText(/回复 #33/).first()).toBeVisible()
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth)
  setAppLocale('en-US')
  await expect.element(button('Unread 1')).toBeVisible()
  await page.getByRole('button', { name: /回复 #33/ }).click()
  await expect.element(page.getByLabelText('Inbox preview').getByText(/Replied to you and mentioned you/).first()).toBeVisible()
})

it('I1/I6 审核接口尚未升级时保留原评论和读回执，重试时不会重置', async () => {
  await page.viewport(1280, 880)
  const { id } = await seed()
  const data = useWorkspace.getState().data
  const { teams } = useTeamStore.getState()
  useTeamStore.setState({ teams: teams.map(team => ({ ...team, source: 'cloud' })), user: { id: 'reader', name: '小林', email: '' } })
  useWorkspace.setState({ data })
  let upgraded = false
  let read = false
  const commentId = crypto.randomUUID()
  const rpc = vi.fn(async (name, args) => {
    if (name === 'personal_inbox') return upgraded ? { data: { events: [], readIds: [] } }
      : { error: { code: 'PGRST202', message: '审核提醒暂时不可用' } }
    if (args.seen?.includes(commentId)) read = true
    return { data: [{
      id: commentId, requirementId: id, authorId: 2, authorName: '小周', excerpt: '来自旧版的评论',
      createdAt: '2026-12-30T12:00:00Z', mentioned: false, readAt: read ? '2026-12-30T12:01:00Z' : null,
    }] }
  })
  vi.mocked(client.getSupabase).mockReturnValue({ rpc } as unknown as ReturnType<typeof client.getSupabase>)
  await render(<div className="h-dvh"><InboxProvider blocked={false} show={vi.fn()} navigate={vi.fn()}>
    <Messages /><InboxPage />
  </InboxProvider></div>)
  const alert = page.getByRole('alert')
  await expect.element(alert.getByText('消息状态 · 审核提醒暂时不可用', { exact: true })).toBeVisible()
  expect(alert.element().textContent).toContain('部分消息尚未同步，计数可能不完整')
  await expect.element(page.getByText('来自旧版的评论').first()).toBeVisible()
  await page.getByLabelText('收件箱预览').getByRole('button', { name: '标为已读', exact: true }).click()
  await expect.element(button('未读 0')).toBeVisible()
  expect(read).toBe(true)
  upgraded = true
  await button('重试').click()
  await expect.element(button('收件箱，0 条未读')).toBeVisible()
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
  await expect.element(page.getByText('来自旧版的评论').first()).toBeVisible()
})
