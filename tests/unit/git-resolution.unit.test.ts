import { afterAll, expect, it } from 'vitest'
import { buildDirectoryIndex, resolveProject, choiceFor } from '../../lib/cloud/git-resolution'
import { normalizeGitRemote } from '../../lib/cloud/git-remote'

const remote = 'https://git.example.org/Team/web'
const dir = (id: number) => ({
  projectName: 'web',
  directory: { id, projectId: 7, path: '/test/' + id, remote },
  branch: 'main',
  identity: 'import' + id,
  issue: '',
})
it('GIT-02–04 keeps a manual choice or tombstone when paths, ids, remotes or workspaces change', () => {
  const first = dir(1),
    second = dir(2)
  const selected = choiceFor(second, remote)
  const all = buildDirectoryIndex([first, second])
  expect(resolveProject(remote, all).state).toBe('ambiguous')
  expect(resolveProject(remote, buildDirectoryIndex([second, first])).match).toBeUndefined()
  expect(resolveProject(remote, all, selected).match?.directory.id).toBe(2)
  expect(resolveProject(remote, all, { mode: 'off' }).state).toBe('off')
  const one = buildDirectoryIndex([first])
  expect(resolveProject(remote, one, selected)).toMatchObject({ state: 'stale', previous: selected })
  expect(resolveProject(remote, one).state).toBe('auto')
  expect(resolveProject('', one).state).toBe('unmatched')
  expect(resolveProject(remote, all, { mode: 'manual', id: 2 }).state).toBe('stale')
  expect(resolveProject(remote, buildDirectoryIndex([first, { ...second, identity: 'new' }]), selected).state).toBe('stale')
  expect(resolveProject(remote + '2', all, selected).state).toBe('stale')
  expect(
    resolveProject(
      remote,
      buildDirectoryIndex([{ ...second, directory: { ...second.directory, remote: remote + '2' } }]),
      selected,
    ).state,
  ).toBe('stale')
})

// Keep repetitions independent so a busy CI worker does not share a single timeout across all 15 samples.
const runs = new Map<number, { old: number[]; fast: number[]; calls: number; parsed: number }>()
it.each([1, 2, 3, 4, 5])('GIT-07 linear search vs one index, sample %i', () => {
  for (const count of [50, 200, 500]) {
    const entries = Array.from({ length: count }, (_, i) => ({
      ...dir(i + 1),
      directory: { ...dir(i + 1).directory, remote: remote + i },
    }))
    const targets = entries.map((e) => e.directory.remote).reverse()
    let n = 0
    const normalize = (s: string) => {
      n++
      return normalizeGitRemote(s)
    }
    const run = runs.get(count) ?? { old: [], fast: [], calls: 0, parsed: 0 }
    runs.set(count, run)
    const { old, fast } = run
    const start = performance.now()
    const previous = targets.map((value) => {
      const key = normalize(value)
      return entries.find((row) => normalize(row.directory.remote) === key)?.directory.id
    })
    old.push(performance.now() - start)
    run.calls = n
    expect(n).toBe(count + (count * (count + 1)) / 2)
    n = 0
    const next = performance.now()
    const index = buildDirectoryIndex(entries, normalize)
    const actual = targets.map((value) => resolveProject(value, index).match?.directory.id)
    fast.push(performance.now() - next)
    expect(actual).toEqual(previous)
    expect(n).toBe(count)
    run.parsed = n
  }
})
afterAll(() => {
  const median = (samples: number[]) => samples.sort((a, b) => a - b)[2]?.toFixed(3)
  for (const [count, { old, fast, calls, parsed }] of runs) {
    console.log('Git index', count, median(old), calls, median(fast), parsed)
  }
})
