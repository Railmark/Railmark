import type { LinkDraft } from './link-draft'

// Ignore transient chooser metadata such as currentBranch when comparing saved links.
function same(a?: LinkDraft, b?: LinkDraft) {
  return a === b || !!a && !!b &&
    (['projectId', 'directoryId', 'group', 'path', 'branch', 'baseBranch', 'pushTarget', 'state'] as const)
      .every(key => a[key] === b[key])
}

export function mergeProjectLinks(base: LinkDraft[], mine: LinkDraft[], latest: LinkDraft[]) {
  const index = (rows: LinkDraft[]) => new Map(rows.map(r => [r.draftId, r]))
  const original = index(base)
  const local = index(mine)
  const remote = index(latest)
  const conflicts: string[] = []
  const keepMine = new Map(remote)
  const keepLatest = new Map(remote)
  for (const id of new Set([...original.keys(), ...local.keys()])) {
    const old = original.get(id)
    const next = local.get(id)
    const current = remote.get(id)
    if (same(next, old) || same(next, current)) continue
    if (next) keepMine.set(id, next)
    else keepMine.delete(id)
    if (!same(old, current)) {
      conflicts.push((current || old || next)!.projectName)
    } else if (next) keepLatest.set(id, next)
    else keepLatest.delete(id)
  }
  return { conflicts, mine: [...keepMine.values()], latest: [...keepLatest.values()] }
}
