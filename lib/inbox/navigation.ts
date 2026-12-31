import { generation, scopeKey, subscribeScope } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { readRoomSnapshot } from '../collab/room-sync'
import { useCollab } from '../collab/store'
import { DISCUSSION_CHANGED, goToSource, useInbox } from '../discussion/inbox'
import { t } from '../i18n'
import { WorkspaceAdapter } from '../workspace-adapter'
import { useWorkspace } from '../workspace-store'
import { inboxMember } from './model-pending'
import { gateAssignmentId, handoffOrigin } from './model-review'
import type { InboxItem, InboxTarget } from './types'

type Destination = { view: 'requirement', id: number } | { view: 'collab' }
type Visit = {
  target: InboxTarget
  cancel: () => void
  located: () => void
}

// Only the view which succeeded in focusing the requested source can acknowledge a visit.
let current: Visit | undefined

export function acknowledgeInboxSource(source: Parameters<typeof goToSource>[0]) {
  if (!source || current?.target !== source) return false
  current.located()
  return true
}

export function inboxMessageKind(id: string, anchor?: string) {
  const target = current?.target
  if (target && 'sessionId' in target && target.sessionId === id && target.messageId === anchor) return target.kind
}

export function acknowledgeInboxMessage(id: string, anchor: string) {
  if (inboxMessageKind(id, anchor)) current?.located()
}

function blocked() {
  return !!document.querySelector('[data-workspace-dirty="true"], [role="dialog"], [role="alertdialog"]')
}

async function checkMessage(target: Extract<InboxTarget, { sessionId: string }>, actorId: number, cloud: boolean) {
  const { ledger, key } = useCollab.getState()
  if (!ledger || !actorId || key !== scopeKey()) throw Error()
  const sessions = await ledger.list()
  const session = sessions.find(s => s.id === target.sessionId)
  if (!session || ledger.offline() || ledger.conflicts().some(c => c.local.id === session.id)
      || ledger !== useCollab.getState().ledger) throw Error()
  const room = await readRoomSnapshot(session, actorId, cloud)
  if (ledger !== useCollab.getState().ledger || !room.isMember) throw Error()
  if (target.kind === 'room') {
    if (!room.messages.some(m => m.id === target.messageId && m.received)) throw Error()
  } else if (!session.messages.some(m => m.id === target.messageId)) throw Error()
  return session
}

export async function visitInboxTarget(item: InboxItem, onLocated: () => void, onError: (message: string) => void,
  record: (destination: Destination) => void) {
  current?.cancel()
  const token = generation()
  const state = useTeamStore.getState()
  const cloud = state.teams.find(t => t.id === state.activeTeamId)?.source === 'cloud'
  const actorId = inboxMember(state)?.id
  const target = item.target
  const valid = () => generation() === token && (target.kind === 'comment' ||
    actorId === inboxMember(useTeamStore.getState())?.id)
  let visiting = false
  function cancel() {
    if (current !== visit) return
    current = undefined
    unwatch()
    unbind()
    clearTimeout(timer)
    if (!visiting) return
    if (useInbox.getState().target === target) goToSource(undefined)
    const chat = useCollab.getState()
    if ('sessionId' in target && chat.id === target.sessionId && chat.anchor === target.messageId)
      useCollab.setState({ anchor: undefined })
  }
  function fail() {
    if (current !== visit) return
    cancel()
    if (valid()) onError(blocked() ? t('请先完成当前编辑，再打开消息。') : t('无法定位原记录，请检查网络或访问权限后重试。'))
  }
  const visit: Visit = {
    target, cancel,
    located() {
      if (current !== visit) return
      cancel()
      if (valid()) onLocated()
    },
  }
  current = visit
  const unbind = subscribeScope(cancel)
  const timer = window.setTimeout(fail, 15000)
  let unwatch = useWorkspace.subscribe((s, prev) => {
    if (s.view !== prev.view || s.requirementId !== prev.requirementId || !s.data) cancel()
  })
  try {
    if (blocked() || (cloud && !navigator.onLine)) return fail()
    if (target.kind === 'comment') {
      const rows = await WorkspaceAdapter.comments(target.requirementId)
      if (!rows.some(r => r.id === target.commentId && r.requirementId === target.requirementId)) return fail()
    } else if (target.kind === 'handoff') {
      if (!actorId) return fail()
      await useWorkspace.getState().reload()
      if (!handoffOrigin(target, useWorkspace.getState().data?.planning?.handoffs ?? [])) return fail()
    }
    const session = 'sessionId' in target ? await checkMessage(target, actorId ?? 0, cloud) : undefined
    if (current !== visit || !valid() || blocked()) return fail()
    const store = useWorkspace.getState()
    const id = 'requirementId' in target ? target.requirementId : session?.requirementId
    const req = store.data?.requirements.find(r => r.id === id)
    if (!req) return fail()
    unwatch()
    visiting = true
    if ('requirementId' in target) {
      record({ view: 'requirement', id: req.id })
      goToSource(target)
      store.openRequirement(req.id, req.versionId)
      if (target.kind === 'comment') window.dispatchEvent(new Event(DISCUSSION_CHANGED))
    } else if (session) {
      const { sessions } = useCollab.getState()
      if (sessions.some(s => s.id === session.id && s.revision > session.revision)) return fail()
      const inboxHistory = item.source === 'review' && (!item.pending || session.gate?.id !== target.messageId ||
        session.gate.ownerActorId !== actorId || !!target.assignmentId && target.assignmentId !== gateAssignmentId(session))
      record({ view: 'collab' })
      useCollab.setState({ sessions: [session, ...sessions.filter(s => s.id !== session.id)], inboxHistory,
        id: session.id, anchor: target.messageId, docId: undefined, error: '' })
      store.openCollab()
    }
    unwatch = useWorkspace.subscribe(s => {
      if ('requirementId' in target ? s.view !== 'requirement' || s.requirementId !== id : s.view !== 'collab') cancel()
    })
  } catch {
    fail()
  }
}
