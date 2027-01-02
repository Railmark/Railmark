import { it, expect, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { seed, Detail } from './handoff-fixture'
import { InboxProvider } from '@/components/workspace/inbox/provider'
import { InboxPage } from '@/components/workspace/inbox/page'
import { visitInboxTarget } from '@/lib/inbox/navigation'
import { Messages } from '@/components/workspace/discussion/messages'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import { useInbox, INBOX_CHANGED } from '@/lib/discussion/inbox'
import * as client from '@/lib/cloud/supabase-client'

function GuardedDetail() {
  const data = useWorkspace((s) => s.data)
  const view = useWorkspace(s => s.view)
  const section = useWorkspace(s => s.myWorkSection)
  return data ? <InboxProvider show={() => useWorkspace.getState().openInbox()} blocked={false}
    navigate={(item, ack, fail) => void visitInboxTarget(item, ack, fail, () => {})}>
    <Messages />
    {view === 'my-work' && section === 'inbox' && <div className="h-dvh"><InboxPage /></div>}
    {view === 'requirement' && <Detail />}
  </InboxProvider> : null
}
vi.mock('@/lib/cloud/supabase-client', { spy: true })
it('C3 重连补齐，定位后仅标一条，撤权时清理', async () => {
  const { id } = await seed()
  const data = useWorkspace.getState().data
  const { activeTeamId: t, teams } = useTeamStore.getState()
  useTeamStore.setState({
    teams: teams.map((team) => ({ ...team, source: 'cloud' })),
    user: { id: 'u', name: '小林', email: '' },
  })
  useWorkspace.setState({ data })
  const rows = ['a', 'b'].map((id2) => ({
    id: crypto.randomUUID(),
    requirementId: id,
    body: '评论' + id2,
    authorName: '测试成员',
    authorId: 2,
    createdAt: new Date().toISOString(),
  }))
  let online = false,
    denied = false
  const seen = new Set<string>()
  const rpc = vi.fn(async (name, p) => {
    expect(p.t).toBe(t)
    if (name === 'personal_inbox') return { data: { events: [], readIds: [] } }
    if (denied) return { error: { code: '42501', message: '无权访问' } }
    if (name === 'discussion') return { data: rows }
    if (!online) throw new Error('断线')
    p.seen?.forEach((key: string) => seen.add(key))
    return { data: rows.map((r) => ({ ...r, excerpt: r.body, readAt: seen.has(r.id) ? r.createdAt : null })) }
  })
  vi.mocked(client.getSupabase).mockReturnValue({
    rpc,
    from: () => {
      throw new Error('offline')
    },
  } as unknown as ReturnType<typeof client.getSupabase>)
  const bootstrap = vi.spyOn(useTeamStore.getState(), 'bootstrap').mockResolvedValue()
  await render(
    <>
      <GuardedDetail />
    </>,
  )
  await expect.poll(() => useInbox.getState().error).toBeTruthy()
  online = true
  window.dispatchEvent(new Event('online'))
  await page.getByRole('button', { name: /收件箱，2 条未读/ }).click()
  expect(seen.size).toBe(0)
  await page.getByRole('button', { name: /评论b/ }).click()
  await page.getByRole('button', { name: '定位原记录', exact: true }).click()
  await expect.poll(() => [...seen]).toEqual([rows[1].id])
  await expect.element(page.getByRole('button', { name: /收件箱，1 条未读/ })).toBeVisible()
  await expect.poll(()=>document.activeElement?.id).toBe(rows[1].id)
  denied = true
  window.dispatchEvent(new Event(INBOX_CHANGED))
  await expect.poll(() => bootstrap.mock.calls.length).toBeGreaterThan(0)
  await expect.element(page.getByText('评论b')).not.toBeInTheDocument()
  expect(useInbox.getState().items).toEqual([])
  expect(useWorkspace.getState().data).toBeNull()
})
