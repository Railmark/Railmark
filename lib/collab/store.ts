'use client'
import { useEffect } from 'react'
import { sessionActors } from './session-actors'
import { failedInstructions } from './turn-queue'
import { reviseAnswer } from './decision-history'
import { pendingRequest } from './interventions'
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
import { openOrCreate } from './launch'
import { confirmResume } from './resume'
import { UncertainReply } from './agent-recovery'
import type { ActivityEvent, CollabSession as Session, CollabView, OnSubmissionSaved } from './types'
import { notifySubmission } from './submission-receipt'
import { currentMember, checkRunners, newSession } from './plan'
import { answerSheet, message, reply } from './relay'
import { flowParticipant, pendingConsultation, startConsultation, type Consultation } from './consultation'
import { drive } from './drive'
import type { Answer } from './questions'
import { commentEdit, retryEdit, type CommentEdit } from './comment-edit'
import { revise } from './revision'
import { execute } from './runner'
import { mirrorMilestones } from './milestones'
import { updateEvents } from './activity-sync'
import { piControlReady } from './activity-events'
import { verificationReply } from './verification-gate'
import { reviewMessage, type ReviewAction } from './node-output'
type Request = Consultation | { answerId: string, questionId: string, answer: string } | { gateId: string, answers: Answer[] }
type Ledger = ReturnType<typeof createCollabLedger<Session>>
type State = {
  conflicts: ReturnType<Ledger['conflicts']>
  loading?: boolean, key: string, ledger?: Ledger, sessions: Session[], id?: string, docId?: string, anchor?: string,
  inboxHistory?: boolean, refreshSessions?: () => Promise<void>,
  events: Record<string, ActivityEvent[]>, busy: string[], error: string, offline: boolean
}
const controls = new Map<string, AbortController>()
const empty: State = { conflicts: [], loading: false, key: '', sessions: [], events: {}, busy: [], error: '', offline: false }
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
export function select(id: string, docId?: string, anchor?: string) { set({ id, docId, anchor, inboxHistory: false, error: '' }) }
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
    set({ ...empty, key, id: undefined, docId: undefined, anchor: undefined, ledger: undefined, refreshSessions: undefined, inboxHistory: false })
    if (!team || !initialized || !actorId) return
    const ledger = createCollabLedger<Session>({ teamId: team.id, spaceKey: team.spaceKey ?? '', actorId, cloud })
    const refresh = async () => {
      try {
        const sessions = await ledger.list()
        if (get().ledger === ledger) set({ loading: false, sessions, conflicts: ledger.conflicts(), offline: ledger.offline(), error: ledger.syncError() || (get().offline ? '' : get().error) })
      } catch (e) { if (get().ledger === ledger) set({ loading: false, error: readableError(e) }) }
    }
    set({ ledger, loading: true, refreshSessions: refresh })
    void refresh()
    return ledger.subscribe(refresh)
  }, [key, initialized, actorId])
}
export function context(id?: string) {
  const { ledger, key, sessions } = get()
  const { member, team, cloud } = currentMember()
  if (!member || !team || !ledger || key !== scopeKey()) throw Error('请等待当前团队加载完成')
  const session = sessions.find(s => s.id === id)
  return { ledger, member, team, cloud, session }
}
export function requirement(id: number) {
  const data = useWorkspace.getState().data
  const req = data?.requirements.find(r => r.id === id)
  if (!req || req.state === 'canceled' || data?.requirements.some(p => p.id === req.parentId && p.state === 'canceled') || data?.versions.some(v => v.id === req.versionId && v.state === 'released'))
    throw Error('需求已冻结或不存在')
  return req
}
export async function save(ledger: Ledger, s: Session, token?: string) {
  const before = get().sessions.find(item => item.id === s.id)
  const next = await ledger.save({ ...s, updatedAt: new Date().toISOString() }, token)
  if (get().ledger !== ledger) throw Error('工作区已切换')
  set({ sessions: [next, ...get().sessions.filter(item => item.id !== s.id)], offline: ledger.offline(), conflicts: ledger.conflicts() })
  // Decisions on a second computer have no corresponding local Go run.
  if (token) await mirrorMilestones(before, next, currentMember().member?.id ?? 0, space()).catch(() => {})
  return next
}
export async function launch(req: Requirement, flow: TeamWorkflow, name: string, onReady: (id: string) => void = openSession,
  expectedVersion?: string) {
  const { ledger } = context()
  const epoch = generation()
  const { session: s, sessions } = await openOrCreate(ledger, req.id, flow.id, async () => {
    if (get().ledger !== ledger) throw Error('工作区已切换')
    const fresh = requirement(req.id)
    const initial = await newSession(fresh, flow, name)
    ensureCurrent(epoch)
    if (expectedVersion && initial.workflowSnapshot?.version !== expectedVersion) throw Error('编排配置已变化，请重新核对')
    await checkRunners(initial.stages, useTeamStore.getState().actors)
    ensureCurrent(epoch)
    if (fresh.revision !== requirement(req.id).revision) throw Error('需求内容已变化，请核对后重试')
    return save(ledger, initial)
  })
  if (get().ledger !== ledger) throw Error('工作区已切换')
  if (sessions) set({ sessions, offline: ledger.offline(), conflicts: ledger.conflicts() })
  onReady(s.id)
  if (!sessions) void run(s).catch(e => { if (ledger === get().ledger) set({ error: readableError(e) }) })
}
export function mayOverride(s?: Session) {
  const { team, member } = currentMember()
  const req = useWorkspace.getState().data?.requirements.find(r => r.id === s?.requirementId)
  return !!member && (team?.role === 'admin' || team?.role === 'owner' || req?.productActorId === member.id)
}
export async function rename(id: string, name: string) {
  const { ledger, session, member } = context(id)
  if (!session || !name.trim()) throw Error('请输入会话名称')
  if (!flowParticipant(session, member.id)) throw Error('仅流程成员可执行协作')
  await save(ledger, { ...session, name: name.trim() })
}
export async function reviewMutation(sessionId: string, action: ReviewAction): Promise<void> {
  const { ledger, session, member } = context(sessionId)
  if (!session || get().busy.includes(sessionId)) throw Error('当前无法处理评审意见')
  requirement(session.requirementId)
  await save(ledger, reviewMessage(session, member.id, action))
}
export async function comment(docId: string, anchor: string, text: string) {
  const { ledger, session: s, member } = context(get().id ?? get().sessions[0]?.id)
  if (!s || get().busy.includes(s.id)) throw Error('当前无法提交批注')
  if (!flowParticipant(s, member.id)) throw Error('仅流程成员可执行协作')
  requirement(s.requirementId)
  const row = { docId, anchor, text, actorId: member.id, createdAt: new Date().toISOString() }
  const edit = commentEdit(s, row, sessionActors(s, useTeamStore.getState().actors))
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
  const edit = retryEdit(before, fresh, index, member.id, sessionActors(fresh, useTeamStore.getState().actors))
  if (edit) await run(fresh, undefined, undefined, edit)
}
export const controlPi: NonNullable<CollabView['control']> = async (id, runId, action, text) => {
  const { session } = context(id)
  const plan = session?.messages.at(-1)
  const actor = sessionActors(session, useTeamStore.getState().actors).find(item => item.id === plan?.actorId)
  if (!session || session.runId !== runId || plan?.type !== 'plan' || actor?.botEngine !== 'pi' ||
      !get().busy.includes(id) || controls.get(id)?.signal.aborted !== false) throw Error('当前轮次已结束')
  if (!piControlReady(get().events[id], runId)) throw Error(t('当前阶段暂不接收 Pi 指令，请等待 Pi 开始回复'))
  await Automation.agentControl(space(), id, runId, action, text.trim())
}
export const send: CollabView['send'] = async (text, action, transferTo, onSaved) => {
  const { session: s } = context(get().id ?? get().sessions[0]?.id)
  if (!s) throw Error('请选择协作会话')
  if (action !== 'abort') return run(s, text, action, undefined, undefined, transferTo, onSaved)
  const control = controls.get(s.id)
  if (!control || control.signal.aborted) return
  control.abort()
  if (s.runId) await Automation.agentControl(space(), s.id, s.runId, 'abort', '').catch(() => {})
}
function submit(id: string, request: Request, onSaved?: OnSubmissionSaved) {
  const { session } = context(id)
  if (!session) throw Error('请选择协作会话')
  return run(session, undefined, undefined, undefined, request, undefined, onSaved)
}
export const answerQuestions: NonNullable<CollabView['answerQuestions']> = (id, gateId, answers, onSaved) =>
  submit(id, { gateId, answers }, onSaved)
export const reviseDecision = (id: string, answerId: string, questionId: string, answer: string) =>
  submit(id, { answerId, questionId, answer })
export const consult: NonNullable<CollabView['consult']> = (id, text, referenceId, resumeId, stageId, target) =>
  submit(id, { text, referenceId, resumeId, stageId, target })
export async function run(initial: Session, text?: string, action?: Parameters<CollabView['send']>[1],
  edit?: CommentEdit, request?: Request, transferTo?: number, onSaved?: OnSubmissionSaved) {
  const { id } = initial
  if (pendingRequest(initial)) throw Error('请等待指定负责人确认')
  const { member, ledger, cloud } = context(id)
  if (!flowParticipant(initial, member.id) && !(action === 'override' && mayOverride(initial)))
    throw Error('仅流程成员可执行协作')
  if (get().busy.includes(id)) throw Error('当前会话正在执行')
  const epoch = generation()
  const actors = sessionActors(initial,useTeamStore.getState().actors,cloud)
  const req = requirement(initial.requirementId)
  const consultation = request && 'text' in request ? startConsultation(initial, member.id, actors, request) : undefined
  const resume = consultation || edit ? {} : confirmResume(initial, req, actors, member.id)
  if (!resume) return
  let s = request && 'answerId' in request ? reviseAnswer(initial, member.id, request.answerId, request.questionId, request.answer)
    : request && 'answers' in request ? answerSheet(initial, req, member.id, request.gateId, request.answers)
    : consultation ? consultation.session : text === undefined ? initial : initial.gate?.verification
    ? verificationReply(initial, req, member.id, text, action, actors) : reply(initial, member.id, text, action, mayOverride(initial), actors, req, cloud, transferTo)
  if (!consultation && pendingConsultation(initial) && typeof window !== 'undefined' &&
      !window.confirm(t('还有 Bot 未答复。继续处理流程将结束本轮咨询，已收到的回复会保留。是否继续？')))
    throw Error(t('已保留未完成的咨询'))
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
    if (s !== initial) s = await save(ledger, s, token).then(saved => notifySubmission(initial, saved, member.id, onSaved))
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
    await drive(s, req, key, cloud, member.id, epoch, control.signal, consultation?.opening,
      async next => { s = await save(ledger, next, token); return s },
      async dispatch => {
        if (dispatch) await ledger.confirmExecution(s, token)
        // The ledger requires a matching plan before a canceled consultation can close.
        if (!consultation || lost || (s.runId !== initial.runId && s.messages.at(-1)?.type === 'plan')) control.signal.throwIfAborted()
        ensureCurrent(epoch)
        if (req.revision !== requirement(s.requirementId).revision) throw Error('需求内容已变化，请核对后重试')
      }, resume.lookupId)
  } catch (e) {
    clearInterval(timer)
    const canceled = !!consultation && control.signal.aborted && !lost
    if (e instanceof UncertainReply && !canceled) throw e
    const reason = canceled ? t('已取消') : readableError(lost ?? e)
    if (s.runId && s.messages.at(-1)?.type === 'plan' && s.runId !== initial.runId)
      await Automation.finishAgentTurn?.(key, id, s.runId, control.signal.aborted ? 'run.canceled' : 'run.failed', reason).catch(() => {})
    if (ledger !== get().ledger) return
    set({ error: canceled ? '' : reason, offline: ledger.offline(), conflicts: ledger.conflicts() })
    const plan = s.messages.at(-1)
    if (lease && plan?.type === 'plan' && plan.consultationId && s.runId !== initial.runId) {
      await save(ledger, message(s, plan.actorId, 'failed', reason,
        { canceled, stageIndex: plan.stageIndex, consultationId: plan.consultationId }), lease)
    } else if (lease && edit && s.runId !== initial.runId) {
      await save(ledger, message(s, s.stages[edit.stageIndex].actorId, 'failed', reason,
        { canceled: control.signal.aborted, stageIndex: edit.stageIndex, commentIndex: edit.commentIndex }), lease)
    } else if (lease && !edit && s.status === 'running' && s.messages.at(-1)?.type === 'plan' && s.runId !== initial.runId) {
      const actorId = s.stages[s.stageIndex].actorId
      const failure = actors.find(a => a.id === actorId)?.botEngine === 'pi' ? reason : await failedInstructions(s, member.id, member.teamId, reason)
      await save(ledger, message({ ...s, status: 'failed' }, actorId, 'failed', failure, { canceled: control.signal.aborted }), lease)
    } else throw e
  } finally {
    if (controls.get(id) === control) controls.delete(id)
    clearInterval(timer)
    if (lease) await ledger.release(id, lease).catch(e => { if (ledger === get().ledger) set({ error: readableError(e) }) })
    if (ledger === get().ledger) set({ busy: get().busy.filter(key => key !== id) })
  }
}
