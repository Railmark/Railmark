import { composeBotEffectivePrompt } from '../cloud/bot-skills-catalog'
import type { TeamActor } from '../cloud/types'
import type { Handoff } from '../planning/types'
import type { WorkflowDeliveryRef, WorkflowDraftRequest } from '../mygo-automation'
import { catalog, isSlot } from './catalog'
import { products, type Target } from './delivery'
import { feedbackFor, inputsFor, requiredOutputs, type Output } from './outputs'
import type { Step } from './plan'
import { runBinding } from './execution-lease'
import type { JobControl } from './queue'
import type { Environment, Expert, Run } from './run'

export interface DraftClause {
  id: string
  text: string
}

export interface DraftNodePayload {
  intent: 'produce' | 'verify_clauses' | 'assist'
  role: string
  node: string
  instructions: string
  outputFormat?: string
  requiredOutputs?: string[]
  clauses: DraftClause[]
  inputs: Output[]
  feedback?: string
  advice?: { expert?: Expert, text: string }[]
  deliveries?: {
    project: string
    branch: string
    base: string
    changes: { path: string, status: string }[]
    verification: unknown
  }[]
}

export interface DraftMeta {
  binding?: { runId?: string, stepId: string, round: number, epoch: number }
  requirementId: number
  revision: number
  snapshot: string
  slot: Step['slot']
  expert?: Expert
  targets: WorkflowDeliveryRef[]
  payload: DraftNodePayload
}

export interface DraftRequest {
  provider: string
  model: string
  prompt: string
  draft: DraftMeta
}

export function resolveDraftTargets(run: Run, env: Environment): WorkflowDeliveryRef[] {
  if (run.revision === undefined) return []
  const raw: Target[] = run.plan.targets?.length ? run.plan.targets : env.projects ?? []
  const seen = new Set<string>()
  const out: WorkflowDeliveryRef[] = []
  for (const t of raw) {
    if (!t.directoryId || !t.group) continue
    const key = t.directoryId + '\0' + t.group
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ directoryId: t.directoryId, group: t.group, branch: t.branch ?? '' })
  }
  return out.sort((a, b) => a.directoryId - b.directoryId || a.group.localeCompare(b.group))
}

export function buildDraftRequest(
  run: Run,
  env: Environment,
  step: Step,
  actor: TeamActor | undefined,
  round: number,
  signed: Handoff | undefined,
  clauseList: DraftClause[],
  expert?: Expert,
): DraftRequest {
  const builtin = expert ? catalog[expert] : isSlot(step.slot) ? catalog[step.slot] : undefined
  // A replacement contributes its methods and skills, never the definition of the slot.
  const promptParts = new Set([builtin?.defaultPrompt, expert ? undefined : actor?.botPrompt?.trim()])
  const instructions = composeBotEffectivePrompt([...promptParts].filter(Boolean).join('\n\n'),
    expert ? undefined : actor?.botConfig ?? { builtinSkillIds: builtin?.builtinSkillIds })
  const provider = actor?.botEngine ?? 'codex'
  const model = actor?.botConfig?.modelOverride ?? ''
  // Consultations are one level deep. Only the requesting node sees advisory drafts.
  const advice = expert ? undefined : run.log.filter(e => e.step.id === step.id && e.round === round && e.expert && e.kind === 'draft')
    .map(e => ({ expert: e.expert, text: e.text }))
  const deliveries = !expert && step.slot === 'tester' ? Array.from(products(run).values(), p => ({
    project: p.target.projectName, branch: p.target.branch, base: p.result.baseCommit,
    changes: p.result.changes, verification: p.check ?? '未验证',
  })) : undefined
  const inputs = inputsFor(run, step)
  const feedback = feedbackFor(run, step)
  const outputs = expert ? undefined : requiredOutputs(step, clauseList.map(c => c.id))
  const intent = deliveries ? 'verify_clauses' : outputs ? 'produce' : 'assist'
  const outputFormat = step.slot === 'contract' && run.plan.targets?.length > 1 ? '仅输出共享字段，每行 字段名:类型' : undefined
  const payload: DraftNodePayload = {
    requiredOutputs: outputs, intent, role: builtin?.label ?? step.label, node: step.label,
    advice, instructions, deliveries, feedback, outputFormat, clauses: clauseList, inputs,
  }
  const prompt = JSON.stringify({
    ...payload,
    requirement: JSON.parse(run.snapshot),
    decisions: signed?.questions.filter(q => q.answerState === 'confirmed' && !q.needsRevision).map(q => [q.question, q.answer]),
  })
  return {
    provider, model, prompt,
    draft: {
      ...(env.cloud ? { binding: runBinding(run, step) } : {}),
      requirementId: run.plan.requirementId,
      revision: run.revision ?? 0,
      snapshot: run.snapshot,
      slot: step.slot,
      expert,
      targets: resolveDraftTargets(run, env),
      payload,
    },
  }
}

export interface CloudDraftBinding {
  gitScope: string
  cloudTeamId: number
  targets?: WorkflowDeliveryRef[]
}

export function toWireDraftRequest(
  req: DraftRequest,
  spaceKey?: string,
  cloud = false,
  cloudBinding?: CloudDraftBinding,
  control?: JobControl,
): WorkflowDraftRequest {
  const effectiveJobId = control?.jobId
  if (cloud) {
    const hasScope = Boolean(cloudBinding?.gitScope && cloudBinding.cloudTeamId > 0)
    const attachTargets = Boolean(hasScope && req.draft.revision > 0 && cloudBinding!.targets?.length)
    return {
      mode: 'cloud',
      spaceKey: '',
      ...(hasScope ? {
        gitScope: cloudBinding!.gitScope,
        cloudTeamId: cloudBinding!.cloudTeamId,
      } : {}),
      ...(effectiveJobId ? { jobId: effectiveJobId } : {}),
      ...req.draft.binding,
      ...control?.credentials?.(cloudBinding!.cloudTeamId, 'req:' + req.draft.requirementId),
      requirementId: req.draft.requirementId,
      revision: req.draft.revision,
      snapshot: req.draft.snapshot,
      targets: attachTargets ? cloudBinding!.targets! : [],
      slot: req.draft.slot,
      expert: req.draft.expert ?? '',
      provider: req.provider,
      model: req.model,
      payload: req.prompt,
    }
  }
  if (!spaceKey) throw Error('缺少本地工作区标识，无法发起受保护的编排调用')
  return {
    mode: 'local',
    spaceKey,
    ...(effectiveJobId ? { jobId: effectiveJobId } : {}),
    requirementId: req.draft.requirementId,
    revision: req.draft.revision,
    snapshot: req.draft.snapshot,
    targets: req.draft.targets,
    slot: req.draft.slot,
    expert: req.draft.expert ?? '',
    provider: req.provider,
    model: req.model,
    payload: JSON.stringify(req.draft.payload),
  }
}
