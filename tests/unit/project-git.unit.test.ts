import { expect, it } from 'vitest'
import { commitGraph } from '../../components/workspace/git/git-graph'
import type { GitCommit } from '../../lib/mygo-git'

const commit = (hash: string, parents = ''): GitCommit => ({
  hash, fullHash: hash.padEnd(40, '0'), parents, author: '', subject: '', body: '', date: '',
})

it('uses abbreviated and full parent hashes to fork a merge and join at its common ancestor', () => {
  const root = commit('aaaaaaa')
  const commits = [
    commit('ddddddd', 'ccccccc bbbbbbb'), commit('ccccccc', root.fullHash), commit('bbbbbbb', root.hash), root,
  ]
  const graph = commitGraph(commits, false)
  expect(graph.width).toBe(2)
  expect(graph.rows.map(({ lane, through, parents }) => [lane, through, parents])).toEqual([
    [0, [], [0, 1]],
    [0, [1], [0]],
    [1, [0], [0]],
    [0, [], []],
  ])
})

it('keeps history topological under clock skew, without drawing a false connection to another root', () => {
  const { rows } = commitGraph([commit('a'), commit('b', 'a'), commit('c')], false)
  expect(rows.map(row => row.commit.hash)).toEqual(['b', 'a', 'c'])
  expect(rows.map(row => row.incoming)).toEqual([false, true, false])
})

it('keeps pending lanes for the next page and drops excluded parents in a complete comparison', () => {
  const page = [commit('f', 'e d a'), commit('e', 'b')]
  expect(commitGraph(page, true).rows[0].parents).toEqual([0, 1, 2])
  expect(commitGraph(page, true).rows[1].through).toEqual([1, 2])
  expect(commitGraph(page, false).rows[0].parents).toEqual([0])
  expect(commitGraph([], false)).toEqual({ width: 0, rows: [] })
})
