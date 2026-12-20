import { t } from '../i18n'
import { useTeamStore } from '../cloud/team-store'
import type { TeamActor } from '../cloud/types'
import type { Requirement } from '../mygo'
import type { Profiles } from './roster'
import type { Handoff } from './types'
import type { Board } from './workspace'

export function eligibleRecipients(actors?: TeamActor[]) {
  const state = useTeamStore.getState()
  const cloud = state.teams.find((team) => team.id === state.activeTeamId)?.source === 'cloud'
  return new Set(
    (actors ?? state.actors)
      .filter((a) => a.teamId === state.activeTeamId && a.enabled && a.kind === 'human' && (!cloud || !!a.userId))
      .map((a) => a.id),
  )
}

export function transferRound(round: Handoff, productActorId: number, engineerId: number, reason: string) {
  const pending = !productActorId || !engineerId
  const stage = round.status === 'transfer' ? (round.resumeStatus ?? 'returned') : round.status
  const event: Handoff = {
    ...round,
    action: 'transfer',
    actorId: 0,
    actorName: t('本地记录'),
    createdAt: new Date().toISOString(),
    reason,
    productActorId,
    engineerId,
    status: pending ? 'transfer' : stage,
    resumeStatus: pending && (stage === 'confirmed' || stage === 'product' || stage === 'returned') ? stage : undefined,
  }
  return event
}

// Keep the delivery owner separate from the actors who can act on the open round.
export function recordTransfer(data: Board, item: Requirement, event: Handoff) {
  data.planning.handoffs.push(event)
  Object.assign(item, {
    engineerId: event.engineerId,
    productActorId: event.productActorId,
    revision: (item.revision ?? 0) + 1,
    updatedAt: event.createdAt,
  })
}

// Called in the Web snapshot transaction. SQLite and PostgreSQL do this on the version state transition.
export function onWebReopen(data: Board & { profiles?: Profiles }) {
  const frozen = new Map(data.versions.filter(v => v.state === 'released').map(v => [v.id, v.ownerId]))
  return () => {
    const reopened = new Set(data.versions.filter((v) => v.state === 'open' && frozen.has(v.id)).map((v) => v.id))
    if (!reopened.size) return
    const latest = new Map(data.planning.handoffs.map((h) => [h.requirementId, h]))
    const eligible = eligibleRecipients()
    const valid = (id: number) => eligible.has(id) && data.profiles?.[id]?.enabled !== false
    for (const v of data.versions) {
      if (!reopened.has(v.id) || !v.ownerId || valid(v.ownerId)) continue
      if (v.ownerId !== frozen.get(v.id)) throw new Error(t('版本负责人已失效，请重新选择'))
      v.ownerId = 0
    }
    function resolve(id: number) {
      if (valid(id)) return id
      const candidate = data.profiles?.[id]?.handoffSuccessorId
      return candidate && valid(candidate) ? candidate : 0
    }
    for (const item of data.requirements) {
      if (!reopened.has(item.versionId) || item.state === 'canceled') continue
      const round = latest.get(item.id)
      if (!round || round.status === 'continued' || round.status === 'canceled') continue
      const product = resolve(round.productActorId)
      const engineer = resolve(round.engineerId)
      if (product === round.productActorId && engineer === round.engineerId) continue
      recordTransfer(data, item, transferRound(round, product, engineer, t('版本重开，原交接成员已失效')))
    }
  }
}
