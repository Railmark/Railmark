import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { decisionDraftKey, readDraft, submitDecision, writeDraft } from '@/components/workspace/collab/drafts'
import type { CollabSession } from '@/lib/collab/types'
import { memStorage } from './cloud-workflow-migration-fixtures'

const session: CollabSession = {
  id: 'room', name: '协作', status: 'blocked', workflowId: 1, stageIndex: 0,
  requirementId: 1, requirementKey: 'RM-1', revision: 1, updatedAt: '',
  stages: [{ id: 'review', title: '评审', actorId: 1, slot: 'review' }],
  gate: { id: 'first', kind: 'question', ownerActorId: 1, reason: '待确认' },
  messages: [], docs: [], comments: [], assets: [],
}
const key = decisionDraftKey('team', 1, session)
const reject = { key: key + '.reject', value: '  需补充测试  ' }
const recipient = { key: key + '.recipient', value: '2' }
const reason = { key: key + '.transfer', value: '请复核' }

beforeEach(() => vi.stubGlobal('localStorage', memStorage()))
afterEach(() => vi.unstubAllGlobals())

it('工作区、成员、会话、节点和轮次隔离，普通修订保留原草稿', () => {
  writeDraft(reject.key, reject.value)
  for (const other of [
    decisionDraftKey('other', 1, session),
    decisionDraftKey('team', 2, session),
    decisionDraftKey('team', 1, { ...session, id: 'other' }),
    decisionDraftKey('team', 1, { ...session, stages: [{ ...session.stages[0], id: 'other' }] }),
    decisionDraftKey('team', 1, { ...session, gate: { ...session.gate!, id: 'second' } }),
  ]) expect(readDraft(other + '.reject')).toBe('')
  const restored = decisionDraftKey('team', 1, { ...session, revision: 2 })
  expect(readDraft(restored + '.reject')).toBe(reject.value)
})

it('审批或转交失败保留输入，成功仅清除对应操作的草稿', async () => {
  for (const draft of [reject, recipient, reason]) writeDraft(draft.key, draft.value)
  const fail = async () => { throw Error('提交失败') }
  await submitDecision(fail, reject)
  await submitDecision(fail, recipient, reason)
  for (const draft of [reject, recipient, reason]) expect(readDraft(draft.key)).toBe(draft.value)
  await submitDecision(async () => {}, reject)
  expect(readDraft(reject.key)).toBe('')
  expect(readDraft(recipient.key)).toBe(recipient.value)
  expect(readDraft(reason.key)).toBe(reason.value)
  await submitDecision(async () => {}, recipient, reason)
  expect(readDraft(recipient.key)).toBe('')
  expect(readDraft(reason.key)).toBe('')
})

it('旧请求完成时保留新修改的转交对象和理由', async () => {
  writeDraft(recipient.key, recipient.value)
  writeDraft(reason.key, reason.value)
  const pending = submitDecision(async () => {}, recipient, reason)
  writeDraft(recipient.key, '3')
  await pending
  expect(readDraft(recipient.key)).toBe('3')
  expect(readDraft(reason.key)).toBe(reason.value)
})

it('本地存储不可用时在当前进程内保留和清除草稿', async () => {
  vi.stubGlobal('localStorage', undefined)
  const offline = { ...reject, key: decisionDraftKey('offline', 1, session) + '.reject' }
  writeDraft(offline.key, offline.value)
  expect(readDraft(offline.key)).toBe(offline.value)
  await submitDecision(async () => {}, offline)
  expect(readDraft(offline.key)).toBe('')
})
