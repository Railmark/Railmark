import type { Requirement, SaveRequirementInput } from '../mygo'
import { draftFor, type DocumentContext, type Draft } from './draft'

export interface EditorInput {
  issue?: Requirement
  seed?: Omit<SaveRequirementInput, 'projects'>
  links?: SaveRequirementInput['projects']
}

function buildDocumentContext(body?: Pick<SaveRequirementInput, 'background' | 'scope' | 'implementation'>): DocumentContext | undefined {
  if (!body) return undefined
  const background = body.background?.trim() || ''
  const scope = body.scope?.trim() || ''
  const implementation = body.implementation?.trim() || ''
  const sections = [background, scope, implementation].filter(Boolean).length
  if (!sections) return undefined
  return {
    ...(background ? { background } : {}),
    ...(scope ? { scope } : {}),
    ...(implementation ? { implementation } : {}),
    sections,
  }
}

export function normalizeIssueDraft(saved: Draft, issue?: Requirement): Draft {
  if (!issue) return saved
  const fresh = editorDraft({ issue })
  const trimmed = saved.original.trim()
  const legacyCopies = new Set([
    [issue.title, issue.background, issue.scope, issue.implementation].filter(Boolean).join('\n').trim(),
    [issue.title, issue.background, issue.implementation, issue.scope].filter(Boolean).join('\n').trim(),
  ])
  const isUnclarifiedCopy =
    !saved.clarified &&
    !saved.answers.length &&
    !saved.confirmed &&
    !saved.request &&
    !saved.result &&
    !!trimmed &&
    legacyCopies.has(trimmed)
  if (!isUnclarifiedCopy && saved.documentContext) return saved
  return {
    ...saved,
    original: isUnclarifiedCopy ? '' : saved.original,
    documentContext: fresh.documentContext ?? saved.documentContext,
  }
}

export function editorDraft({ issue, seed, links }: EditorInput): Draft {
  const body = issue ?? seed
  const fresh = draftFor('', issue)
  const documentContext = buildDocumentContext(body)
  const withContext: Draft = documentContext ? { ...fresh, documentContext } : fresh
  if (issue || !seed) return withContext
  return {
    ...withContext,
    seed: structuredClone(seed),
    versionId: seed.versionId,
    squadId: seed.squadId,
    direction: seed.direction,
    category: seed.category,
    owner: seed.assigneeActorId || undefined,
    previousOwner: seed.assignee,
    product: seed.productActorId,
    engineer: seed.engineerId,
    title: seed.title,
    acceptance: seed.acceptance,
    targets:
      links?.map((p) => ({
        projectId: p.projectId,
        directoryId: p.directoryId,
        group: p.group,
        branch: p.branch,
        state: p.state,
        baseBranch: p.baseBranch,
        pushTarget: p.pushTarget,
        name: p.projectName,
      })) ?? [],
  }
}

export function clearProposal(d: Draft): Draft {
  return {
    ...d,
    phase: 'clarify',
    arrangement: undefined,
    manual: undefined,
    proposalHash: undefined,
    recommended: undefined,
    reason: undefined,
    rejected: undefined,
    choices: undefined,
    unavailable: undefined,
    previewRequest: undefined,
    diff: undefined,
    ownerReason: undefined,
  }
}

export function mergeEditor(d: Draft, next: Draft): Draft {
  if (d.issueId || d.request || d.result || !next.seed) return d
  const changed = <T>(prior: T, current: T) => JSON.stringify(prior) !== JSON.stringify(current)
  const seed = next.seed
  const old = d.seed
  const title = seed.title !== old?.title ? seed.title : d.title
  const acceptance = seed.acceptance !== old?.acceptance ? seed.acceptance : d.acceptance
  const reset = changed(d.targets, next.targets)
  if (!reset && !changed(seed, old)) return d
  const newBody =
    title !== d.title ||
    acceptance !== d.acceptance ||
    old?.background !== seed.background ||
    old?.implementation !== seed.implementation ||
    old?.scope !== seed.scope
  const structural =
    reset ||
    old?.versionId !== seed.versionId ||
    old?.squadId !== seed.squadId ||
    old?.direction !== seed.direction ||
    old?.category !== seed.category ||
    old?.assigneeActorId !== seed.assigneeActorId ||
    old?.engineerId !== seed.engineerId ||
    old?.productActorId !== seed.productActorId ||
    old?.workflowId !== seed.workflowId
  return {
    ...(newBody || structural ? clearProposal(d) : d),
    seed,
    title,
    acceptance,
    documentContext: next.documentContext,
    confirmed: !newBody && d.confirmed,
    versionId: next.versionId,
    squadId: next.squadId,
    category: next.category,
    direction: next.direction,
    targets: next.targets,
    references: reset ? [] : d.references,
    owner: old?.assigneeActorId === seed.assigneeActorId ? d.owner : next.owner,
    product: old?.productActorId === seed.productActorId ? d.product : next.product,
    engineer: old?.engineerId === seed.engineerId ? d.engineer : next.engineer,
    previousOwner: next.previousOwner,
  }
}
