import { useTeamStore } from '../cloud/team-store'
import { sessionActors } from './session-actors'
import { context, requirement, save, useCollab } from './store'
import { intervene, type Action } from './interventions'
import type { Room } from './room-model'
import type { CollabSession } from './types'

export async function commitIntervention(expected: CollabSession, room: Room, action: Action) {
  const { ledger, member, session } = context(expected.id)
  const { busy, offline, conflicts } = useCollab.getState()
  if (!session || session.revision !== expected.revision || offline || busy.includes(session.id) ||
      conflicts.some(c => c.local.id === session.id)) throw Error('会话已变化，请刷新后再核对')
  const req = requirement(session.requirementId)
  const next = intervene(session, sessionActors(session, useTeamStore.getState().actors), member.id, room, req, action)
  useCollab.setState({ busy: [...busy, session.id], error: '' })
  let token: string | undefined
  try {
    token = await ledger.acquire(session)
    if (context(session.id).ledger !== ledger || requirement(req.id).revision !== req.revision)
      throw Error('需求内容已变化，请核对后重试')
    await save(ledger, next, token)
  } finally {
    try {
      if (token) await ledger.release(session.id, token)
    } finally {
      if (useCollab.getState().ledger === ledger)
        useCollab.setState(state => ({ busy: state.busy.filter(id => id !== session.id), offline: ledger.offline() }))
    }
  }
}
