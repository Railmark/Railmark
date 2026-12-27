'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { generation, ensureCurrent, subscribeScope } from '../cloud/scope'
import { isDesktopRuntime } from '../cloud/runtime'
import { useTeamStore } from '../cloud/team-store'
import { dispatch, type DispatchJob, type DispatchState } from '../dispatch'
import { DISCUSSION_CHANGED } from '../discussion/inbox'
import type { Comment } from '../discussion/types'
import { consultLocal, consultNode } from '../mygo-consult'
import { t } from '../i18n'
import { readableError } from '../utils'
import { nodeScope, pulseNow } from './device'

type Attempt = { busy: boolean; error?: string }
type Snapshot = { state?: DispatchState; error?: string; local?: string }
interface Store {
  snapshots: Record<number, Snapshot>
  attempts: Record<string, Attempt>
}
const useConsultStore = create<Store>(() => ({ snapshots: {}, attempts: {} }))
const inflight = new Map<number, Promise<Snapshot>>()
subscribeScope(() => {
  inflight.clear()
  useConsultStore.setState({ snapshots: {}, attempts: {} })
})

function context() {
  const { teams, activeTeamId, actors } = useTeamStore.getState()
  const team = teams.find(team => team.id === activeTeamId)
  return { team, actors, cloud: team?.source === 'cloud' }
}

export function loadDispatch(id = 0, fresh = false): Promise<Snapshot> {
  const existing = inflight.get(id)
  if (existing && !fresh) return existing
  const token = generation()
  const read = async (): Promise<Snapshot> => {
    try {
      const [state, local] = await Promise.all([
        dispatch.state(id || undefined),
        isDesktopRuntime() ? consultNode(nodeScope('personal'), 'status').then(n => n.nodeId).catch(() => '') : undefined,
      ])
      return { state, local }
    } catch (e) {
      return { error: readableError(e) }
    }
  }
  const task = read().then(snapshot => {
    ensureCurrent(token)
    if (inflight.get(id) === task) {
      inflight.delete(id)
      useConsultStore.setState(s => ({ snapshots: { ...s.snapshots, [id]: snapshot } }))
    }
    return snapshot
  })
  inflight.set(id, task)
  return task
}

export function useDispatch(id = 0) {
  const snapshot = useConsultStore(s => s.snapshots[id])
  const team = useTeamStore(s => s.teams.find(team => team.id === s.activeTeamId))
  useEffect(() => {
    if (team?.source === 'cloud') void loadDispatch(id).catch(() => {})
  }, [team?.id, team?.source, id])
  return snapshot
}

export function resolveTarget(snapshot: Snapshot | undefined, botId: number) {
  const policy = snapshot?.state?.policies.find(p => p.botId === botId)
  const node = snapshot?.state?.nodes.find(n => policy?.mode === 'team'
    ? n.id === policy.nodeId
    : n.mode === 'personal' && n.mine && (snapshot?.local !== undefined ? n.id === snapshot.local : n.preferred))
  const quote = policy ? JSON.stringify([policy.version, policy.mode, policy.engine, policy.model, policy.meter, node?.id]) : ''
  return { node, policy, quote }
}

export function botQuote(botId: number) {
  return context().cloud ? resolveTarget(useConsultStore.getState().snapshots[0], botId).quote : 'local'
}

export function latestJob(state: DispatchState | undefined, commentId: string, botId: number) {
  return state?.jobs.find(j => j.commentId === commentId && j.botId === botId)
}
export const activeJob = (job?: DispatchJob) => !!job && ['queued', 'claimed', 'started'].includes(job.status)
export const useAttempt = (id: string, bot: number) => useConsultStore(s => s.attempts[id + ':' + bot])

export async function requestBot(row: Comment, botId: number, quote: string, previous?: DispatchJob) {
  const token = generation()
  const key = row.id + ':' + botId
  if (useConsultStore.getState().attempts[key]?.busy) return
  function set(attempt: Attempt) {
    if (token === generation()) useConsultStore.setState(s => ({ attempts: { ...s.attempts, [key]: attempt } }))
  }
  set({ busy: true })
  const { cloud, team, actors } = context()
  try {
    if (!team || !actors.some(a => a.id === botId && a.teamId === team.id && a.enabled && a.kind === 'bot'))
      throw Error(t('Bot 已停用或不在当前团队'))
    if (!cloud) {
      if (!isDesktopRuntime() || !team.spaceKey) throw Error(t('本地空间请在桌面端咨询 Bot'))
      const result = await consultLocal({ teamId: team.id, spaceKey: team.spaceKey,
        requirementId: row.requirementId, commentId: row.id, botId })
      if (result.error) throw Error(result.error)
    } else {
      const snapshot = await loadDispatch(row.requirementId, true)
      ensureCurrent(token)
      if (snapshot.error) throw Error(snapshot.error)
      const last = latestJob(snapshot.state, row.id, botId)
      if (last?.status === 'answered' || activeJob(last)) return
      if (last?.status === 'unknown') throw Error(t('结果待核对，请联系管理员'))
      const target = resolveTarget(snapshot, botId)
      if (!target.policy) throw Error(t('请管理员先配置 Bot 的执行授权'))
      if (target.quote !== quote || last?.id !== previous?.id) throw Error(t('授权或设备已变化，请核对后重试'))
      if (target.policy.mode === 'personal' && snapshot.local === '') throw Error(t('请先配对当前电脑'))
      const job = await dispatch.ask({
        requirementId: row.requirementId, commentId: row.id, botId, mode: target.policy.mode,
        version: target.policy.version, nodeId: target.node?.id, retryOf: last?.id,
      })
      ensureCurrent(token)
      if (activeJob(job) && isDesktopRuntime()) pulseNow()
    }
  } catch (e) {
    set({ busy: false, error: readableError(e) })
    return
  } finally {
    if (token === generation()) {
      if (cloud) void loadDispatch(row.requirementId, true).catch(() => {})
      window.dispatchEvent(new Event(DISCUSSION_CHANGED))
      if (useConsultStore.getState().attempts[key]?.busy) set({ busy: false })
    }
  }
}

export async function askCommentBots(row: Comment, _rows: Comment[], quotes: Record<number, string> = {}) {
  await Promise.all(Array.from(new Set(row.botMentions)).map(bot => requestBot(row, bot, quotes[bot])))
}
