import { matchesToken } from './mention-token'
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
  reason: string, options?: string[]): Session {
  const next = message(s, actorId, 'question', reason, { options })
  return { ...next, status: 'blocked', gate: { id: next.messages.at(-1)!.id, ownerActorId, kind, reason } }
}

function advance(s: Session): Session {
  const last = s.stageIndex === s.stages.length - 1
  return { ...s, gate: undefined, stageIndex: last ? s.stageIndex : s.stageIndex + 1, status: last ? 'completed' : 'running' }
}

export function returnToReview(s: Session, editor: number, red: number): Session {
  const next = message(s, editor, 'human', '需求页已更新，请重新评审并确认新版需求。', { returnTo: red })
  return { ...next, stageIndex: red, status: 'running', gate: undefined }
}

export function refreshBaseline(s: Session, me: number, text: string): Session {
  if (s.gate && s.gate.ownerActorId !== me) throw Error('请等待指定责任人拍板')
  const index = s.stages.findLastIndex((st, i) => i <= s.stageIndex && st.slot === 'clarifier')
  if (index < 0) throw Error('验收标准已变化，该编排流未配置需求主持')
  const reason = '原验收标准已变化，请重新澄清并评审需求。'
  const next = message(s, me, 'human', text.trim() ? reason + '\n' + text.trim() : reason, { returnTo: index })
  return { ...next, stageIndex: index, status: 'running', gate: undefined }
}

export function mention(text: string, actors: TeamActor[]) {
  const names = actors.filter(a => a.enabled && a.displayName).sort((a, b) => b.displayName.length - a.displayName.length)
  for (const part of text.split('@').slice(1)) {
    const matches = names.filter(a => matchesToken(part, a.displayName))
    if (matches.length > 1 && matches[0].displayName === matches[1].displayName) throw Error('存在重名成员，请先区分显示名称')
    if (matches[0]) return matches[0]
  }
}

export function reply(s: Session, me: number, text: string, action: Action, canOverride: boolean, actors: TeamActor[],
  req?: Requirement, cloud = false) {
  const gate = s.gate
  const stage = s.stages[s.stageIndex]
  const requirement = latest(s, 'requirement')
  const reviewedDocId = requirement?.id
  if (s.status === 'completed') throw Error('已完成的协作仅供查看')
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
    return advance(message({ ...s, override: { actorId: me, reason: text, gateId: gate.id } }, me, 'human',
      '人工裁定放行 · ' + text, { reviewedDocId }))
  }
  if (gate && gate.ownerActorId !== me) throw Error('请等待指定责任人拍板')
  if (action === 'contract') {
    const kind = gate?.contract
    if (!cloud || !req || req.projects.length < 2 || !kind || gate.kind !== 'question' ||
        stage.slot !== (kind === 'shared' ? 'contract' : 'coder') ||
        me !== (req.productActorId || s.stages.find(st => st.slot === 'freeze')?.actorId))
      throw Error('请由产品确认人核对当前契约')
    const shared = s.messages.findLast(m => m.contractApproval === 'shared')
    if (kind === 'delivery') deliveryContracts(req, shared?.text ?? '', text)
    const approved = kind === 'shared' ? sharedContract(text) : text.trim()
    return advance(message(s, me, 'human', approved, { contractApproval: kind }))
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
  if (target?.kind === 'human' && target.id !== me) {
    if (gate?.contract || stage.slot === 'freeze' || gate?.kind === 'redteam' || gate?.kind === 'acceptance') throw Error('此门禁不可转交')
    return pause(next, me, target.id, 'question', decision)
  }
  const acceptance = stage.slot === 'review' && gate?.kind === 'acceptance'
  const freeze = stage.slot === 'freeze' && gate?.kind === 'question'
  if ((acceptance && decision === '确认需求') || (freeze && decision === '验收通过'))
    throw Error('请核对当前门禁的确认内容')
  if ((acceptance || freeze) && !target && action !== 'retest' &&
      (action === 'accept' || ['确认通过', '验收通过', '确认需求'].includes(decision))) {
    if (stage.slot === 'review' && needsRetest(s, req)) throw Error('验收依据已变化，请重新测试')
    return advance(next)
  }
  if (gate?.kind === 'redteam' && action === 'accept') throw Error('请先通过红队复审')
  const named = target?.kind === 'bot'
    ? s.stages.findLastIndex((st, i) => i <= s.stageIndex && st.actorId === target.id) : -1
  if (target?.kind === 'bot' && named < 0)
    throw Error(s.stages.some(st => st.actorId === target.id) ? '请先完成前置门禁' : '该 Bot 不在当前编排流中')
  let index = named >= 0 ? named : s.stageIndex
  const retest = acceptance && needsRetest(s, req)
  if (action === 'retest' && !retest) throw Error('当前阶段无需重新测试')
  if (named < 0 && (stage.slot === 'freeze' || gate?.kind === 'redteam')) {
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
  const red = stage.slot === 'spec_reviewer'
  const plan = latest(s, 'plan')
  const previous = s.messages.findLastIndex(m => m.stageIndex === s.stageIndex && m.type === 'summary' && m.commentIndex == null)
  const rework = stage.slot === 'coder' && plan && s.messages.slice(previous + 1)
    .some(m => m.returnTo != null && m.returnTo <= s.stageIndex)
  const kind: DocKind | undefined = stage.slot === 'clarifier' ? 'requirement'
    : stage.slot === 'architect' || (stage.slot === 'coder' && (!plan || rework)) ? 'plan'
    : stage.slot === 'tester' ? 'report' : undefined
  const doc = rework ? updatePlan(s, req, stage.actorId, result) : kind ? publish(s, req, stage.actorId, kind, result) : undefined
  const updated = doc ? { ...s, docs: [...s.docs, doc] } : s
  const next = message(updated, stage.actorId, 'summary', [result.summary, ...(result.evidence ?? []).slice(0, 3)].join('\n'),
    { docId: doc?.id, unverifiedItems: result.unverifiedItems,
      reviewedDocId: red && result.passed && !result.question ? latest(s, 'requirement')?.id : undefined })
  if (result.question || (red && !result.passed)) return pause(next, stage.actorId, owner, red ? 'redteam' : 'question',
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
  return advance(next)
}
