import { expect, it } from 'vitest'
import { filterRequirements } from '@/components/workspace/version/requirement-filters'
import { poolFilters, type VersionFilters } from '@/components/workspace/version/version-list-state'
import { creationTypes, requirementType } from '@/lib/requirement-type'
import { makeReq, makeVersion } from '../browser/dashboard-fixture'

const categories = ['business', 'fix', 'technical', 'experience']
const roots = [...categories, ''].map((category, index) => makeReq({
  id: index + 1, versionId: 7, title: '申请退款' + index, category, direction: index === 0 ? '支付' : '交易',
}))
const children = new Map([[1, [6, 7].map(id => makeReq({
  id, versionId: 7, parentId: 1, category: 'fix', title: '重复回调' + id,
}))]])
const versions = [makeVersion({ id: 7, name: '年度迭代' })]
const filter = (patch: Partial<VersionFilters>, pool = true) =>
  filterRequirements(roots, children, { ...poolFilters, ...patch }, new Set(), versions, null, [], pool)

it('offers four creation types and keeps legacy uncategorized issues visible separately', () => {
  expect(creationTypes.map(type => type.value)).toEqual(categories)
  expect(requirementType(roots[4])).toBe('uncategorized')
  for (const [i, category] of [...categories, 'uncategorized'].entries()) {
    const { filtered, counts } = filter({ category })
    expect(filtered).toEqual([roots[i]])
    expect(Object.fromEntries(counts)).toEqual({
      all: 5, business: 1, fix: 1, technical: 1, experience: 1, uncategorized: 1,
    })
  }
})

it('counts each matching parent once, retaining the actual query matches in the calendar', () => {
  const match = filter({ query: '重复回调' })
  expect(match.filtered).toEqual([roots[0]])
  expect(match.calendar).toEqual(children.get(1))
  expect(Object.fromEntries(match.counts)).toEqual({ all: 1, business: 1 })
  expect(filter({ query: '重复回调', category: 'fix' }).filtered).toEqual([])
  expect(filter({ query: '年度迭代', direction: '交易' }).counts.get('all')).toBe(4)
  expect(filter({ query: '重复回调', category: 'fix' }, false).calendar).toEqual(children.get(1))
})
