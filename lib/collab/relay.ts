import { mentionedActors } from './recipients'
import { baselineTarget, returnIndex } from './flow-inputs'
import { nodeOutput } from './node-output'
import { pendingInstructions } from './turn-queue'
import { answerAdvice, pendingAdvice } from './bot-advice'
import { prepareSheet } from './decision-history'
import { canReceiveTransfer } from './participants'
import { progress, validateAnswers, type Answer } from './questions'
import { linkedAssets } from './assets'
import type { TeamActor } from '../cloud/types'
import type { Requirement } from '../mygo'
import { sharedContract, deliveryContracts, contractTemplate } from './contracts'
import { latest, needsRetest, reportInputsChanged, sourceChanged, publish, updatePlan, type Outcome } from './documents'
import type { CollabMessage, CollabSession, CollabView, DocKind } from './types'

type Action = Parameters<CollabView['send']>[1]
type Session = CollabSession

export function message(s: Session, actorId: number, type: CollabMessage['type'], text: string,
  extra: Partial<CollabMessage> = {}): Session {
  const entry = { stageIndex: s.stageIndex, id: crypto.randomUUID(), createdAt: new Date().toISOString(), actorId, type, text, ...extra }
  return { ...s, messages: [...s.messages, entry] }
}

export function pause(s: Session, actorId: number, ownerActorId: number, kind: NonNullable<Session['gate']>['kind'],
  reason: string, options?: string[], extra?: Partial<CollabMessage>): Session {
  const next = message(s, actorId, 'question', reason, { options, ...extra })
  return { ...next, status: 'blocked', gate: { id: next.messages.at(-1)!.id, ownerActorId, kind, reason } }
}

function advance(s: Session): Session {
  const last = s.stageIndex === s.stages.length - 1
  return { ...s, gate: undefined, stageIndex: last ? s.stageIndex : s.stageIndex + 1, status: last ? 'completed' : 'running' }
}

export function isHumanOutputGate(s: Session, actors: TeamActor[]) {
  const stage = s.stages[s.stageIndex]
  return !!s.workflowSnapshot && s.gate?.kind === 'question' && !s.gate.contract && !s.gate.approval && !s.gate.verification &&
    ['custom', 'sre', 'sql_review'].includes(stage.slot) && actors.some(a => a.id === stage.actorId && a.kind === 'human')
}

export function canTransfer(s: Session, me: number, actors: TeamActor[] = []) {
  const gate = s.gate
  return s.status === 'blocked' && gate?.kind === 'question' && gate.ownerActorId === me &&
    !gate.approval && !gate.contract && !gate.verification && !['freeze', 'review'].includes(s.stages[s.stageIndex].slot) &&
    !pendingInstructions(s) && !pendingAdvice(s) && !isHumanOutputGate(s, actors) && !s.messages.some(m => m.id === gate.id && m.questions)
}

function requireApproval(s: Session) {
  const stage = s.stages[s.stageIndex]
  if (!stage.approverId) return advance(s)
  const next = pause(s, stage.actorId, stage.approverId, 'question', '请审批「' + stage.title + '」的产物。')
  next.gate!.approval = true
  return next
}

export function returnToReview(s: Session, editor: number, red: number): Session {
  const next = message(s, editor, 'human', '需求页已更新，请重新评审并确认新版需求。', { returnTo: red })
  return { ...next, stageIndex: red, status: 'running', gate: undefined }
}

export function refreshBaseline(s: Session, me: number, text: string): Session {
  if (s.gate && s.gate.ownerActorId !== me) throw Error('请等待指定负责人确认')
  const { index, error } = baselineTarget(s)
  if (error) throw Error(error)
  const reason = s.stages[index].slot === 'clarifier' ? '原验收标准已变化，请重新澄清并评审需求。' : '原验收标准已变化，请重新确认需求。'
  const next = message(s, me, 'human', text.trim() ? reason + '\n' + text.trim() : reason, { returnTo: index })
  return { ...next, stageIndex: index, status: 'running', gate: undefined }
}

export function mention(text: string, actors: TeamActor[]) {
  return mentionedActors(text, actors)[0]
}

export function answerSheet(s: Session, req: Requirement, me: number, gateId: string, rows: Answer[]): Session {
  const gate = s.gate
  const card = s.messages.find(m => m.id === gateId)
  const doc = latest(s, 'requirement')
  if (s.status !== 'blocked' || !gate || gate.id !== gateId || !card?.questions ||
      card.stageIndex !== s.stageIndex || card.questionDocId !== doc?.id || sourceChanged(s, req))
    throw Error('题单已更新，请核对当前问题')
  if (gate.ownerActorId !== me) throw Error('请等待指定负责人确认')
  const answers = validateAnswers(s, card, rows)
  const lines = answers.map(item => {
    const row = card.questions!.find(q => q.id === item.id)!
    return row.id + ' · ' + row.question + '\n' + item.answer
  })
  const text = lines.join('\n')
  const next = message({ ...s, assets: linkedAssets(text, s.assets) }, me, 'human', text, { answers, answerTo: card.id })
  if (!progress(next, card).done) return next
  let index = s.stageIndex
  if (gate.kind === 'redteam' && (!s.workflowSnapshot || s.stages[s.stageIndex].rejectTo)) {
    index = returnIndex(s, () => s.stages.findLastIndex((st, i) => i < s.stageIndex && st.slot === 'clarifier'))
    if (index < 0) throw Error('该编排流未配置需求主持')
    next.messages.at(-1)!.returnTo = index
  }
  for (const q of card.questions) {
    const prior = q.prior
    const answer = progress(next, card).answers.find(a => a.id === q.id)
    if (!prior || !answer) continue
    const previous = s.messages.find(m => m.id === prior.answerId)
    if (previous && previous.answers?.find(a => a.id === prior.questionId)?.answer !== answer.answer) {
      const original = s.messages.find(m => m.id === prior.cardId)!
      index = Math.min(index, original.stageIndex!, previous.returnTo ?? index)
    }
  }
  if (index !== s.stageIndex) next.messages.at(-1)!.returnTo = index
  return { ...next, status: 'running', stageIndex: index, gate: undefined }
}

export function reply(s: Session, me: number, text: string, action: Action, canOverride: boolean, actors: TeamActor[],
  req?: Requirement, cloud = false, transferTo?: number): Session {
  const gate = s.gate
  const stage = s.stages[s.stageIndex]
  const requirement = latest(s, 'requirement')
  const reviewedDocId = requirement?.id
  if (s.status === 'completed') throw Error('已完成的协作仅供查看')
  const instructions = pendingInstructions(s)
  if (instructions) {
    if (action !== 'retry' || gate?.ownerActorId !== me || !actors.some(a => a.enabled && a.id === me && a.kind === 'human'))
      throw Error('请等待指定负责人确认')
    const next = message(s, me, 'human', instructions.text, { returnTo: s.stageIndex })
    return { ...next, gate: undefined, status: 'running' }
  }
  if (pendingAdvice(s)) {
    const member = actors.find(a => a.id === me && a.enabled && a.kind === 'human')
    if (action === 'retry' && gate?.ownerActorId === me && actors.some(a => a.enabled && a.kind === 'bot' &&
      a.id === pendingAdvice(s)?.actorId)) return s
    if (!member || action) throw Error('主动咨询请求无效')
    return answerAdvice(s, member, text)
  }
  if (action === 'transfer') {
    if (!canTransfer(s, me, actors)) throw Error('此门禁不可转交')
    const targets = transferTo === undefined ? mentionedActors(text, actors)
      : actors.filter(actor => actor.id === transferTo && actor.enabled)
    const target = targets[0]
    if (targets.length !== 1 || target.kind !== 'human' || target.id === me || !canReceiveTransfer(s, target.id) ||
        target.teamId !== actors.find(a => a.id === me)?.teamId) throw Error('请指定一位其他团队成员')
    const reason = transferTo === undefined ? text.trim() : '@' + target.displayName + ' ' + text.trim()
    const next = message(s, me, 'human', reason, { transferTo: target.id })
    return pause(next, me, target.id, 'question', reason)
  }
  if (action === 'refreshQuestions') {
    const card = s.messages.find(m => m.id === gate?.id)
    if (!gate || gate.id !== text || !card?.questions || (!sourceChanged(s, req) && card.questionDocId === requirement?.id))
      throw Error('题单已更新，请核对当前问题')
    return refreshBaseline(s, me, '')
  }
  if (sourceChanged(s, req) && stage.slot !== 'clarifier') {
    if (action === 'override' || (gate?.kind === 'acceptance' && action === 'accept'))
      throw Error('原验收标准已变化，请重新澄清需求后重新测试')
    return refreshBaseline(s, me, action ? '' : text)
  }
  const red = s.stages.findIndex(st => st.slot === 'spec_reviewer')
  if (red >= 0 && s.stageIndex > red && requirement && (requirement.version > 1 ||
      s.messages.some(m => m.reviewedDocId)) && s.messages.findLast(m => m.reviewedDocId)?.reviewedDocId !== requirement.id) {
    if (gate?.ownerActorId !== me || action === 'override') throw Error('需求页已更新，请先通过红队复审')
    return returnToReview(s, me, red)
  }
  if (action === 'override') {
    if (!canOverride || gate?.kind !== 'redteam' || !text.trim()) throw Error('仅管理员或产品确认人可填写理由并裁定放行')
    return requireApproval(message({ ...s, override: { actorId: me, reason: text, gateId: gate.id } }, me, 'human',
      '人工裁定放行 · ' + text, { reviewedDocId }))
  }
  if (gate && gate.ownerActorId !== me) throw Error('请等待指定负责人确认')
  if (gate && s.messages.some(m => m.id === gate.id && m.questions))
    throw Error('请在当前题单中逐项答复')
  if (gate?.approval) {
    if (!stage.id || me !== stage.approverId || !actors.some(a => a.enabled && a.id === me && a.kind === 'human'))
      throw Error('请指定审批人确认')
    if (action === 'accept') return advance(message(s, me, 'human', text.trim() || '确认通过', { approvedNodeId: stage.id }))
    if (!action && text.trim()) return message(s, me, 'human', text.trim())
    if (action !== 'reject' || !text.trim()) throw Error('请确认或填写退回理由')
    const index = returnIndex(s, () => -1)
    return { ...message(s, me, 'human', text.trim(), { returnTo: index }), stageIndex: index, status: 'running', gate: undefined }
  }
  if (action === 'reject' && !stage.rejectTo) throw Error('当前节点未配置退回路径')
  if (action === 'contract') {
    const kind = gate?.contract
    if (!cloud || !req || req.projects.length < 2 || !kind || gate.kind !== 'question' ||
        stage.slot !== (kind === 'shared' ? 'contract' : 'coder') ||
        me !== (req.productActorId || s.stages.find(st => st.slot === 'freeze')?.actorId))
      throw Error('请由产品确认人核对当前契约')
    const shared = s.messages.findLast(m => m.contractApproval === 'shared')
    if (kind === 'delivery') deliveryContracts(req, shared?.text ?? '', text)
    const approved = kind === 'shared' ? sharedContract(text) : text.trim()
    return requireApproval(message(s, me, 'human', approved, { contractApproval: kind }))
  }
  if (action === 'retry') {
    if (s.status !== 'failed' && s.status !== 'running') throw Error('当前阶段不可重试')
    return { ...s, status: 'running' as const }
  }
  if (action === 'accept' && !gate) throw Error('当前没有待确认的门禁')
  const decision = text.trim() || (action === 'accept' ? '确认通过' : action === 'retest' ? '按最新版本重新测试' : '')
  if (!decision) throw Error('请填写回复')
  const next = message({ ...s, assets: linkedAssets(decision, s.assets) }, me, 'human', decision)
  const target = action === 'retest' ? undefined : mention(decision, actors)
  if (target?.kind === 'human' && target.id !== me) return next
  const acceptance = stage.slot === 'review' && gate?.kind === 'acceptance'
  const freeze = stage.slot === 'freeze' && gate?.kind === 'question'
  const human = gate?.kind === 'question' && !gate.contract && actors.some(a => a.id === stage.actorId && a.kind === 'human')
  const humanOutput = isHumanOutputGate(s, actors)
  if (humanOutput && (stage.actorId !== me || !actors.some(a => a.id === me && a.enabled)))
    throw Error('请由当前节点执行人提交结论')
  if ((acceptance && decision === '确认需求') || (freeze && decision === '验收通过'))
    throw Error('请核对当前门禁的确认内容')
  if ((acceptance || freeze || human) && !target && action !== 'retest' &&
      (action === 'accept' || (humanOutput && !action) || ['确认通过', '验收通过', '确认需求'].includes(decision))) {
    if (stage.slot === 'review' && needsRetest(s, req)) throw Error('验收依据已变化，请重新测试')
    if (humanOutput) next.messages.at(-1)!.inputRevision = req?.revision
    return requireApproval(next)
  }
  if (gate?.kind === 'redteam' && action === 'accept') throw Error('请先通过红队复审')
  const named = target?.kind === 'bot'
    ? s.stages.findLastIndex((st, i) => i <= s.stageIndex && st.actorId === target.id) : -1
  if (target?.kind === 'bot' && named < 0)
    throw Error(s.stages.some(st => st.actorId === target.id) ? '请先完成前置门禁' : '该 Bot 不在当前编排流中')
  let index = named >= 0 ? named : s.stageIndex
  const retest = acceptance && needsRetest(s, req)
  if (action === 'retest' && !retest) throw Error('当前阶段无需重新测试')
  if (s.workflowSnapshot && gate?.kind === 'redteam' && !stage.rejectTo && named < 0) {
    return { ...next, status: 'running' as const, gate: undefined }
  }
  if (s.workflowSnapshot && (action === 'reject' || named >= 0 && named !== s.stageIndex || freeze || acceptance || gate?.kind === 'redteam')) {
    index = returnIndex(s, () => -1)
    if (named >= 0 && s.stages[index].actorId !== target?.id) throw Error('请按当前节点配置的退回路径修订')
    if (retest && reportInputsChanged(s, req) && s.stages[index].slot !== 'coder')
      throw Error('验收依据已变化，请先重新交付')
    if (retest && s.stages[index].slot === 'coder' && latest(s, 'report')) next.messages.at(-1)!.retestBasis = latest(s, 'report')!.id
  } else if (named < 0 && (stage.slot === 'freeze' || gate?.kind === 'redteam')) {
    index = s.stages.findIndex(st => st.slot === 'clarifier')
    if (index < 0) throw Error('该编排流未配置需求主持')
  } else if (stage.slot === 'review' && (named < 0 || s.stages[named]?.slot === 'tester')) {
    const report = latest(s, 'report')
    const code = retest && reportInputsChanged(s, req) && req?.projects?.length && s.stages.some(st => st.slot === 'coder')
    index = s.stages.findLastIndex((st, i) => i < s.stageIndex && st.slot === (code ? 'coder' : 'tester'))
    if (index < 0) throw Error('请指定负责修订的 Bot')
    if (code && report && (action === 'retest' || /重测|复测|重新测试|复验|重新验证/.test(decision)))
      next.messages.at(-1)!.retestBasis = report.id
  }
  if (index < s.stageIndex || (stage.slot === 'coder' && index === s.stageIndex))
    next.messages.at(-1)!.returnTo = index
  return { ...next, status: 'running' as const, stageIndex: index, gate: undefined }
}

export function conclude(s: Session, req: Requirement, result: Outcome, owner: number, cloud = false): Session {
  const stage = s.stages[s.stageIndex]
  if (stage.nodePolicy && !stage.nodePolicy.questions && (result.questions || result.question))
    throw Error('当前节点未开启提问')
  const red = stage.slot === 'spec_reviewer'
  if (result.questions?.length) {
    const { pending, reused } = prepareSheet(s, result.questions)
    result = { ...result, questions: pending.length ? pending : undefined }
    if (reused.length) {
      result.summary += '\n已复用历史答复 · ' + reused.join('、')
      if (!pending.length) result.question = undefined
    }
  }
  const plan = latest(s, 'plan')
  const previous = s.messages.findLastIndex(m => m.stageIndex === s.stageIndex && m.type === 'summary' && !m.consultationId && m.commentIndex == null)
  const rework = stage.slot === 'coder' && plan && s.messages.slice(previous + 1)
    .some(m => m.returnTo != null && m.returnTo <= s.stageIndex)
  const kind: DocKind | undefined = stage.slot === 'clarifier' ? 'requirement'
    : stage.slot === 'architect' || (stage.slot === 'coder' && (!plan || rework)) ? 'plan'
    : stage.slot === 'tester' ? 'report' : undefined
  const doc = rework ? updatePlan(s, req, stage.actorId, result) : kind ? publish(s, req, stage.actorId, kind, result) : undefined
  const output = nodeOutput(s, result, doc)
  if (result.delivery?.reviewed && (!result.passed || result.unverifiedItems.length || output?.findings.length))
    result.delivery = { ...result.delivery, reviewed: false }
  const updated = doc ? { ...s, docs: [...s.docs, doc] } : s
  const next = message(updated, stage.actorId, 'summary', [result.summary, ...(result.evidence ?? []).slice(0, 3)].join('\n'),
    { docId: doc?.id, unverifiedItems: result.unverifiedItems, nodeOutput: output,
      ...(result.delivery && { delivery: result.delivery }),
      inputRevision: s.workflowSnapshot && ['custom', 'sre', 'sql_review'].includes(stage.slot) ? req.revision : undefined,
      reviewedDocId: red && result.passed && !output?.findings.length && !result.question && !result.questions?.length ? latest(s, 'requirement')?.id : undefined })
  if (result.questions?.length) {
    const reason = result.question || '请按题单补充确认，答完后继续。'
    return pause(next, stage.actorId, owner, red ? 'redteam' : 'question', reason, undefined,
      { questions: result.questions, questionDocId: latest(updated, 'requirement')?.id })
  }
  if (result.delivery?.reviewed === false)
    return pause(next, stage.actorId, stage.approverId || owner, 'question', '代码评审仍有待核对项，请按编排退回或重新评审。')
  if (result.question || (red && (!result.passed || output?.findings.length))) return pause(next, stage.actorId, owner, red ? 'redteam' : 'question',
    result.question || result.summary, result.options)
  if (stage.slot === 'clarifier' && !doc?.acceptance?.length)
    return pause(next, stage.actorId, owner, 'question', '请补充可实测的验收标准。')
  if (cloud && req.projects.length > 1 && ['contract', 'coder'].includes(stage.slot)) {
    const shared = stage.slot === 'contract'
    const responsible = req.productActorId || s.stages.find(st => st.slot === 'freeze')?.actorId || owner
    const template = shared ? result.contracts : contractTemplate(req, s.messages.findLast(m => m.contractApproval === 'shared')?.text ?? '')
    const reason = shared ? '请逐行核对共享字段和类型。' : '请逐仓核对实际实现与共享契约。'
    const blocked = pause(next, stage.actorId, responsible, 'question', reason, template ? [template] : undefined)
    blocked.gate!.contract = shared ? 'shared' : 'delivery'
    return blocked
  }
  return requireApproval(next)
}
