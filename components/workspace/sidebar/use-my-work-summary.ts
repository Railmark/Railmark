'use client'

import { useMemo } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { decisions, useCollabList } from '@/lib/collab/store'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'
import { eligibleRecipients } from '@/lib/planning/handoff-ownership'
import { handoffTasks } from '@/lib/planning/handoff-tasks'
import { useWorkspace } from '@/lib/workspace-store'
import { findCurrentUserActor } from '../team/squad-actor-picker'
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

  return useMemo(() => {
    const cloud = teams.find(team => team.id === activeTeamId)?.source === 'cloud'
    const myActor = findCurrentUserActor(actors, cloud ? user?.id : 'local-owner')
      ?? (!cloud ? actors.find(a => a.kind === 'human' && a.enabled) : undefined)
    const myOpenReqs = myActor ? requirements.filter(r => r.state !== 'done' && r.state !== 'canceled'
      && (r.assigneeActorId === myActor.id || (!r.assigneeActorId && r.assignee === myActor.displayName))).length : 0
    const myPendingHandoffs = myActor && data?.planning
      ? handoffTasks(data, eligibleRecipients(actors)).filter(task => !task.frozen && task.ownerId === myActor.id).length : 0
    const waiting = decisions(sessions, myActor?.id).length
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
  }, [actors, activeTeamId, data, requirements, sessions, teams, user?.id])
}
