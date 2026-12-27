import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createConsultDrafts, readComposerDrafts, writeComposerDraft, writeDraft } from '@/components/workspace/collab/drafts'
import { memStorage } from './cloud-workflow-migration-fixtures'

const key = 'railmark.collab.draft.1.room'
beforeEach(() => vi.stubGlobal('localStorage', memStorage()))
afterEach(() => vi.unstubAllGlobals())

it('引用咨询跨群、重进后保留提问和节点，取消只清当前咨询，旧回调不能覆盖新问题', () => {
  const drafts = createConsultDrafts('team', 1)
  const first = { stageId: 'review', actorId: 5, question: '核对次数', referenceId: 'original' }
  writeComposerDraft(key, 'discussion', '群消息')
  drafts.set('room', first)
  expect(drafts.get('other')).toBeUndefined()
  expect(createConsultDrafts('team', 2).get('room')).toBeUndefined()
  expect(createConsultDrafts('other', 1).get('room')).toBeUndefined()
  expect(createConsultDrafts('team', 1).get('room')).toEqual(first)
  const next = { ...first, question: '核对时间' }
  drafts.set('room', next)
  expect(drafts.set('room', undefined, first)).toBe(false)
  expect(drafts.get('room')).toEqual(next)
  drafts.set('room', undefined, next)
  expect(createConsultDrafts('team', 1).get('room')).toBeUndefined()
  expect(readComposerDrafts(key).discussion).toBe('群消息')
})

it('切群后选中最近编辑的非空草稿，清空或发送后恢复另一份', () => {
  writeComposerDraft(key, 'discussion', '@Maya')
  writeComposerDraft(key, 'flow', '@研发工程师 请确认重试次数')
  expect(readComposerDrafts(key)).toEqual({
    flow: '@研发工程师 请确认重试次数', discussion: '@Maya', preferred: 'flow',
  })
  writeComposerDraft(key, 'discussion', '@Maya 请补充')
  expect(readComposerDrafts(key).preferred).toBe('discussion')
  writeComposerDraft(key, 'discussion', '')
  expect(readComposerDrafts(key).preferred).toBe('flow')
  writeComposerDraft(key, 'discussion', '讨论')
  writeComposerDraft(key, 'flow', '更新')
  writeComposerDraft(key, 'flow', '')
  expect(readComposerDrafts(key).preferred).toBe('discussion')
  writeComposerDraft(key, 'discussion', '')
  expect(readComposerDrafts(key)).toEqual({ flow: '', discussion: '', preferred: 'flow' })
})

it('恢复局部咨询时保留引用快照，拒绝损坏的引用范围', () => {
  const draft = { actorId: 5, question: '核对', referenceId: 'original', quote: '第二项',
    part: { kind: 'unchecked', index: 1 } } as const
  createConsultDrafts('team', 1).set('room', draft)
  expect(createConsultDrafts('team', 1).get('room')).toEqual(draft)
  const storageKey = 'railmark.collab.consultDraft.' + JSON.stringify(['team', 1, 'room'])
  for (const part of [null, { kind: 'unchecked', index: 0.5 }, { kind: 'document', docId: '' }]) {
    writeDraft(storageKey, JSON.stringify({ ...draft, part }))
    expect(createConsultDrafts('team', 1).get('room')).toBeUndefined()
  }
})

it('旧草稿按原顺序恢复，空白、其他群和文档输入不改变会话优先级', () => {
  writeDraft(key, '旧流程')
  expect(readComposerDrafts(key).preferred).toBe('flow')
  writeDraft(key + '.discussion', '旧讨论')
  expect(readComposerDrafts(key).preferred).toBe('discussion')
  writeComposerDraft(key, 'flow', '新的流程草稿')
  writeComposerDraft(key + '.dock', 'flow', '文档草稿')
  writeComposerDraft(key + '-other', 'discussion', '其他群')
  expect(readComposerDrafts(key).preferred).toBe('flow')
  writeComposerDraft(key, 'flow', '  ')
  expect(readComposerDrafts(key).preferred).toBe('discussion')
})
