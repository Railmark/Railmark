import { expect, it } from 'vitest'
import { appendAdvice, changedDocument, frozenDocument, linkedIssue } from '@/lib/consult/adopt'
import { requirementDocument } from '@/lib/requirement-document'
import type { Requirement, Workspace } from '@/lib/mygo'

const item = {id:1, title:'退款通知', key:'RM-1', background:'原文', implementation:'', scope:'',
  acceptance:'原标准', state:'backlog', priority:'medium', direction:'支付', businessLineId:7, versionId:2} as Requirement

it('appends just the chosen checks and preserves existing blocks, text and state', () => {
  const first = { ...item, ...appendAdvice(item,['仅通知一次'],'acceptance') }
  const second = { ...first, ...appendAdvice(first,['增加渠道回调'],'background') }
  expect(second.acceptance).toBe('原标准\n仅通知一次')
  expect(second.background).toBe('原文\n增加渠道回调')
  const criteria = (r: Requirement) => requirementDocument(r).content?.filter(node=>node.type === 'acceptance')
  expect(criteria(second)).toEqual(criteria(first))
  expect(criteria(second)?.[0]?.attrs?.done).toBe(false)
  expect(changedDocument(item, first)).toBe(true)
  expect(changedDocument(first, { ...first, revision:5, assignee:'陈屿' })).toBe(false)
})

it('keeps a follow-up independent of a frozen parent, with the original thread reference', () => {
  const canceled = {...item,state:'canceled'}
  const data = {requirements:[canceled],versions:[]} as unknown as Workspace
  expect(frozenDocument({...item,id:3,parentId:1},data)).toBe(true)
  expect(frozenDocument(item,{...data,versions:[{id:2,state:'released'}]} as Workspace)).toBe(true)
  const released = {requirements:[item],versions:[{id:2,state:'released'}]} as Workspace
  expect(frozenDocument({...item,id:3,parentId:1,versionId:0}, released)).toBe(true)
  const copy = linkedIssue(canceled,'补充退款通知',['验收退款去重'],false,'thread')
  expect(copy).toMatchObject({id:0,state:'backlog', versionId:0,parentId:0,businessLineId:7})
  expect(copy.background).toContain('RM-1')
  expect(copy.bodyDocument).toContain('thread')
  expect(canceled.acceptance).toBe('原标准')
})
