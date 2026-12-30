import type { Delivery, Requirement } from '../mygo'
import type { Verification, WorkflowTarget } from '../mygo-automation'
import { deliveryId } from '../orchestration/delivery'
import { assess } from '../orchestration/risk'
import { sha256Hex } from '../orchestration/hash'
import type { CollabSession } from './types'
import { verificationDetails } from './verification-details'
import { independentCases } from './capability-verdicts'

export interface DeliveryTask {
  id: string
  text: string
  tags: string[]
  dependsOn: string[]
  targets: number[]
}

type Check = Pick<Verification, 'artifact' | 'base' | 'digest' | 'existing' | 'diffDigest' | 'runs' | 'scope' | 'status'> & {
  target: number
  revision: number
  owner: number
}

export interface DeliveryRecord {
  repairOf?: string
  checks: Check[]
  tasks?: DeliveryTask[]
  reviewed?: boolean
  level?: number
}

export interface DeliveryContext {
  review?: () => Promise<string>
  reply?: string
  record: DeliveryRecord
  reviewTargets: WorkflowTarget[]
  patches: string[]
}

export function codeReview(s: CollabSession) {
  const current = s.stages[s.stageIndex]
  const coder = s.stages.find(stage => stage.slot === 'coder')
  if (!s.workflowSnapshot || !current.nodePolicy?.review || !coder?.id || !current.inputs?.includes(coder.id) ||
    ['coder', 'tester'].includes(current.slot)) return false
  if (coder.actorId === current.actorId || Object.values(coder.targetActors ?? {}).includes(current.actorId))
    throw Error('代码评审需要独立于研发的执行人')
  return true
}

export function ownerFor(s: CollabSession, target: Delivery) {
  const coder = s.stages.find(stage => stage.slot === 'coder')!
  return coder.targetActors?.[deliveryId(target, !!s.workflowSnapshot?.cloud)] ?? coder.actorId
}

export function addCheck(ctx: DeliveryContext | undefined, s: CollabSession, req: Requirement, index: number,
  revision: number, copy: { artifact: string, baseCommit: string, digest: string, existing?: boolean }, check: Verification) {
  if (!ctx || !s.workflowSnapshot) return
  if (copy.artifact !== check.artifact || copy.digest !== check.digest || copy.baseCommit !== check.base ||
    !!copy.existing !== !!check.existing) throw Error('当前交付与验证回执不一致')
  const { actorId, slot } = s.stages[s.stageIndex]
  const entry: Check = { artifact: check.artifact, digest: check.digest, base: check.base, status: check.status,
    ...verificationDetails(check), target: index + 1, revision, owner: slot === 'coder' ? ownerFor(s, req.projects[index]) : actorId }
  ctx.record.checks.push(entry)
  const scope = entry.scope
  if (!scope) return
  const level = scope.sensitive ? 4 : scope.modules > 3 || scope.files > 10 || scope.added + scope.removed > 300 ? 3
    : scope.files > 1 || scope.removed > 0 ? 2 : 1
  ctx.record.level = Math.max(ctx.record.level ?? 0, assess(req).level, level)
}

export function reviewTarget(ctx: DeliveryContext, target: WorkflowTarget, check: Verification) {
  if (!check.diffDigest || check.status === 'failed') throw Error('交付差异无法核对，请重新生成副本')
  if (target.mode === 'cloud') {
    ctx.reviewTargets.push({ ...target, review: true, diffDigest: check.diffDigest,
      deliveryDigest: check.digest, baseCommit: check.base })
  } else {
    if (sha256Hex(check.diff) !== check.diffDigest) throw Error('无法完整读取交付差异，请在本机核对副本')
    ctx.patches.push(check.diff)
  }
}

export function approvedCopies(s: CollabSession, record: DeliveryRecord) {
  const coder = s.stages.findIndex(stage => stage.slot === 'coder')
  const summary = s.messages.findLast(m => m.type === 'summary' && m.stageIndex === coder && m.commentIndex == null && !m.consultationId)
  const expected = summary?.delivery?.checks
  if (!expected || expected.length !== record.checks.length || record.checks.some((check, i) => {
    const old = expected[i]
    return old.target !== check.target || old.base !== check.base || old.artifact !== check.artifact ||
      old.digest !== check.digest || old.diffDigest !== check.diffDigest || old.revision !== check.revision
  })) throw Error('交付副本与研发自测记录不一致，请重新交付')
}

export function reportEvidence(record: DeliveryRecord) {
  return record.checks.flatMap(check => {
    const header = '#' + check.target + ' · ' + (check.existing ? '原分支验真' : '交付副本') + ' · ' + check.artifact +
      ' · v' + check.revision + ' · ' + check.base + ' · ' + check.digest
    return [header, ...(check.runs ?? []).map((run, index) => [
      '#' + check.target + '.' + (index + 1), run.command, '退出值 ' + (run.exitCode ?? '未取得'),
      ...(run.passed ?? []), ...(run.failed ?? []).map(id => id + ' 失败'),
    ].join(' · '))]
  }).concat(independentCases(record).map(tag => tag + ' · 独立验证器已核对当前构建与交付范围'))
}

export function measuredCases(record: DeliveryRecord, tags: string[]) {
  const independent = independentCases(record)
  const passed = tags.filter(tag => {
    const required = new Set(record.tasks?.filter(task => task.tags.includes(tag)).flatMap(task => task.targets))
    if (record.checks.some(check => check.status === 'failed' || check.runs?.some(run => run.failed?.includes(tag)))) return false
    if (independent.includes(tag) && [...required].every(target => record.checks.some(check => check.target === target))) return true
    const verified = new Set(record.checks.filter(check => check.status === 'passed' && check.runs?.some(run =>
      run.status === 'passed' && run.exitCode === 0 && run.passed?.includes(tag))).map(check => check.target))
    return verified.size > 0 && [...required].every(target => verified.has(target))
  })
  return new Map(passed.map(id => [id, id]))
}
