import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { readWebSnapshot, writeWebSnapshot } from '@/lib/cloud/web-workspace-store'
import { createCollabLedger } from '@/lib/collab/ledger'
import { useCollab } from '@/lib/collab/store'
import { useInbox } from '@/lib/discussion/inbox'
import { inboxMember } from '@/lib/inbox/model-pending'
import { reviewItems } from '@/lib/inbox/model-review-items'
import { visitInboxTarget } from '@/lib/inbox/navigation'
import type { InboxItem, InboxTarget } from '@/lib/inbox/types'
import { ARCHETYPE_GLOBAL_KEY } from '@/lib/page-archetype'
import { WorkspaceAdapter as api } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { CollabRoute } from '@/components/workspace/shell/collab-route'
import { RoomProvider } from '@/components/workspace/collab/rooms'
import { RequirementDetail } from '@/components/workspace/requirement/requirement-detail'
import { useWorkspaceNavigation } from '@/components/workspace/shell/use-workspace-navigation'
import { seed } from './handoff-fixture'
import { session, now } from './collab-fixture'

const located = vi.fn()
const error = vi.fn()
const button = (name: string) => page.getByRole('button', { name, exact: true })
const row = (target: InboxTarget): InboxItem => ({
  id: 'row', source: target.kind === 'room' || target.kind === 'comment' ? 'mentions' : 'review',
  target, title: '消息', action: '测试', createdAt: now, pending: target.kind === 'gate', unread: true,
})

function Harness({ target }: { target: InboxTarget }) {
  const store = useWorkspace()
  const nav = useWorkspaceNavigation({ ...store, enterProject: vi.fn() })
  const { data, view } = store
  if (!data) return null
  return <div className="h-dvh" ref={nav.viewport}>
    {view === 'my-work' && store.myWorkSection === 'inbox' && <button onClick={() => nav.showInboxTarget(row(target), located, error)}>打开消息</button>}
    {view === 'requirement' && <RequirementDetail ref={nav.detailNavigation}
      requirement={data.requirements.find(r => r.id === store.requirementId)!} requirements={data.requirements}
      projects={data.projects} versions={data.versions} onBack={nav.back} backLabel={nav.backLabel}
      onOpenRequirement={nav.showRequirement} onChanged={vi.fn()} onProject={vi.fn()} onGit={vi.fn()} />}
    {view === 'collab' && <CollabRoute onRequirement={nav.showRequirement}
      onBack={nav.origin?.view === 'my-work' && nav.origin.section === 'inbox' ? nav.back : undefined} />}
  </div>
}

beforeEach(async () => {
  await page.viewport(1300, 880)
  sessionStorage.clear()
})
afterEach(() => {
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  useCollab.setState(useCollab.getInitialState(), true)
  useInbox.setState(useInbox.getInitialState(), true)
})

it.each(['studio', 'island'])('I5 resolves the exact child reply before marking it once and returns (%s)', async style => {
  localStorage.setItem(ARCHETYPE_GLOBAL_KEY, style)
  if (style === 'island') await page.viewport(390, 844)
  const { id } = await seed()
  await useWorkspace.getState().quickCreateSubIssue(id, '退款子任务', 'none', '')
  const requirementId = useWorkspace.getState().data!.requirements.find(r => r.parentId === id)!.id
  const root = crypto.randomUUID()
  const commentId = crypto.randomUUID()
  await api.postComment(requirementId, { id: root, body: '原文' })
  await api.postComment(requirementId, { id: commentId, replyTo: root, body: '此处需要确认' })
  useWorkspace.getState().openInbox()
  await render(<Harness target={{ kind: 'comment', requirementId, commentId }} />)
  located.mockImplementationOnce(() => expect(document.activeElement?.id).toBe(commentId))
  await button('打开消息').click()
  await expect.poll(() => located.mock.calls.length).toBe(1)
  expect(document.activeElement?.id).toBe(commentId)
  expect(error).not.toHaveBeenCalled()
  if (style === 'island') await button('返回正文').click()
  await button('返回收件箱').click()
  await expect.element(button('打开消息')).toBeVisible()
  expect(located).toHaveBeenCalledTimes(1)
})

it('I5 opens the original handoff after resubmission and keeps edits when leaving is canceled', async () => {
  const { id } = await seed()
  const { plan, openInbox } = useWorkspace.getState()
  const planning = () => useWorkspace.getState().data!.planning!
  const command = { kind: 'handoff' as const, requirementId: id, expectedRound: 0, summary: '首次提交',
    questions: [{ id: '1', revision: 0, question: '超限怎么办', suggestion: '', impact: '', required: true, answer: '' }] }
  await plan({ ...command, action: 'submit' }, planning().revision)
  const first = planning().handoffs[0]
  await plan({ ...command, action: 'return', expectedRound: 1, questions: first.questions, reason: '补说明' }, planning().revision)
  const returned = planning().handoffs[1]
  await plan({ ...command, action: 'submit', expectedRound: 1, questions: returned.questions, summary: '二次提交' }, planning().revision)
  const snapshot = readWebSnapshot()
  // Cloud and local writes can share a timestamp. The return is the second
  // non-draft event, even if a draft was saved between the two actions.
  const events = snapshot.planning!.handoffs
  events.splice(1, 0, { ...events[0], action: 'draft' })
  for (const event of events) event.createdAt = now
  writeWebSnapshot(snapshot)
  await useWorkspace.getState().reload()
  const { actors } = useTeamStore.getState()
  const [target] = reviewItems({ data: useWorkspace.getState().data!, actors, cloud: false, readIds: new Set(),
    actorId: returned.engineerId, sessions: [], history: [{ id: 'handoff:' + id + ':1:returned:2', requirementId: id,
      kind: 'handoff', revision: 1, status: 'returned', createdAt: now }] })
  expect(target.target).toMatchObject({ eventOrdinal: 2, eventAt: now })
  openInbox()
  await render(<Harness target={target.target} />)
  await button('打开消息').click()
  await expect.element(page.getByRole('region', { name: '第 1 版交接快照' }).getByText('补说明')).toBeVisible()
  await expect.poll(() => located.mock.calls.length).toBe(1)
  await expect.element(button('最终确认')).not.toBeInTheDocument()
  await button('回到第 2 版').click()
  await button('产品确认').click()
  await page.getByLabelText('产品结论 1').fill('保留此答复')
  await button('返回收件箱').click()
  await button('继续编辑').click()
  await expect.element(page.getByLabelText('产品结论 1')).toHaveValue('保留此答复')
  expect(planning().handoffs).toHaveLength(4)
  expect(error).not.toHaveBeenCalled()
})

it.each(['room', 'gate'] as const)('I5 focuses the matching %s record and restores Inbox', async kind => {
  const { id, engineerId } = await seed()
  const actorId = inboxMember(useTeamStore.getState())!.id
  const teamId = useTeamStore.getState().activeTeamId
  const ledger = createCollabLedger({ actorId, teamId, cloud: false, spaceKey: '' })
  const saved = await ledger.save({ ...session, revision: 0, requirementId: id, creatorActorId: actorId,
    gate: { ...session.gate!, ownerActorId: actorId }, messages: [...session.messages,
      { type: 'human', actorId: engineerId, text: '再次交给你', id: 'reassigned', stageIndex: 0, createdAt: now,
        intervention: { revision: 1, requirementRevision: 1, kind: 'assign', field: 'approverId', from: engineerId, targetId: actorId } }] })
  useCollab.setState({ key: scopeKey(), sessions: [saved], ledger })
  const roomKey = 'railmark.collab.rooms.' + JSON.stringify([scopeKey(), actorId])
  localStorage.setItem(roomKey, JSON.stringify({ [saved.id]: { readThrough: 0, preference: {}, messages: [
    { id: 'discussion', seq: 1, kind: 'message', actorId: engineerId, text: '群消息', received: true, mentions: [actorId], createdAt: now },
  ] } }))
  const messageId = kind === 'gate' ? 'gate' : 'discussion'
  useWorkspace.getState().openInbox()
  await render(<RoomProvider><Harness target={{ kind, sessionId: saved.id, messageId, assignmentId: 'gate' }} /></RoomProvider>)
  await button('打开消息').click()
  await expect.poll(() => located.mock.calls.length).toBe(1)
  expect(document.activeElement?.closest('[data-message]')?.getAttribute('data-message')).toBe(messageId)
  expect(error).not.toHaveBeenCalled()
  if (kind === 'gate') {
    expect(useCollab.getState().inboxHistory).toBe(true)
    await button('前往当前事项').click()
    expect(useCollab.getState().inboxHistory).toBe(false)
  }
  await button('返回收件箱').click()
  await expect.element(button('打开消息')).toBeVisible()
  expect(located).toHaveBeenCalledTimes(1)
})

it('I5 rejects inaccessible targets and late results after switching workspace, without losing drafts', async () => {
  const { id } = await seed()
  const target = { kind: 'comment' as const, requirementId: id, commentId: crypto.randomUUID() }
  const visit = () => visitInboxTarget(row(target), located, error, vi.fn())
  useWorkspace.getState().openInbox()
  await visit()
  expect(error).toHaveBeenCalledTimes(1)
  const view = await render(<textarea data-workspace-dirty="true" aria-label="草稿" />)
  await page.getByLabelText('草稿').click()
  await userEvent.keyboard('留下草稿')
  await visit()
  await expect.element(page.getByLabelText('草稿')).toHaveValue('留下草稿')
  expect(error).toHaveBeenCalledTimes(2)
  await view.unmount()
  const rows = await api.postComment(id, { id: target.commentId, body: '在旧空间' })
  const pending = Promise.withResolvers<typeof rows>()
  vi.spyOn(api, 'comments').mockReturnValueOnce(pending.promise)
  const late = visit()
  await useTeamStore.getState().createTeam('另一个空间', 'NEXT')
  pending.resolve(rows)
  await late
  expect(located).not.toHaveBeenCalled()
  expect(error).toHaveBeenCalledTimes(2)
  expect(useWorkspace.getState().view).not.toBe('requirement')
  expect(useInbox.getState().target).toBeUndefined()
})
