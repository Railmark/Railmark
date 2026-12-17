export const people = [
  { id: 102, name: '林川', role: '研发', team: '支付小队', color: 'blue' },
  { id: 101, name: '周予安', role: '产品', team: '支付小队', color: 'violet' },
  { id: 103, name: '陈蔚', role: '测试', team: '交易小队', color: 'orange' },
  { id: 104, name: '沈珂', role: '研发', team: '支付小队', color: 'teal' },
  { id: 106, name: '林川', role: '研发', team: '交易小队', color: 'rose' },
]
export const user = (id: number) => people.find((p) => p.id === id)!
export const label = (id: number) => user(id).name + (user(id).name === '林川' ? ' #' + id : '')
export const at = (id: number) => '@' + user(id).name + ' #' + id
export const stages = ['开发中', '待开始', '待规划']
export const issues = [
  {
    id: 248,
    title: '退款失败允许重试',
    line: '支付结算',
    date: '01-11',
    state: 0,
    high: true,
    dev: 102,
    pm: 101,
    summary: '银行通道超时后，允许用户在退款详情中重新发起退款。',
    accept: '仅订单本人可操作，同一笔退款最多成功一次。',
    tasks: ['退款详情增加重试入口', '同一退款单防止重复提交'],
  },
  {
    id: 258,
    title: '跨日退款对账差异明细',
    line: '支付结算',
    date: '01-14',
    state: 0,
    high: true,
    dev: 102,
    pm: 101,
    summary: '交易日与银行入账日不同时，标记暂未对齐的退款。',
    accept: '每笔退款同时显示交易日、入账日与所用时区。',
    tasks: ['补充银行入账日'],
  },
  {
    id: 259,
    title: '结算单按门店拆分导出',
    line: '商家平台',
    date: '01-18',
    state: 1,
    high: true,
    dev: 104,
    pm: 101,
    summary: '商家按门店分别导出结算单，便于分账。',
    accept: '每家门店只显示该门店交易，金额与总单一致。',
    tasks: [],
  },
  {
    id: 260,
    title: '拆单后合并发货通知',
    line: '核心交易',
    date: '01-19',
    state: 1,
    high: false,
    dev: 106,
    pm: 101,
    summary: '同一订单拆成多个包裹时合并发货提醒。',
    accept: '通知能展开全部包裹的物流单号。',
    tasks: [],
  },
  {
    id: 261,
    title: '失效优惠券自动退回',
    line: '会员增长',
    date: '',
    state: 2,
    high: false,
    dev: 104,
    pm: 101,
    summary: '订单取消后，处理结算时抵扣的优惠券。',
    accept: '退回记录能关联原订单，不重复返还。',
    tasks: [],
  },
]
export type Item = (typeof issues)[number]
export type Entry = {
  id: number
  item: number
  author: number
  body: string
  time: string
  parent?: number
  reply?: number
  mentions: number[]
}
export type Decision = {
  item: number
  rev: number
  sources: number[]
  questionRevision?: number
  question: string
  scope: string
  idea: string
  answer: string
  state: 'returned' | 'pending' | 'signed' | 'done'
  sent: string
  signed?: string
  received?: string
  reason?: string
  draftTime?: string
}
export type Note = {
  item: number
  to: number
  from: number
  entry?: number
  rev?: number
  time: string
  msg: string
  read: boolean
  id: number
}
export type Draft = { body: string; reply?: number; tags: number[] }
export type Store = {
  item: number
  who: number
  dark: boolean
  seq: number
  entries: Entry[]
  rounds: Decision[]
  notes: Note[]
  drafts: Record<string, Draft>
}
export function initial(): Store {
  const base = { item: 248, scope: '国内零售订单', answer: '', question: '退款失败后，用户最多可以手动重试几次？' }
  return {
    item: 248,
    who: 102,
    dark: false,
    seq: 20,
    drafts: {},
    entries: [
      {
        id: 1,
        item: 248,
        author: 103,
        body: '跨境订单也能重试 3 次吗？海外通道可能延迟回执，直接重试有重复退款的风险。',
        time: '10:26',
        mentions: [],
      },
      {
        id: 2,
        item: 248,
        author: 101,
        body: '@林川 #102 先保留国内规则。跨境订单建议转人工核实，等渠道确认后再开放手动重试。',
        time: '10:34',
        parent: 1,
        reply: 1,
        mentions: [102],
      },
      {
        id: 3,
        item: 248,
        author: 104,
        body: '用户连续点击时，服务端要按退款单去重。移动端可以复用同一个请求标识吗？',
        time: '10:39',
        mentions: [],
      },
      {
        id: 4,
        item: 248,
        author: 102,
        body: '可以，重试期间复用原退款单号，按钮显示处理中。',
        time: '10:46',
        parent: 3,
        reply: 3,
        mentions: [],
      },
      { id: 5, item: 258, author: 101, body: '对账单默认以哪一侧的时区为准？', time: '09:58', mentions: [] },
    ],
    rounds: [
      {
        ...base,
        rev: 1,
        state: 'returned',
        sources: [],
        sent: '09:00',
        reason: '请区分用户主动重试与系统自动补偿。',
        idea: '最多重试三次。',
      },
      {
        ...base,
        rev: 2,
        state: 'returned',
        sources: [],
        sent: '09:24',
        reason: '请明确超过次数上限后如何处理。',
        idea: '只统计主动重试。',
      },
      {
        ...base,
        rev: 3,
        state: 'done',
        sources: [],
        sent: '10:00',
        signed: '10:12',
        received: '10:20',
        idea: '只统计用户手动操作。',
        answer: '每笔最多手动重试 3 次，超限后转人工处理。',
      },
    ],
    notes: [{ id: 7, item: 248, to: 102, from: 101, entry: 2, time: '10:34', msg: '在讨论中提到了你', read: false }],
  }
}
export const clock = () => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
export const key = 'railmark.concept.discussion.demo.1217-v1'
export function start() {
  try {
    const saved = localStorage.getItem(key)
    if (saved) return JSON.parse(saved) as Store
  } catch {}
  return initial()
}
export const blank: Draft = { body: '', tags: [] }
export const status = { returned: '已退回', pending: '待确认', signed: '已确认', done: '已确认' }
export function msg(s: Store, to: number, from: number, item: number, body: string, entry?: number, rev?: number) {
  if (to !== from) s.notes.unshift({ id: ++s.seq, item, from, to, msg: body, time: clock(), read: false, entry, rev })
}
export function post(s: Store, key: string, body: string, ref: Entry | undefined, tags: number[]) {
  const { item, who } = s
  const mentions = [...new Set(tags.filter((id) => body.includes(at(id))))]
  const e = { id: ++s.seq, item, author: who, body, mentions, reply: ref?.id, parent: ref?.parent || ref?.id, time: clock() }
  s.entries.push(e)
  for (const to of new Set([...mentions, ...(ref ? [ref.author] : [])]))
    msg(s, to, who, item, ref?.author === to ? '回复了你的评论' : '在讨论中提到了你', e.id)
  delete s.drafts[key]
  return e.id
}

// Prefill the cross-border follow-up for the demo conversation only.
export function createQuestion(item: Item, latest: Decision | undefined, entry: Entry, previous?: Decision): Decision {
  if (previous)
    return {
      ...previous,
      questionRevision: (previous.questionRevision || 1) + 1,
      rev: previous.rev + 1,
      answer: '',
      reason: undefined,
      draftTime: undefined,
    }
  const example = item.id === 248 && (entry.id === 1 || entry.id === 2)
  return {
    item: item.id,
    rev: (latest?.rev || 0) + 1,
    state: 'pending',
    sent: '',
    answer: '',
    scope: example ? '跨境订单' : item.line,
    question: example ? '跨境订单退款失败后，是否开放手动重试？' : entry.body,
    idea: example ? '跨境订单暂不开放手动重试，退款失败后转人工核实。' : '',
    sources: example ? [entry.id, entry.id === 1 ? 2 : 1] : [entry.id],
  }
}

export function mark(t: Store, who: number, itemId: number, id?: number) {
  t.notes.forEach((n) => {
    if (n.item === itemId && n.to === who && n.entry && (id === undefined || n.entry === id)) n.read = true
  })
}
