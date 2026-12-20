import type { GitCommit } from '../../../lib/mygo-git'

export interface GraphRow {
  commit: GitCommit
  lane: number
  incoming: boolean
  through: number[]
  parents: number[]
}

// Git log may emit a parent before a child from another branch with an older clock.
// Keep the original order wherever possible, moving these children before their parent.
function orderedCommits(commits: GitCommit[]) {
  const names = new Map<string, string>()
  for (const c of commits) {
    names.set(c.fullHash, c.fullHash)
    names.set(c.hash, c.fullHash)
  }
  const children = new Map<string, GitCommit[]>()
  const parents = new Map<string, string[]>()
  for (const c of commits) {
    const hashes = c.parents.split(/\s+/).filter(Boolean).map(hash => names.get(hash) ?? hash)
    parents.set(c.fullHash, hashes)
    for (const hash of hashes) {
      const list = children.get(hash) ?? []
      list.push(c)
      children.set(hash, list)
    }
  }
  const sorted: GitCommit[] = []
  const seen = new Set<string>()
  function include(c: GitCommit) {
    if (seen.has(c.fullHash)) return
    seen.add(c.fullHash)
    children.get(c.fullHash)?.forEach(include)
    sorted.push(c)
  }
  commits.forEach(include)
  return { sorted, parents }
}

export function commitGraph(commits: GitCommit[], more: boolean) {
  const { sorted, parents } = orderedCommits(commits)
  const lanes: (string | undefined)[] = []
  const rows: GraphRow[] = []
  function allocate(hash: string) {
    const current = lanes.indexOf(hash)
    if (current !== -1) return current
    const free = lanes.indexOf(undefined)
    const lane = free === -1 ? lanes.length : free
    lanes[lane] = hash
    return lane
  }

  for (const commit of sorted) {
    const incoming = lanes.includes(commit.fullHash)
    const lane = allocate(commit.fullHash)
    lanes[lane] = undefined
    const through = lanes.flatMap((hash, i) => hash ? [i] : [])
    // Keep the first parent on this lane, unless another child already points to it.
    const next = (parents.get(commit.fullHash) ?? []).filter(hash => more || parents.has(hash))
    if (next.length && !lanes.includes(next[0])) lanes[lane] = next[0]
    rows.push({ commit, lane, incoming, through, parents: next.map(allocate) })
  }
  return { rows, width: lanes.length }
}
