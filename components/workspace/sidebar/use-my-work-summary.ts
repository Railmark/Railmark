'use client'

import { useMemo } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollabList } from '@/lib/collab/store'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'
import { inboxMember, pendingForMember } from '@/lib/inbox/model-pending'
import { useWorkspace } from '@/lib/workspace-store'
import { useRoomData } from '../collab/rooms'
import { computeActorWorkloads } from '../team/workload-utils'

export interface MyWorkSummary {
  myActor?: TeamActor
  waiting: number
  myPendingHandoffs: number
  pendingActionCount: number
  myOpenReqs: number
  totalPercent: number
  overloaded: boolean
  activeCollabCount: number
}

export function useMyWorkSummary(requirements: Requirement[] = []): MyWorkSummary {
  const data = useWorkspace(state => state.data)
  const { user, teams, activeTeamId, actors } = useTeamStore()
  const sessions = useCollabList()
  const rooms = useRoomData()?.rooms
  const myActor = inboxMember({ actors, teams, activeTeamId, user })

  return useMemo(() => {
    const cloud = teams.find(team => team.id === activeTeamId)?.source === 'cloud'
    const myOpenReqs = myActor ? requirements.filter(r => r.state !== 'done' && r.state !== 'canceled'
      && (r.assigneeActorId === myActor.id || (!r.assigneeActorId && r.assignee === myActor.displayName))).length : 0
    const pending = myActor && data && pendingForMember({ data, actors, actorId: myActor.id, cloud, sessions, rooms })
    const myPendingHandoffs = pending?.handoffs.length ?? 0
    const waiting = pending?.gates.length ?? 0
    const activeCollabCount = sessions.filter(item => item.status === 'running').length + waiting
    const workload = myActor ? computeActorWorkloads(data).get(myActor.id) : undefined
    const totalPercent = workload?.percent ?? 0
    const overloaded = Boolean(workload?.overloaded)
    return {
      myActor,
      waiting,
      myPendingHandoffs,
      pendingActionCount: waiting + myPendingHandoffs,
      myOpenReqs,
      totalPercent,
      overloaded,
      activeCollabCount,
    }
  }, [actors, activeTeamId, data, myActor, requirements, rooms, sessions, teams])
}
