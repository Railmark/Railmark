import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { adviceInputs, adviceTargets, answerAdvice, requestAdvice } from '@/lib/collab/bot-advice'
import { activeSummary, approvedSummary, nodeMessages } from '@/lib/collab/flow-inputs'
import { startConsultation } from '@/lib/collab/consultation'
import { applyLocal, localRoom, roomView } from '@/lib/collab/room-model'
import { guestBots } from '@/lib/collab/guest-consult'
import { instructionsText, turnQueue } from '@/lib/collab/turn-queue'
import { message, pause, reply } from '@/lib/collab/relay'
import { nodeDefaults } from '@/lib/collab/node-settings'
import { memStorage } from './cloud-workflow-migration-fixtures'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabSession } from '@/lib/collab/types'

vi.mock('@/lib/cloud/scope', () => ({ generation: () => 1, scopeKey: () => 'alpha' }))
const actors: TeamActor[] = [
  { id: 1, teamId: 1, displayName: '负责人', kind: 'human', enabled: true },
  { id: 2, teamId: 1, displayName: '分析', kind: 'bot', enabled: true },
  { id: 3, teamId: 1, displayName: '评审', kind: 'bot', enabled: true },
  { id: 4, teamId: 1, displayName: '临时', kind: 'bot', botEngine: 'custom', enabled: true },
]
function session(): CollabSession {
  return {
    id: 'consult', name: '咨询', workflowId: 9, requirementId: 1, requirementKey: 'RM-1', stageIndex: 1,
    status: 'running', runId: 'turn', updatedAt: '', revision: 1, creatorActorId: 1, messages: [], docs: [], comments: [], assets: [],
    workflowSnapshot: { name: '专家', version: 'a'.repeat(64), targetDigest: 'b'.repeat(64), cloud: false,
      skipped: [], skippedIds: [], allowGuestBots: true, allowInvites: false, risk: { level: 2, reasons: [], multi: false,
        policy: { workflow: 'light', parallel: true, experts: [] } } },
    stages: [
      { id: 'first', slot: 'custom', actorId: 2, title: '草案', inputs: [], nodePolicy: nodeDefaults('custom') },
      { id: 'second', slot: 'custom', actorId: 3, title: '评审', inputs: ['first'],
        nodePolicy: { ...nodeDefaults('custom'), consultTargets: ['first', 'third'] } },
      { id: 'third', slot: 'custom', actorId: 1, title: '确认', inputs: ['second'] },
      { id: 'fourth', slot: 'custom', actorId: 2, title: '核对', inputs: ['third'], nodePolicy: nodeDefaults('custom') },
    ],
  }
}
beforeEach(() => vi.stubGlobal('localStorage', memStorage()))
afterEach(() => vi.unstubAllGlobals())

it('临时 Bot 与真人邀请权限独立，移除后不再是共享成员', () => {
  const s = session()
  const room = localRoom(s, actors, 1)
  expect(room.canInvite).toBe(false)
  const record = applyLocal(s, room, 1, { action: 'invite', data: { actorId: 4 } }, actors)
  const invited = localRoom(s, actors, 1, record)
  expect(invited.invitedIds).toEqual([4])
  expect(guestBots(s, actors, 1, roomView(invited, 1))).toEqual([actors[3]])
  const removed = applyLocal(s, invited, 1, { action: 'remove', data: { actorId: 4 } }, actors)
  expect(localRoom(s, actors, 1, removed).invitedIds).toEqual([])
  s.workflowSnapshot!.allowGuestBots = false
  s.workflowSnapshot!.allowInvites = true
  expect(() => applyLocal(s, room, 1, { action: 'invite', data: { actorId: 4 } }, actors)).toThrow()
})

it('相同 Bot 可指定核对节点，不能借引用越权转交', () => {
  const s = message(session(), 3, 'summary', '原始建议')
  const referenceId = s.messages.at(-1)!.id
  const selected = startConsultation(s, 1, actors, { text: '@分析 复核', referenceId, stageId: 'fourth' })
  expect(selected.opening.recipients).toEqual([3])
  expect(() => startConsultation(s, 1, actors, { text: '@评审 复核', referenceId, stageId: 'fourth' })).toThrow()
})

it('授权咨询只执行一次，目标的答复不替代正式产物，真人答复不自动审批', () => {
  const s = message(session(), 2, 'summary', '原草案', { stageIndex: 0 })
  expect(adviceTargets(s).map(t => t.id)).toEqual(['first', 'third'])
  const ask = { targetId: 'first', question: '范围是否足够？' }
  const { session: waiting } = requestAdvice(s, ask, actors, 1)
  expect(() => requestAdvice(s, { ...ask, targetId: 'fourth' }, actors, 1)).toThrow()
  expect(() => reply(waiting, 1, '通过', 'accept', false, actors)).toThrow()
  const checked = answerAdvice(waiting, actors[1], '需要限定范围')
  expect(activeSummary(checked, 0)?.text).toBe('原草案')
  expect(approvedSummary(checked, 0).summary?.text).toBe('原草案')
  expect(adviceInputs(checked)).toEqual([{ question: ask.question, answer: '需要限定范围' }])
  expect(adviceTargets(checked)).toEqual([])
  expect(() => requestAdvice(checked, ask, actors, 1)).toThrow()
  const human = requestAdvice(s, { ...ask, targetId: 'third' }, actors, 1)
  expect(() => reply(human.session, 1, '通过', 'accept', false, actors)).toThrow()
  const response = reply(human.session, 1, '需参考退款时间', undefined, false, actors)
  expect(response.stageIndex).toBe(1)
  expect(approvedSummary(response, 2).summary).toBeUndefined()
})

it('指令按原运行轮次排队与撤销，确认后只重跑原节点', async () => {
  const s = message(session(), 3, 'plan', '运行中')
  const item = { id: 'i', actorId: 1, text: '只核对最近三天', action: 'steer' as const }
  await turnQueue(s, 1, 1, 'queue', item)
  expect(await turnQueue(s, 1, 1, 'cancel', item)).toEqual([])
  await turnQueue(s, 1, 1, 'queue', item)
  const rows = await turnQueue(s, 1, 1, 'claim')
  expect(rows).toEqual([item])
  await expect(turnQueue(s, 1, 1, 'cancel', item)).rejects.toThrow()
  const stopped = pause(s, 3, 1, 'question', instructionsText(s, rows, '旧结论'))
  expect(() => reply(stopped, 1, '直接通过', 'accept', false, actors)).toThrow()
  const rerun = reply(stopped, 1, '', 'retry', false, actors)
  expect(rerun.stageIndex).toBe(1)
  expect(nodeMessages(rerun).at(-1)?.text).toContain(item.text)
  expect(nodeMessages({ ...rerun, stageIndex: 2 })).toEqual([])
  expect(await turnQueue({ ...s, runId: 'next' }, 1, 1, 'claim')).toEqual([])
})
