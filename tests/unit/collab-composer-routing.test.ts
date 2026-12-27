import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { clearConsultTargets, useRouting } from '@/components/workspace/collab/composer-routing'
import { composerChoices } from '@/components/workspace/collab/composer-choices'
import type { useSession } from '@/components/workspace/collab/context'
import { readDiscussionReply, replyPartText } from '@/lib/collab/reply-part'
import { mentionedActors } from '@/lib/collab/recipients'
import type { CollabSession } from '@/lib/collab/types'
import type { MessagePart } from '@/lib/collab/message-part'
import type { TeamActor } from '@/lib/cloud/types'
import { setAppLocale } from '@/lib/i18n'

vi.mock('@/lib/cloud/runtime', () => ({ useIsDesktopRuntime: () => true }))
afterEach(() => setAppLocale('zh-CN'))

const view: {
  actors: TeamActor[], session: CollabSession, room: { isMember: boolean, readOnly: boolean, memberIds: number[], invitedIds: number[] },
  branches: string[], myActorId: number, consult: ReturnType<typeof vi.fn>, replyTo?: string, replyPart?: MessagePart
} = {
  actors: [
    { id: 1, teamId: 1, kind: 'human', enabled: true, displayName: '李明' },
    { id: 2, teamId: 1, kind: 'bot', enabled: true, displayName: '主持' },
    { id: 3, teamId: 1, kind: 'bot', enabled: true, displayName: '专家', botEngine: 'custom' },
  ],
  session: {
    id: 'room', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1,
    updatedAt: '', revision: 1, assets: [], comments: [],
    creatorActorId: 1, status: 'blocked', gate: { id: 'gate', ownerActorId: 1, kind: 'question', reason: '' },
    stages: [{ actorId: 2, title: '主持', slot: 'clarifier' }], stageIndex: 0, messages: [], docs: [],
  },
  room: { isMember: true, readOnly: false, memberIds: [1, 2, 3], invitedIds: [3] },
  branches: [], myActorId: 1, consult: vi.fn(),
}

function route(text: string, state: Omit<typeof view, 'room'> & { room?: typeof view.room } = view, roomOnly = false, sheetDiscussion = false) {
  let result: ReturnType<typeof useRouting> | undefined
  function Probe() {
    const canDiscuss = !!state.room?.isMember && !state.room.readOnly
    result = useRouting(state as unknown as ReturnType<typeof useSession>, text, roomOnly, canDiscuss, undefined, sheetDiscussion)
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return result!
}

it('题单下纯文本发群聊，提及流程 Bot 仅咨询，显式群讨论禁止切换到模型', () => {
  const message = { id: 'gate', actorId: 2, type: 'question' as const, text: '请确认', createdAt: '', questions: [] }
  const state = { ...view, session: { ...view.session, messages: [message] }, branches: ['web/main'] }
  const group = route('请核对', state, true, true)
  expect(route('', { ...state, room: undefined }).target).toBe('仅咨询')
  expect(group).toMatchObject({ discussion: true, withDiscussion: true, canConsult: false, target: '发到群聊' })
  const batch = route('@全部流程 Bot @web/main 请核对', state, true, true)
  expect(batch).toMatchObject({ discussion: false, canConsult: true, consultOnly: true, batch: true, botCount: 1,
    message: '@主持 @web/main 请核对' })
  expect(clearConsultTargets(batch)).toBe('@web/main 请核对')
  expect(route('@主持 请核对', state, true).blocked).toBe(true)
  expect(route('@主持 @李明 请核对', state, true, true).blocked).toBe(true)
  const picker = composerChoices(state as unknown as ReturnType<typeof useSession>, group, undefined, '', true)
  expect(picker.groups.map(item => item.label)).toEqual(['流程 Bot · 咨询不推进流程', '临时 Bot', '群成员', '关联项目分支与需求条目'])
  expect(picker.choices.map(item => item.token)).toEqual(['主持', '全部流程 Bot', '专家', '李明', 'web/main'])
})

it('批量清除保留普通文本和引用，发送展开与实际去重人数一致', () => {
  const result = route('请 @Everyone @主持 @web/main 核对', { ...view, branches: ['web/main'] })
  expect(result.botCount).toBe(1)
  expect(mentionedActors(result.message, view.actors).map(actor => actor.id)).toEqual([2])
  expect(clearConsultTargets(result)).toBe('请   @web/main 核对')
  expect(route('回复').target).toBe('回复主持 · 继续流程')
})

it('没有咨询权限时隐藏批量选择，不能将失效咨询作为流程回复发出', () => {
  const state = { ...view, room: { ...view.room, readOnly: true } }
  const result = route('@全部流程 Bot 请核对', state)
  expect(result.candidates).not.toContain(result.all)
  expect(result).toMatchObject({ blocked: true, canConsult: false })
})

it('受邀 Bot 只出现一次，所有人只咨询编排节点，纯点名保持禁用', () => {
  const all = route('@所有人 请核对')
  expect(all.candidates.filter(item => item.token === '专家')).toHaveLength(1)
  expect(all.bots.map(item => item.token)).toEqual(['主持'])
  expect(all.targets.map(actor => actor.id)).toEqual([2])
  expect(all).toMatchObject({ blocked: false, canConsult: true, consultOnly: true })
  expect(route('@所有人 ')).toMatchObject({ blocked: true, canConsult: false })
})

it.each(['zh-CN', 'en-US'] as const)('切换到 %s 后继续识别新旧中英文批量草稿', locale => {
  setAppLocale(locale)
  const label = locale === 'zh-CN' ? '全部流程 Bot' : 'All workflow bots'
  for (const token of ['全部流程 Bot', 'All workflow bots', '所有人', 'Everyone']) {
    const result = route('@' + token + ' 请核对')
    expect(result.all).toMatchObject({ label, token: label, detail: expect.stringContaining('1') })
    expect(result.parts[1]).toBe(result.all)
    expect(result.candidates.filter(item => item === result.all)).toHaveLength(1)
    expect(result.targets.map(actor => actor.id)).toEqual([2])
    expect(result).toMatchObject({ blocked: false, canConsult: true, consultOnly: true })
    expect(route('@' + token + ' ')).toMatchObject({ blocked: true, canConsult: false })
    expect(route('@' + token + ' 请核对', view, true).blocked).toBe(true)
  }
})

it('候选按主责、批量、其余流程 Bot、临时 Bot、真人、引用顺序排列，批量只展开启用的流程 Bot', () => {
  const reviewer = { ...view.actors[1], id: 4, displayName: '评审' }
  const state = {
    ...view, actors: [...view.actors, reviewer, { ...reviewer, id: 5, enabled: false, displayName: '停用' }],
    branches: ['web/main'],
    session: { ...view.session, stageIndex: 1, stages: [
      ...view.session.stages, { actorId: 4, title: '评审', slot: 'review' },
      { actorId: 1, title: '确认', slot: 'freeze' }, { actorId: 5, title: '停用', slot: 'tester' },
      { actorId: 4, title: '复审', slot: 'review' },
    ] },
  }
  const result = route('@全部流程 Bot @web/main', state)
  expect(result.candidates.map(item => item.token)).toEqual(['评审', '全部流程 Bot', '主持', '专家', '李明', 'web/main'])
  expect(result.targets.map(actor => actor.id)).toEqual([4, 2])
  expect(result.all.detail).toBe('咨询 2 位 Bot')
  expect(result.blocked).toBe(false)
  expect(route('@全部流程 Bot @专家 请核对', state).blocked).toBe(true)
  expect(route('@全部流程 Bot @李明 请核对', state).blocked).toBe(true)
  const human = route('', { ...state, session: { ...state.session, stageIndex: 2 } })
  expect(human.candidates[0].token).toBe('李明')
  expect(human.bots.map(item => item.token)).toEqual(['主持', '评审'])
})

it('批量名称与成员、临时 Bot 或引用撞名时禁止发送，其他无歧义的批量名称仍可用', () => {
  for (const [token, index] of [['全部流程 Bot', 0], ['Everyone', 2], ['所有人', 1]] as const) {
    const actors = view.actors.map((actor, i) => i === index ? { ...actor, displayName: token } : actor)
    const result = route('@' + token + ' 请核对', { ...view, actors })
    expect(result.candidates.some(item => item.token === token)).toBe(false)
    expect(result).toMatchObject({ blocked: true, canConsult: false, targets: [] })
  }
  const collision = { ...view, branches: ['All workflow bots'] }
  expect(route('@All workflow bots 核对', collision).blocked).toBe(true)
  expect(route('@全部流程 Bot 核对', collision).blocked).toBe(false)
  const duplicate = { ...view, actors: [...view.actors, { ...view.actors[0], id: 4, displayName: '主持' }] }
  expect(route('@全部流程 Bot 核对', duplicate).blocked).toBe(true)
})

it('流程中没有可用 Bot 时，旧草稿不会转发到群讨论或临时 Bot', () => {
  const state = { ...view, actors: view.actors.filter(actor => actor.id !== 2) }
  expect(route('@所有人 复核', state, true)).toMatchObject({ blocked: true, withDiscussion: false })
  expect(route('@Everyone @专家 复核', state)).toMatchObject({ blocked: true, canConsult: false })
})

it('临时专家走独立咨询，混合点名和无权咨询时禁止发送', () => {
  const guest = route('@专家 请核对')
  expect(guest.guest).toBe(true)
  expect(guest.actor?.id).toBe(3)
  expect(guest.blocked).toBe(false)
  expect(route('@主持 @专家 核对').blocked).toBe(true)
  expect(route('@专家 @主持 核对').blocked).toBe(true)
  for (const room of [
    { ...view.room, isMember: false },
    { ...view.room, readOnly: true },
    { ...view.room, invitedIds: [] },
  ]) {
    const unavailable = route('@专家 请核对', { ...view, room })
    expect(unavailable.candidates.some(item => item.token === '专家')).toBe(false)
    expect(unavailable.blocked).toBe(true)
  }
})

const summary = {
  type: 'summary' as const, id: 'summary', actorId: 2, text: '整条总结', docId: 'doc', createdAt: '',
  unverifiedItems: ['第一次重试', '请 @李明 核对\n@主持 的记录'],
}
const reply: typeof view = {
  ...view, replyTo: summary.id, replyPart: { kind: 'unchecked', index: 1 },
  session: { ...view.session, messages: [summary], docs: [{ id: 'doc', kind: 'plan', actorId: 2, createdAt: '',
    title: '退款方案', version: 1, summary: '人工复核', markdown: '' }] },
}
const session = reply.session

it('局部回复保留原消息 ID，只有正文中的提及会触发通知，收件端只展示一次引用', () => {
  const result = route('我确认了', reply, true)
  expect(result).toMatchObject({ body: '> [2] 请 ＠李明 核对 ＠主持 的记录\n我确认了', blocked: false, discussion: true })
  expect(result.targets.some(actor => actor.id === 1)).toBe(false)
  expect(mentionedActors(result.body, reply.actors)).toEqual([])
  expect(readDiscussionReply(session, reply.replyTo, result.body)).toEqual({ part: reply.replyPart, text: '我确认了' })
  expect(replyPartText(session, summary.id, { kind: 'unchecked', index: 1 })).toBe(summary.unverifiedItems[1])
  expect(route('@李明 请处理', reply, true).targets.map(actor => actor.id)).toEqual([1])
})

it('文档回复按当前版本还原，普通引用、伪造引用和来源缺失时保留正文', () => {
  const part: MessagePart = { kind: 'document', docId: 'doc' }
  const { body } = route('请确认', { ...reply, replyPart: part }, true)
  expect(body).toBe('> 退款方案 v1 人工复核\n请确认')
  expect(readDiscussionReply(session, reply.replyTo, body)).toEqual({ part, text: '请确认' })
  expect(readDiscussionReply(session, 'other', body)).toEqual({ text: body })
  expect(readDiscussionReply(session, reply.replyTo, '> [1] 伪造引用\n请确认')).toEqual({ text: '> [1] 伪造引用\n请确认' })
  expect(route('请确认', { ...reply, replyPart: undefined }, true).body).toBe('请确认')
})

it('局部引用不能单独发送，失效选段阻止发送，引用首行计入 8000 字限制', () => {
  expect(route('   ', reply, true)).toMatchObject({ blocked: true, body: '' })
  expect(route('核对', { ...reply, replyPart: { kind: 'unchecked', index: 99 } }, true))
    .toMatchObject({ blocked: true, invalidMessage: true })
  const length = route('a', reply, true).body.length - 1
  expect(route('a'.repeat(8000 - length), reply, true).blocked).toBe(false)
  expect(route('a'.repeat(8001 - length), reply, true).blocked).toBe(true)
})
