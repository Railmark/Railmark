import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { consultOptions, validateConsultItem } from '@/components/workspace/collab/consult-options'
import { WorkspaceContext, type useSession } from '@/components/workspace/collab/context'
import { MessageTools } from '@/components/workspace/collab/message-tools'
import { DiscussionMessage, Quote } from '@/components/workspace/collab/room-messages'
import type { TeamActor } from '@/lib/cloud/types'
import { startConsultation } from '@/lib/collab/consultation'
import { consultationText } from '@/lib/collab/consultation-reference'
import { discussionReply } from '@/lib/collab/reply-part'
import { consultTargets, guestPrompt, type ConsultDraft, type ConsultItem } from '@/lib/collab/guest-consult'
import { localRoom, roomView, type RoomMessage } from '@/lib/collab/room-model'
import { allowsSuggestions } from '@/lib/collab/settings'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

type View = ReturnType<typeof useSession>
const clicks = new Map<string, () => void>()
const copyToClipboard = vi.fn()
vi.mock('@/lib/cloud/runtime', () => ({ useIsDesktopRuntime: () => true, copyToClipboard: (text: string) => copyToClipboard(text) }))
vi.mock('@/lib/collab/settings', () => ({ allowsSuggestions: vi.fn(() => true) }))
vi.mock('@/components/ui/button', () => ({
  Button: (props: { 'aria-label'?: string, onClick: () => void }) => {
    if (props['aria-label']) clicks.set(props['aria-label'], props.onClick)
    return null
  },
}))

function setup() {
  const actors: TeamActor[] = [
    { id: 1, kind: 'human', displayName: '发起人', teamId: 1, enabled: true },
    { id: 2, kind: 'bot', displayName: '需求主持', teamId: 1, enabled: true },
    { id: 3, kind: 'bot', displayName: '需求评审', teamId: 1, enabled: true },
    { id: 4, kind: 'bot', displayName: '临时专家', teamId: 1, botEngine: 'custom', enabled: true },
  ]
  const summary: CollabMessage = {
    id: 'summary', actorId: 2, type: 'summary', stageIndex: 0, text: '核对退款同步时机。', createdAt: '',
    nodeOutput: { name: '退款规则', body: '@需求评审 是否计入首次失败？', inputs: [], findings: [], decisions: [] },
  }
  const discussion: RoomMessage = { id: 'msg', actorId: 1, seq: 1, kind: 'message', text: '群内意见',
    received: false, createdAt: '2026-12-27T01:00:00Z', mentions: [] }
  const session: CollabSession = {
    id: 'group', name: '退款', requirementId: 1, requirementKey: 'PAY-2', workflowId: 1, creatorActorId: 1,
    status: 'blocked', revision: 1, stageIndex: 0, updatedAt: '', docs: [], comments: [], assets: [],
    workflowSnapshot: { name: '主流程', version: '1', skipped: [], skippedIds: [], targetDigest: '', cloud: false,
      risk: { level: 1, reasons: [], multi: false, policy: {} } },
    stages: [
      { id: 'author', slot: 'custom', title: '需求主持', actorId: 2 },
      { id: 'review', slot: 'custom', title: '规则核对', actorId: 3, inputs: ['author'] },
    ],
    messages: [summary], gate: { id: 'gate', kind: 'question', ownerActorId: 1, reason: '待确认' },
  }
  const room = roomView(localRoom(session, actors, 1), 1)
  room.messages.push(discussion)
  const openConsult = vi.fn<(draft: ConsultDraft) => void>()
  const consult = vi.fn()
  const view = { actors, myActorId: 1, session, room, consult, openConsult } as unknown as View
  function open(label: string, source: 'summary' | 'discussion' = 'summary') {
    clicks.clear()
    const button = source === 'summary'
      ? createElement(MessageTools, { message: summary, suggestions: true })
      : createElement(DiscussionMessage, { message: discussion, highlighted: false })
    renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value: view }, button))
    clicks.get(label)?.()
    expect(openConsult).toHaveBeenCalledOnce()
    expect(consult).not.toHaveBeenCalled()
    return openConsult.mock.calls[0][0]
  }
  const options = (draft: ConsultDraft) => consultOptions(view, draft, consultTargets(view, true))
  const validate = (item: ConsultItem) => validateConsultItem(view, item, consultTargets(view, true))
  return { actors, room, session, summary, discussion, open, options, validate, view }
}

it('引用摘要只预填消费该产物的节点，同一 Bot 的其他节点不截走咨询', () => {
  const { actors, session, summary, open, options, validate } = setup()
  session.stages.splice(1, 0, { id: 'other', slot: 'custom', title: '预审', actorId: 3 })
  const draft = open('引用咨询')
  const initial = options(draft)
  expect(initial.eligible.map(a => a.id)).toEqual([2, 3, 4])
  expect(initial.stages.map(s => s.id)).toEqual(['other', 'review'])
  expect(initial.stage?.id).toBe('review')
  expect(initial.item()).toBeUndefined()
  const item = options({ ...draft, question: '  请核对  ' }).item()!
  expect(item).toMatchObject({ actorId: 3, stageId: 'review', guest: false, referenceId: summary.id,
    quote: summary.text, question: '请核对', state: 'queued' })
  const recipient = validate(item)
  const { opening } = startConsultation(session, 1, actors, { text: '@' + recipient.displayName + ' ' + item.question,
    stageId: item.stageId, referenceId: item.referenceId })
  expect(opening).toMatchObject({ recipients: [2], referenceId: summary.id })
})

it('未指定对象时不猜测，多节点必须明确选择，失效的节点不能回退到另一个', () => {
  const { session, options, validate } = setup()
  const ask = { question: '同步条件' }
  expect(options(ask).item()).toBeUndefined()
  const draft = { ...ask, actorId: 3 }
  const saved = options(draft).item()!
  expect(saved.stageId).toBe('review')
  session.stages.push({ id: 'other', slot: 'custom', title: '复审', actorId: 3 })
  expect(options(draft).item()).toBeUndefined()
  expect(() => validate({ ...saved, stageId: undefined })).toThrow()
  expect(options({ ...draft, stageId: 'other' }).item()?.stageId).toBe('other')
  session.stages.splice(1, 1)
  expect(options(saved).item()).toBeUndefined()
  expect(() => validate(saved)).toThrow()
})

it('引用群消息仅允许临时 Bot，受邀身份撤销后不能把原队列当作群外临时咨询发出', () => {
  const { room, open, options, validate, discussion } = setup()
  room.memberIds.push(4)
  room.invitedIds.push(4)
  const draft = { ...open('引用咨询', 'discussion'), question: '看一下这条' }
  expect(options(draft).eligible.map(a => a.id)).toEqual([4])
  const item = options(draft).item()!
  expect(item).toMatchObject({ guest: true, invited: true, actorId: 4, referenceId: discussion.id, quote: discussion.text })
  expect(validate(item).id).toBe(4)
  expect(options({ ...draft, actorId: 3 }).item()).toBeUndefined()
  expect(options({ ...draft, actorId: 4, stageId: 'review' }).item()).toBeUndefined()
  room.invitedIds = []
  room.memberIds = [1, 2, 3]
  expect(() => validate(item)).toThrow()
})

it('等待他人确认时不将原节点问题重定向给唯一访客，群只读时也无法排队', () => {
  const { session, room, options, validate } = setup()
  const node = options({ actorId: 3, question: '核对' }).item()!
  session.gate!.ownerActorId = 8
  expect(options(node).eligible.map(a => a.id)).toEqual([4])
  expect(options(node).item()).toBeUndefined()
  expect(() => validate(node)).toThrow()
  const guest = options({ question: '独立问题' }).item()!
  expect(guest.actorId).toBe(4)
  room.readOnly = true
  expect(options(guest).eligible).toEqual([])
  expect(() => validate(guest)).toThrow()
})

it('引用原文变更、删除，或群消息不再可见时，领取前会拒绝原记录', () => {
  const { session, summary, room, options, validate } = setup()
  const ask = { question: '复核' }
  const node = options({ ...ask, actorId: 3, referenceId: 'summary' }).item()!
  const guest = options({ ...ask, actorId: 4, referenceId: 'msg' }).item()!
  summary.text = '修改后的意见'
  expect(() => validate(node)).toThrow()
  session.messages = []
  room.messages = []
  for (const stale of [node, guest]) {
    expect(options(stale).item()).toBeUndefined()
    expect(() => validate(stale)).toThrow()
  }
})

it('咨询对象被改名、停用或切换身份时，旧队列不可直接领取', () => {
  const { actors, options, validate } = setup()
  const item = options({ actorId: 3, question: '核对' }).item()!
  expect(() => validate({ ...item, guest: true })).toThrow()
  actors[2].displayName = '复审'
  expect(() => validate(item)).toThrow()
  actors[2].enabled = false
  expect(options(item).item()).toBeUndefined()
  expect(() => validate(item)).toThrow()
})

it('审阅建议只接受源节点点名的 Bot，关闭建议后草稿不再可提交', () => {
  const { open, options } = setup()
  const suggested = open('审阅咨询建议')
  expect(options(suggested).item()).toMatchObject({ actorId: 3, stageId: 'review', question: '是否计入首次失败？' })
  expect(options({ ...suggested, actorId: 2 }).item()).toBeUndefined()
  vi.mocked(allowsSuggestions).mockReturnValueOnce(false)
  expect(options(suggested).item()).toBeUndefined()
})

it('发送和排队校验同样的长度边界，拒绝空白或超过 8000 字的提问', () => {
  const { options, validate } = setup()
  const item = options({ actorId: 3, question: '问'.repeat(8000) }).item()!
  expect(validate(item).id).toBe(3)
  for (const question of ['', ' \n\t ', item.question + '题']) {
    const invalid = { ...item, question }
    expect(options(invalid).ready).toBe(false)
    expect(options(invalid).item()).toBeUndefined()
    expect(() => validate(invalid)).toThrow()
  }
})

it('文档卡片和未核对项只引用选中内容，临时 Bot 不接收整条总结', () => {
  const { session, summary, options, validate } = setup()
  summary.docId = 'doc'
  session.docs.push({ id: 'doc', kind: 'plan', version: 2, title: '退款规则', summary: '核对超时',
    markdown: '未选中正文', actorId: 2, createdAt: '' })
  summary.unverifiedItems = ['第一项', '第二项']
  const ask = { actorId: 4, question: '检查看看', referenceId: summary.id }
  const document = options({ ...ask, part: { kind: 'document', docId: 'doc' } }).item()!
  expect(document.quote).toBe('退款规则 v2\n核对超时')
  expect(guestPrompt(validate(document), document)).not.toContain('未选中正文')
  const part = { kind: 'unchecked', index: 1 } as const
  const item = options({ ...ask, part }).item()!
  expect(item).toMatchObject({ part, quote: '第二项' })
  const prompt = guestPrompt(validate(item), item)
  expect(prompt).toContain('第二项')
  expect(prompt).not.toContain('第一项')
  expect(prompt).not.toContain(summary.text)
  expect(() => validate({ ...item, quote: summary.text })).toThrow()
  expect(() => validate({ ...item, part: undefined })).toThrow()
  expect(() => validate({ ...item, referenceId: 'msg' })).toThrow()
  summary.unverifiedItems[1] = '已变更'
  expect(options(item).item()).toBeUndefined()
  expect(() => validate(item)).toThrow()
  session.docs = []
  expect(() => validate(document)).toThrow()
})

it('无来源、错误文档或越界的引用不回退到整条消息', () => {
  const { options, summary } = setup()
  summary.unverifiedItems = ['待核对']
  const ask = { actorId: 3, question: '检查看看', referenceId: summary.id }
  for (const draft of [
    { ...ask, part: { kind: 'document', docId: 'different' } },
    { ...ask, part: { kind: 'unchecked', index: -1 } },
    { ...ask, part: { kind: 'unchecked', index: 1 } },
    { ...ask, referenceId: undefined, part: { kind: 'unchecked', index: 0 } },
    { ...ask, referenceId: 'msg', part: { kind: 'unchecked', index: 0 } },
  ] as const) {
    const result = options(draft)
    expect(result.invalidReference).toBe(true)
    expect(result.ready).toBe(false)
    expect(result.item()).toBeUndefined()
  }
})

it('二次复制、引用和咨询取回复正文，保留普通 Markdown 引文', () => {
  const { session, summary, discussion, view, options } = setup()
  summary.unverifiedItems = ['原文']
  const body = '> 我的引文\n我的答复'
  discussion.replyTo = summary.id
  discussion.text = discussionReply(session, summary.id, { kind: 'unchecked', index: 0 }, body)
  const render = (child: React.ReactElement) => renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value: view }, child))
  const quote = render(createElement(Quote, { id: discussion.id }))
  expect(quote).toContain('&gt; 我的引文\n我的答复')
  expect(quote).not.toContain('原文')
  render(createElement(DiscussionMessage, { message: discussion, highlighted: false }))
  clicks.get('复制消息')?.()
  expect(copyToClipboard).toHaveBeenCalledWith(body)
  const next = options({ actorId: 4, referenceId: discussion.id, question: '复核' }).item()!
  expect(next.quote).toBe(body)
  expect(guestPrompt(view.actors[3], next)).not.toContain('原文')
  discussion.text = body
  expect(options(next).quote).toBe(body)
})

it('编排咨询校验拼接后的完整长度，临时咨询仍只校验问题长度', () => {
  const { options, summary, actors } = setup()
  const quote = '未核对内容'
  summary.unverifiedItems = [quote]
  const part = { kind: 'unchecked', index: 0 } as const
  const size = consultationText(actors[2].displayName, '', part, quote).length
  const draft = { actorId: 3, referenceId: summary.id, part, question: '问'.repeat(8000 - size) }
  expect(options(draft).ready).toBe(true)
  expect(options({ ...draft, question: draft.question + '问' }).tooLong).toBe(true)
  expect(options({ ...draft, actorId: 4, question: '问'.repeat(8000) }).ready).toBe(true)
})
