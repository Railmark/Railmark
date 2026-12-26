'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { useTeamStore } from '../cloud/team-store'
import { scopeKey, generation, ensureCurrent } from '../cloud/scope'
import { useWorkspace } from '../workspace-store'
import { readableError } from '../utils'
import { t } from '../i18n'
import { Automation } from '../mygo-automation'
import type { Requirement } from '../mygo'
import type { TeamWorkflow } from '../cloud/types'
import { createCollabLedger } from './ledger'
import type { ActivityEvent, CollabSession, CollabView } from './types'
import { currentMember, checkRunners, newSession, stagesFor } from './plan'
import { conclude, message, pause, reply } from './relay'
import { commentEdit, retryEdit, type CommentEdit } from './comment-edit'
import { revise } from './revision'
import { execute } from './runner'
import { mirrorMilestones } from './milestones'
import { updateEvents } from './activity-sync'
import { piControlReady } from './activity-events'
import { VerificationBlock } from './verification-block'
import { blockVerification, verificationReply } from './verification-gate'

type Session = CollabSession
type Ledger = ReturnType<typeof createCollabLedger<Session>>
type State = {
  conflicts: ReturnType<Ledger['conflicts']>
  key: string, ledger?: Ledger, sessions: Session[], id?: string, docId?: string, anchor?: string,
  events: Record<string, ActivityEvent[]>, busy: string[], error: string, offline: boolean
}
const controls = new Map<string, AbortController>()
const empty: State = { conflicts: [], key: '', sessions: [], events: {}, busy: [], error: '', offline: false }
export const useCollab = create<State>(() => empty)
const { getState: get, setState: set } = useCollab
const noSessions: Session[] = []

export function useCollabList() {
  const key = useTeamStore(scopeKey)
  return useCollab(s => s.key === key ? s.sessions : noSessions)
}

export function decisions(list: Session[], id?: number) {
  const mine = list.filter(s => id && s.status === 'blocked' && s.gate?.ownerActorId === id)
  return [...new Map(mine.map(s => [s.gate!.id, s])).values()]
}

export function select(id: string, docId?: string, anchor?: string) {
  set({ id, docId, anchor, error: '' })
}
export function openSession(id: string, docId?: string, anchor?: string) {
  select(id, docId, anchor)
  useWorkspace.getState().openCollab()
}

function space() {
  const { cloud, team } = currentMember()
  return cloud ? scopeKey() : team?.spaceKey ?? ''
}

export function useCollabSync() {
  const key = useTeamStore(scopeKey)
  const initialized = useTeamStore(s => s.initialized)
  const actorId = useTeamStore(s => currentMember(s).member?.id)
  useEffect(() => {
    const { team, cloud } = currentMember()
    set({ ...empty, key, id: undefined, docId: undefined, anchor: undefined, ledger: undefined })
    if (!team || !initialized || !actorId) return
    const ledger = createCollabLedger<Session>({ teamId: team.id, spaceKey: team.spaceKey ?? '', actorId, cloud })
    set({ ledger })
    const refresh = async () => {
      try {
        const sessions = await ledger.list()
        if (get().ledger === ledger) set({ sessions, conflicts: ledger.conflicts(), offline: ledger.offline(), error: ledger.syncError() || (get().offline ? '' : get().error) })
      } catch (e) { if (get().ledger === ledger) set({ error: readableError(e) }) }
    }
    void refresh()
    return ledger.subscribe(refresh)
  }, [key, initialized, actorId])
}

function context(id?: string) {
  const { ledger, key, sessions } = get()
  const { member, team, cloud } = currentMember()
  if (!member || !team || !ledger || key !== scopeKey()) throw Error('请等待当前团队加载完成')
  const session = sessions.find(s => s.id === id)
  return { ledger, member, team, cloud, session }
}

function requirement(id: number) {
  const data = useWorkspace.getState().data
  const req = data?.requirements.find(r => r.id === id)
  if (!req || req.state === 'canceled' || data?.versions.some(v => v.id === req.versionId && v.state === 'released'))
    throw Error('需求已冻结或不存在')
  return req
}

async function save(ledger: Ledger, s: Session, token?: string) {
  const before = get().sessions.find(item => item.id === s.id)
  const next = await ledger.save({ ...s, updatedAt: new Date().toISOString() }, token)
  if (get().ledger !== ledger) throw Error('工作区已切换')
  set({ sessions: [next, ...get().sessions.filter(item => item.id !== s.id)], offline: ledger.offline(), conflicts: ledger.conflicts() })
  if (token) await mirrorMilestones(before, next, currentMember().member?.id ?? 0, space()).catch(() => {
    // Decisions on a second computer have no corresponding local Go run.
  })
  return next
}

export async function launch(req: Requirement, flow: TeamWorkflow, name: string, onReady: (id: string) => void = openSession) {
  const { ledger } = context()
  const stages = stagesFor(req, flow)
  const epoch = generation()
  await checkRunners(stages, useTeamStore.getState().actors)
  ensureCurrent(epoch)
  const fresh = requirement(req.id)
  const s = await save(ledger, newSession(fresh, flow, name, stages))
  onReady(s.id)
  void run(s).catch(e => { if (ledger === get().ledger) set({ error: readableError(e) }) })
}

export function mayOverride(s?: Session) {
  const { team, member } = currentMember()
  const req = useWorkspace.getState().data?.requirements.find(r => r.id === s?.requirementId)
  return !!member && (team?.role === 'admin' || team?.role === 'owner' || req?.productActorId === member.id)
}

export async function rename(id: string, name: string) {
  const { ledger, session } = context(id)
  if (!session || !name.trim()) throw Error('请输入会话名称')
  await save(ledger, { ...session, name: name.trim() })
}

export async function comment(docId: string, anchor: string, text: string) {
  const { ledger, session: s, member } = context(get().id ?? get().sessions[0]?.id)
  if (!s || get().busy.includes(s.id)) throw Error('当前无法提交批注')
  requirement(s.requirementId)
  const row = { docId, anchor, text, actorId: member.id, createdAt: new Date().toISOString() }
  const edit = commentEdit(s, row, useTeamStore.getState().actors)
  if (edit) await run(s, undefined, undefined, edit)
  else await save(ledger, { ...s, comments: [...s.comments, row] })
}

export async function retryComment(id: string, index: number) {
  const { ledger, session: before, member } = context(id)
  if (!before || get().busy.includes(id)) throw Error('当前批注不可重试')
  const sessions = await ledger.list()
  const fresh = sessions.find(s => s.id === id)
  if (get().ledger !== ledger || context(id).member.id !== member.id || get().busy.includes(id))
    throw Error('当前批注不可重试')
  const conflicts = ledger.conflicts()
  set({ sessions, conflicts, offline: ledger.offline() })
  if (!fresh || ledger.offline() || conflicts.some(c => c.local.id === id)) throw Error('当前批注不可重试')
  const edit = retryEdit(before, fresh, index, member.id, useTeamStore.getState().actors)
  if (edit) await run(fresh, undefined, undefined, edit)
}

export const controlPi: NonNullable<CollabView['control']> = async (id, runId, action, text) => {
  const { session } = context(id)
  const plan = session?.messages.at(-1)
  const actor = useTeamStore.getState().actors.find(item => item.id === plan?.actorId)
  if (!session || session.runId !== runId || plan?.type !== 'plan' || actor?.botEngine !== 'pi' ||
      !get().busy.includes(id) || controls.get(id)?.signal.aborted !== false) throw Error('当前轮次已结束')
  if (!piControlReady(get().events[id], runId)) throw Error(t('当前阶段暂不接收 Pi 指令，请等待 Pi 开始回复'))
  await Automation.agentControl(space(), id, runId, action, text.trim())
}

export const send: CollabView['send'] = async (text, action) => {
  const { session: s } = context(get().id ?? get().sessions[0]?.id)
  if (!s) throw Error('请选择协作会话')
  if (action === 'abort') {
    controls.get(s.id)?.abort()
    if (s.runId) await Automation.agentControl(space(), s.id, s.runId, 'abort', '').catch(() => {})
    return
  }
  await run(s, text, action)
}

async function run(initial: Session, text?: string, action?: Parameters<CollabView['send']>[1],
  edit?: CommentEdit) {
  const { id } = initial
  const { member, ledger, cloud } = context(id)
  if (get().busy.includes(id)) throw Error('当前会话正在执行')
  const epoch = generation()
  const actors = useTeamStore.getState().actors
  const req = requirement(initial.requirementId)
  let s = text === undefined ? initial : initial.gate?.verification
    ? verificationReply(initial, req, member.id, text, action) : reply(initial, member.id, text, action, mayOverride(initial), actors, req, cloud)
  const key = space()
  set({ busy: [...get().busy, id], error: '' })
  const control = new AbortController()
  controls.set(id, control)
  let lease: string | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let lost: unknown
  try {
    lease = await ledger.acquire(initial)
    const token = lease
    timer = setInterval(() => void ledger.renew(id, token).then(() => {
      if (get().ledger === ledger && controls.get(id) === control) set({ offline: ledger.offline() })
    }).catch(e => {
      if (controls.get(id) !== control || control.signal.aborted) return
      lost = e
      control.abort(e)
      if (s.runId) void Automation.agentControl(key, id, s.runId, 'abort', '').catch(() => {})
    }), 30000)
    if (text !== undefined) s = await save(ledger, s, token)
    if (edit) {
      await ledger.confirmExecution(s, token)
      control.signal.throwIfAborted()
      const stage = s.stages[edit.stageIndex]
      const bot = actors.find(a => a.id === stage.actorId && a.enabled && a.kind === 'bot')
      if (!bot) throw Error('修订成员已停用')
      const { commentIndex, stageIndex, row } = edit
      const comments = row ? [...s.comments, row] : s.comments
      const { docId, anchor } = comments[commentIndex]
      s = await save(ledger, message({ ...s, comments, runId: crypto.randomUUID() }, bot.id, 'plan',
        '我会根据批注修订「' + anchor + '」。', { stageIndex, commentIndex }), token)
      const promptComments = [...s.comments.filter((_, i) => i !== commentIndex), s.comments[commentIndex]]
      await ledger.confirmExecution(s, token)
      control.signal.throwIfAborted()
      const result = await execute({ ...s, comments: promptComments, stageIndex }, req, bot, key, cloud, ev => {
        if (generation() === epoch) updateEvents(id, [ev])
      }, control.signal, true)
      ensureCurrent(epoch)
      control.signal.throwIfAborted()
      if (req.revision !== requirement(req.id).revision) throw Error('需求内容已变化，请核对后重试')
      const revised = revise(s, req, bot.id, docId, anchor, result, member.id)
      const saved = await save(ledger, revised, token)
      if (get().docId === docId) set({ docId: saved.docs.at(-1)?.id })
      if (saved.status !== 'running' || saved.messages.at(-1)?.returnTo == null) return
      s = saved
      edit = undefined
    }
    while (s.status === 'running') {
      ensureCurrent(epoch)
      control.signal.throwIfAborted()
      if (req.revision !== requirement(s.requirementId).revision) throw Error('需求内容已变化，请核对后重试')
      const stage = s.stages[s.stageIndex]
      const actor = actors.find(a => a.id === stage.actorId && a.enabled)
      if (!actor) throw Error('节点成员已停用')
      if (actor.kind === 'human') {
        const review = stage.slot === 'review'
        s = await save(ledger, pause(s, actor.id, actor.id, review ? 'acceptance' : 'question',
          review ? '请核对验收报告、缺陷与未核对项后拍板。' : '请核对需求页与验收标准，确认后继续。', review ? undefined : ['确认需求']), token)
        break
      }
      await ledger.confirmExecution(s, token)
      control.signal.throwIfAborted()
      const plan = '我来处理「' + stage.title + '」，将对照 ' + req.key + ' 和已有交付文档核查本阶段内容。'
      s = await save(ledger, message({ ...s, runId: crypto.randomUUID() }, actor.id, 'plan', plan), token)
      await ledger.confirmExecution(s, token)
      control.signal.throwIfAborted()
      let out
      try {
        out = await execute(s, req, actor, key, cloud, ev => {
          if (generation() === epoch) updateEvents(id, [ev])
        }, control.signal)
      } catch (error) {
        if (!(error instanceof VerificationBlock) || control.signal.aborted) throw error
        ensureCurrent(epoch)
        if (req.revision !== requirement(req.id).revision) throw Error('需求内容已变化，请核对后重试')
        s = await save(ledger, blockVerification(s, req, error, member.id), token)
        break
      }
      control.signal.throwIfAborted()
      ensureCurrent(epoch)
      if (lost) throw lost
      if (req.revision !== requirement(req.id).revision) throw Error('需求内容已变化，请核对后重试')
      s = await save(ledger, conclude(s, req, out, req.productActorId || member.id, cloud), token)
    }
  } catch (e) {
    clearInterval(timer)
    const reason = readableError(lost ?? e)
    if (s.runId && s.messages.at(-1)?.type === 'plan' && s.runId !== initial.runId)
      await Automation.finishAgentTurn?.(key, id, s.runId, control.signal.aborted ? 'run.canceled' : 'run.failed', reason).catch(() => {})
    if (ledger !== get().ledger) return
    set({ error: reason, offline: ledger.offline(), conflicts: ledger.conflicts() })
    if (lease && edit && s.runId !== initial.runId) {
      await save(ledger, message(s, s.stages[edit.stageIndex].actorId, 'failed', reason,
        { canceled: control.signal.aborted, stageIndex: edit.stageIndex, commentIndex: edit.commentIndex }), lease)
    } else if (lease && !edit && s.status === 'running' && s.messages.at(-1)?.type === 'plan' && s.runId !== initial.runId) {
      const actorId = s.stages[s.stageIndex].actorId
      await save(ledger, message({ ...s, status: 'failed' }, actorId, 'failed', reason, { canceled: control.signal.aborted }), lease)
    } else throw e
  } finally {
    controls.delete(id)
    clearInterval(timer)
    if (lease) await ledger.release(id, lease).catch(e => { if (ledger === get().ledger) set({ error: readableError(e) }) })
    if (ledger === get().ledger) set({ busy: get().busy.filter(key => key !== id) })
  }
}
