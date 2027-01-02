import type { Draft, Target } from './draft'
import { label as l } from './draft'
import type { Requirement, Workspace, Delivery } from '../mygo'
import { requirementDocument, validLink } from '../requirement-document'
import { currentMember } from '../collab/plan'
import { eligibleHumans } from '../collab/node-assignments'
import { useTeamStore } from '../cloud/team-store'
import { gitScope } from '../cloud/local-git-bridge'
import { GitOps } from '../mygo-git'
import { ensureCurrent, generation } from '../cloud/scope'
import { isDesktopRuntime } from '../cloud/runtime'
import { useWorkspace } from '../workspace-store'
import { sha256Hex } from '../orchestration/hash'

export const stale = () => Error(l('需求、人员或方案已变化，请重新核对', 'The issue, people or plan changed. Review it again.'))
export function roster(d: Draft) {
  const state = useTeamStore.getState()
  const { team, member, cloud } = currentMember(state)
  if (!team || !member || !state.initialized || (cloud && !state.user)) throw stale()
  const squad = state.squads.find((s) => s.teamId === team.id && s.id === d.squadId)
  if (d.squadId && !squad) throw stale()
  const actors = state.actors.filter((a) => a.enabled && a.teamId === team.id)
  const humans = eligibleHumans(actors, team.id, cloud, member.id)
  return { team, member, cloud, actors, humans, squad, state }
}

// A fresh read at confirmation must never seed a missing team workflow.
export async function refreshRoster(d: Draft) {
  const { cloud, state, team } = roster(d)
  if (!cloud) return
  const epoch = generation()
  const { loadCloudTeams, loadCloudTeamDetails } = await import('../cloud/team-repository')
  ensureCurrent(epoch)
  const teams = await loadCloudTeams(state.user!)
  ensureCurrent(epoch)
  const current = teams.find((t) => t.id === team.id)
  if (!current?.membershipId || current.membershipId !== team.membershipId || current.role !== team.role) throw stale()
  const details = await loadCloudTeamDetails(team.id, current.role, false)
  ensureCurrent(epoch)
  const live = roster(d)
  if (
    live.team.membershipId !== current.membershipId ||
    live.team.role !== current.role ||
    live.state.actors !== state.actors ||
    live.state.workflows !== state.workflows ||
    live.state.squads !== state.squads
  )
    throw stale()
  useTeamStore.setState({ actors: details.actors, squads: details.squads, workflows: details.workflows })
}

export function linkOf(p: Target, ws: Workspace): Delivery {
  const project = ws.projects.find((x) => x.id === p.projectId)
  const dir = project?.directories.find((x) => x.id === p.directoryId)
  if (!project || !dir) throw stale()
  return {
    ...p,
    projectName: project.name,
    path: dir.path,
    state: p.state || 'todo',
    baseBranch: p.baseBranch ?? project.defaultBaseBranch ?? '',
    pushTarget: p.pushTarget ?? '',
    conflicts: [],
  }
}

export function materialize(d: Draft, ws: Workspace): Requirement {
  const { humans, cloud } = roster(d)
  const old = ws.requirements.find((r) => r.id === (d.savedId || d.issueId))
  if (
    (d.savedId || d.issueId) &&
    (!old ||
      old.parentId ||
      ['done', 'canceled'].includes(old.state) ||
      old.revision !== (d.savedId ? d.sourceVersion : d.revision))
  )
    throw stale()
  const versionId = old?.versionId ?? d.versionId ?? 0
  if (versionId && !ws.versions.some((v) => v.id === versionId && v.state !== 'released')) throw stale()
  const assignee = humans.find((a) => a.id === d.owner)
  if (!assignee) throw Error(l('请选择有权限的负责人', 'Choose an eligible owner.'))
  const req: Requirement = old || {
    key: '',
    title: d.title,
    category: d.category || 'business',
    direction: d.direction || '',
    state: 'todo',
    priority: 'none',
    assignee: '',
    labels: [],
    sortOrder: 0,
    squadId: d.squadId || 0,
    workflowId: 0,
    implementation: '',
    scope: '',
    acceptance: '',
    sourceUrl: '',
    updatedAt: '',
    latestLog: '',
    ...d.seed,
    id: 0,
    parentId: 0,
    versionId,
    background: d.seed?.background || d.documentContext?.background || d.original,
    projects: d.targets.map((t) => linkOf(t, ws)),
  }
  if (['done', 'canceled'].includes(req.state) || (!cloud && req.projects.some((p) => p.directoryId <= 0))) throw stale()
  if (!validSource(req.sourceUrl)) throw Error(invalidSourceMessage())
  if (
    old &&
    JSON.stringify(old.projects.map((p) => [p.projectId, p.directoryId, p.group, p.branch]).sort()) !==
      JSON.stringify(d.targets.map((p) => [p.projectId, p.directoryId, p.group, p.branch]).sort())
  )
    throw stale()
  if ([d.product, d.engineer].some((id) => id && !humans.some((a) => a.id === id))) throw stale()
  if (d.savedId) return req
  const next = {
    ...req,
    productActorId: d.product,
    engineerId: d.engineer,
    title: d.title.trim(),
    acceptance: d.acceptance.trim(),
    assigneeActorId: d.owner,
    assignee: assignee?.displayName || req.assignee,
  }
  if (!old || next.acceptance !== old.acceptance) next.bodyDocument = JSON.stringify(requirementDocument(next))
  return next
}

export function validSource(source?: string) {
  const value = source?.trim()
  if (!value) return true
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1]
  if (!authority || /[@%]/.test(authority) || /[\\\s\u0000-\u001f\u007f]/u.test(value) || !validLink(value)) return false
  // Match the desktop parser. The query is opaque, but path and fragment
  // escapes must both be complete before we record a durable intent.
  const [beforeHash, ...fragment] = value.split('#')
  const badEscape = /%(?![\da-f]{2})/i
  if (badEscape.test(beforeHash.split('?')[0]) || badEscape.test(fragment.join('#'))) return false
  const parsed = new URL(value)
  return !!parsed.hostname && !parsed.username && !parsed.password
}
export const invalidSourceMessage = () =>
  l(
    '请在「交接与来源」中填写有效的 HTTP 或 HTTPS 链接，或清空原始链接。',
    'Enter a valid HTTP or HTTPS link in the handoff settings or clear the source link.',
  )

export type Proof = { commit: string; files: string[]; key: string; term: string }
export const targetKey = (p: Target) => JSON.stringify([p.projectId, p.directoryId, p.branch, p.group])
export async function lookup(d: Draft, target: Target, term: string, expected = ''): Promise<Proof> {
  const token = generation()
  const ws = useWorkspace.getState().data
  if (!isDesktopRuntime() || !ws || roster(d).cloud || !d.targets.some((t) => targetKey(t) === targetKey(target)))
    throw Error(l('当前没有已授权的本机读取范围，可继续澄清。', 'No local read permission. You can continue clarifying.'))
  const dir = linkOf(target, ws)
  if (!dir.directoryId || !dir.branch) throw Error(l('未绑定可读取的分支', 'No readable branch linked.'))
  const raw = await GitOps.kickoffEvidence(
    gitScope(),
    dir.projectId,
    dir.directoryId,
    dir.path,
    d.savedId || d.issueId,
    dir.group,
    dir.branch,
    term,
    expected,
  )
  ensureCurrent(token)
  if (ws !== useWorkspace.getState().data) throw stale()
  const { commit, files } = JSON.parse(raw)
  if (!Array.isArray(files) || !files.length || !commit || (expected && commit !== expected)) throw stale()
  return { commit, files, key: targetKey(target), term }
}

export async function targetVersions(d: Draft, req: Requirement) {
  const token = generation()
  const result: string[] = []
  for (const p of req.projects) {
    if (!p.directoryId || !p.branch) throw Error(l('请核对仓库及分支', 'Check the repository and branch.'))
    const review = await GitOps.reviewGit(gitScope(), p.projectId, p.directoryId, p.path, p.baseBranch)
    ensureCurrent(token)
    if (!review.snapshot.branches.some((b) => b.ref === 'refs/heads/' + p.branch)) throw stale()
    const history = await GitOps.gitHistory(p.directoryId, 'refs/heads/' + p.branch, '')
    ensureCurrent(token)
    if (!history.head) throw stale()
    const verified = d.references?.find((r) => r.key === targetKey({ ...p, name: p.projectName }))
    if (verified?.commit && verified.commit !== history.head) throw stale()
    result.push(sha256Hex(JSON.stringify([p.projectId, p.group, p.branch, p.path, review.snapshot.remote, history.head])))
  }
  return result
}
