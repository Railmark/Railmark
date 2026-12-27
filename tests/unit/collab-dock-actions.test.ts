import { expect, it, vi } from 'vitest'
import { dockAction } from '@/components/workspace/collab/decision-state'
import type { useSession } from '@/components/workspace/collab/context'
import type { CollabMessage } from '@/lib/collab/types'

type View = ReturnType<typeof useSession>

const card: CollabMessage = {
  id: 'current', actorId: 3, type: 'question', stageIndex: 0, text: '', createdAt: '',
  questionDocId: 'doc', questions: [{ id: 'scope', question: '上线范围？' }],
}
const room = { isMember: true, readOnly: false } as View['room']
const session = {
  id: 'PAY-2', stageIndex: 0, status: 'blocked',
  docs: [{ id: 'doc', kind: 'requirement', version: 1 }],
  messages: [{ ...card, id: 'old' }, card],
  gate: { id: card.id, kind: 'question', ownerActorId: 1 },
} as View['session']
const view = {
  session, room, myActorId: 1, busy: false, answerQuestions: vi.fn(), roomData: { send: vi.fn() },
} as unknown as View

it('本人待答时定位当前题单，保留前一轮历史', () => {
  expect(dockAction(view)).toEqual({ kind: 'questions', anchor: card.id })
  expect(view.answerQuestions).not.toHaveBeenCalled()
})

it('等待他人时展示处理人，只有可发言的群成员能返回讨论', () => {
  const other = { ...view, myActorId: 2 }
  expect(dockAction(other)).toEqual({ kind: 'discussion', owner: 1 })
  for (const locked of [
    { roomData: undefined }, { room: { ...room, readOnly: true } }, { room: { ...room, isMember: false } },
    { consultDraft: { question: '草稿' } },
  ]) expect(dockAction({ ...other, ...locked } as View)).toEqual({ kind: 'conversation', owner: 1 })
})

it('只读、执行中、待刷新或没有提交接口时不提示答题', () => {
  for (const blocked of [
    { readOnly: true }, { busy: true }, { staleQuestions: true }, { answerQuestions: undefined },
    { room: { ...room, readOnly: true } }, { room: { ...room, isMember: false } },
  ]) expect(dockAction({ ...view, ...blocked } as View).kind).not.toBe('questions')
  expect(dockAction({ ...view, readOnly: true }).kind).toBe('discussion')
})

it('审批、过期题单、无效题单和已答完的题单均不提供作答入口', () => {
  const approval = { ...session, gate: { ...session.gate!, approval: true as const } }
  expect(dockAction({ ...view, session: approval }).kind).toBe('discussion')
  for (const message of [
    { ...card, questions: undefined }, { ...card, questionDocId: 'old' },
    { ...card, stageIndex: 1 }, { ...card, questions: [] },
  ]) {
    expect(dockAction({ ...view, session: { ...session, messages: [message] } }).kind).toBe('discussion')
  }
  const answered: CollabMessage = {
    id: 'reply', type: 'human', actorId: 1, createdAt: '', text: '', answerTo: card.id,
    answers: [{ id: 'scope', answer: '小流量' }],
  }
  expect(dockAction({ ...view, session: { ...session, messages: [card, answered] } }).kind).toBe('discussion')
})
