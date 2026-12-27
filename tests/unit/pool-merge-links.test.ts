import { expect, it } from 'vitest'
import type { LinkDraft } from '@/components/editors/link-draft'
import { mergeProjectLinks } from '@/components/editors/merge-project-links'

function link(name: string, branch = 'main'): LinkDraft {
  return { draftId: name, projectName: name, path: '/' + name, branch, group: 'backend', projectId: 1,
    baseBranch: '', pushTarget: '', directoryId: 1, state: 'todo', currentBranch: '' }
}

it('merges disjoint changes and keeps newly linked projects', () => {
  const a = link('A'), b = link('B'), c = link('C'), edited = link('A', 'local')
  const result = mergeProjectLinks([a, b], [edited, b], [a, link('B', 'theirs'), c])
  expect(result.conflicts).toEqual([])
  expect(result.mine).toEqual([edited, link('B', 'theirs'), c])
  expect(result.latest).toEqual(result.mine)
})

it('asks before removing a remotely changed link without losing unrelated edits', () => {
  const a = link('A'), b = link('B'), c = link('C'), remote = link('A', 'updated')
  const result = mergeProjectLinks([a], [b], [remote, c])
  expect(result.conflicts).toEqual(['A'])
  expect(result.mine).toEqual([c, b])
  expect(result.latest).toEqual([remote, c, b])
})
