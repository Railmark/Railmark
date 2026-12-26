'use client'

import { useEffect, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import { useCollab, useCollabList, mayOverride, select, send, comment, retryComment, controlPi, rename } from '@/lib/collab/store'
import { useActivity } from '@/lib/collab/activity-sync'
import { piControlReady } from '@/lib/collab/activity-events'
import { needsRetest } from '@/lib/collab/documents'
import { currentMember } from '@/lib/collab/plan'
import type { Requirement } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { CollabPage } from '../collab/collab-page'

function report<T extends unknown[]>(action: (...args: T) => Promise<void>) {
  return async (...args: T) => {
    const ledger = useCollab.getState().ledger
    try { await action(...args) }
    catch (error) {
      if (ledger === useCollab.getState().ledger) useCollab.setState({ error: readableError(error) })
      throw error
    }
  }
}

export function CollabRoute({ onRequirement }: { onRequirement: (req: Requirement) => void }) {
  const team = useTeamStore()
  const data = useWorkspace(s => s.data)
  const sessions = useCollabList()
  const { id, docId, anchor, events, busy, error, offline, ledger, conflicts } = useCollab()
  const session = sessions.find(s => s.id === id) ?? sessions[0]
  const conflict = conflicts.find(c => c.local.id === session?.id)
  async function resolveConflict(merge: boolean) {
    if (!conflict || !ledger) return
    await ledger.resolve(conflict, merge)
    const sessions = await ledger.list()
    if (useCollab.getState().ledger === ledger)
      useCollab.setState({ sessions, conflicts: ledger.conflicts(), offline: ledger.offline(), error: '', docId: undefined })
  }
  const req = data?.requirements.find(r => r.id === session?.requirementId)
  const { member } = currentMember(team)
  const [, setNow] = useState(Date.now)
  const active = !!session && busy.includes(session.id)
  const plan = session?.messages.at(-1)
  const pendingPi = active && plan?.type === 'plan' && team.actors.some(a => a.id === plan.actorId && a.botEngine === 'pi')
  const piRunId = pendingPi && piControlReady(events[session.id], session.runId) ? session.runId : undefined
  const lock = !active && session?.lease && Date.parse(session.lease.expiresAt) > Date.now() ? session.lease : undefined
  useActivity(session?.id)
  useEffect(() => {
    if (session && session.id !== id) select(session.id)
    if (!lock) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Date.parse(lock.expiresAt) - Date.now() + 10))
    return () => clearTimeout(timer)
  }, [id, session, lock])
  const frozen = !req || req.state === 'canceled' || data?.versions.some(v => v.id === req.versionId && v.state === 'released')
  return <CollabPage sessions={sessions} session={session} docId={docId} anchor={anchor} select={select}
    consumeAnchor={(sessionId, target) => {
      const state = useCollab.getState()
      if (state.id === sessionId && state.anchor === target) useCollab.setState({ anchor: undefined })
    }}
    actors={team.actors} myActorId={member?.id ?? 0} events={session ? events[session.id] ?? [] : []}
    busy={active || !!lock} readOnly={!!conflict || !!lock || frozen || !member} offline={offline} canOverride={mayOverride(session)}
    error={lock ? lock.owner + ' 正在本机执行' + lock.stage : error}
    branches={req?.projects.map(d => [d.projectName, d.branch].filter(Boolean).join('/')) ?? []}
    send={report(send)} rename={report(rename)} comment={report(comment)} retryComment={report(retryComment)}
    conflict={conflict} resolveConflict={report(resolveConflict)}
    staleReport={!!session && needsRetest(session, req)} piRunId={piRunId} piWaiting={pendingPi && !piRunId} control={report(controlPi)}
    openPool={() => useWorkspace.getState().openVersion(0)}
    openRequirement={key => {
      const target = data?.requirements.find(r => r.id === key)
      if (target) onRequirement(target)
    }} />
}
