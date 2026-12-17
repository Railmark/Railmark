import { useState, useRef, useLayoutEffect } from 'react'
import {
  createQuestion,
  mark,
  issues,
  start,
  blank,
  key,
  user,
  label,
  msg,
  clock,
  post,
  type Decision,
  type Entry,
  type Draft,
  type Store,
} from './model'

type Panel = 'queue' | 'props' | 'notice' | 'draft' | 'role' | 'more' | 'reset' | 'guide' | null
export function usePreview() {
  const [s, setState] = useState(start),
    [panel, open] = useState<Panel>(null),
    [viewed, viewRev] = useState<number>()
  const [phone, preview] = useState(location.hash === '#phone')
  const [toast, tell] = useState(''),
    timer = useRef(0)
  const [err, fail] = useState(''),
    [simulate, mock] = useState(false),
    [session, sessionOnly] = useState(false)
  const [invoke, focus] = useState(0),
    [filterKey, refresh] = useState(0)
  const [form, setForm] = useState<Decision>()
  const [answers, remember] = useState<Record<string, string>>({})
  const [jumpFrom, setFrom] = useState<number>()
  const [fold, toggle] = useState(false)
  const [full, expand] = useState(false)
  const scroll = useRef<HTMLElement>(null)
  const item = issues.find((i) => i.id === s.item)!,
    person = user(s.who),
    idx = issues.indexOf(item)
  const rounds = s.rounds.filter((d) => d.item === s.item),
    latest = rounds.at(-1),
    current = rounds.find((d) => d.rev === viewed) ?? latest
  const entries = s.entries.filter((e) => e.item === s.item)
  const notes = s.notes.filter((n) => n.to === s.who),
    unread = notes.filter((n) => !n.read)
  const related = notes.filter((n) => n.item === item.id && n.entry)
  const missing = related.filter((n) => !n.read)
  const draftKey = item.id + '/' + s.who,
    draft = s.drafts[draftKey] ?? blank
  const reply = entries.find((e) => e.id === draft.reply)
  const rid = item.id + '/' + latest?.rev
  const response = answers[rid] ?? latest?.answer ?? ''
  function tip(text: string) {
    tell(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => tell(''), 2900)
  }
  function change(fn: (t: Store) => void) {
    const t = structuredClone(s)
    fn(t)
    setState(t)
  }
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', s.dark)
    document.documentElement.dataset.theme = s.dark ? 'dark' : 'light'
    if (s.dark) document.documentElement.dataset.palette = 'linear-dark'
    else delete document.documentElement.dataset.palette
    try {
      localStorage.setItem(key, JSON.stringify(s))
    } catch {
      sessionOnly(true)
    }
  }, [s])
  function go(id: string, highlight = false) {
    window.setTimeout(() => {
      const node = document.getElementById(id),
        main = scroll.current
      if (!node || !main) return
      const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches
      const offset = node.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop
      main.scrollTo({
        top: Math.max(0, offset - (id.startsWith('entry') ? 72 : 12)),
        behavior: reduced ? 'instant' : 'smooth',
      })
      if (highlight) {
        node.focus({ preventScroll: true })
        node.classList.remove('flash')
        requestAnimationFrame(() => node.classList.add('flash'))
      }
    }, 85)
  }
  function top() {
    scroll.current?.scrollTo({ top: 0, behavior: 'instant' })
    setFrom(undefined)
  }
  function view(r: Decision) {
    open(null)
    viewRev(r.rev)
    toggle(false)
    setFrom(undefined)
    go('handoff', true)
  }
  function jump(id: number, source = false) {
    open(null)
    refresh((n) => n + 1)
    change((t) => mark(t, s.who, item.id, id))
    setFrom(source ? current?.rev : undefined)
    go('entry-' + id, true)
  }
  function seeTalk() {
    const id = missing.at(-1)?.entry
    if (id) jump(id)
    else go('discussion')
    if (!entries.length) focus((n) => n + 1)
  }
  function choose(id: number) {
    open(null)
    if (id === item.id) return
    change((t) => {
      t.item = id
    })
    viewRev(undefined)
    toggle(false)
    expand(false)
    fail('')
    top()
  }
  function as(who: number, acting = false) {
    change((t) => {
      t.who = who
      if (acting)
        t.notes.forEach((n) => {
          if (n.item === item.id && n.to === who && n.rev === latest?.rev) n.read = true
        })
    })
    open(null)
    fail('')
    viewRev(undefined)
    toggle(false)
    top()
    tip('演示身份已切换为' + label(who))
  }
  function create(e: Entry, old?: Decision) {
    setForm(createQuestion(item, latest, e, old))
    open('draft')
  }
  function request() {
    if (!form || item.dev !== s.who || latest?.state === 'pending' || latest?.state === 'signed') return
    const d = { ...form, question: form.question.trim(), scope: form.scope.trim(), state: 'pending' as const, sent: clock() }
    change((t) => {
      t.rounds.push(d)
      msg(t, item.pm, item.dev, item.id, '请你确认产品问题', undefined, d.rev)
    })
    setForm(undefined)
    view(d)
    tip('已提交，等待' + label(item.pm) + '确认')
  }
  function decide(kind: 'draft' | 'signed' | 'done' | 'returned', reason?: string) {
    if (!latest) return
    const done = kind === 'done'
    if (done ? s.who !== item.dev || latest.state !== 'signed' : s.who !== item.pm || latest.state !== 'pending') return
    change((t) => {
      const r = t.rounds.find((x) => x.item === item.id && x.rev === latest.rev)!
      if (kind === 'draft') {
        r.answer = response
        r.draftTime = clock()
        return
      }
      if (kind === 'signed') {
        r.answer = response.trim()
        r.signed = clock()
      }
      if (kind === 'returned') {
        r.reason = reason
        r.answer = ''
      }
      if (done) r.received = clock()
      r.state = kind
      if (!done) msg(t, item.dev, item.pm, item.id, reason ? '退回了待确认事项' : '已确认，等待你继续研发', undefined, r.rev)
    })
    if (kind !== 'draft') {
      remember((m) => ({ ...m, [rid]: '' }))
      view(latest)
    }
    tip(
      {
        draft: '结论已暂存，尚未签署',
        signed: '产品已确认，原评论已关联正式结论',
        done: '研发已接收，原签署记录保留',
        returned: '已退回研发补充',
      }[kind],
    )
  }
  function setDraft(d: Draft) {
    fail('')
    change((t) => {
      t.drafts[draftKey] = d
    })
  }
  function startReply(e?: Entry) {
    setDraft({ ...draft, reply: e?.id })
    if (e) go('entry-' + e.id)
    window.setTimeout(() => focus((n) => n + 1), 130)
  }
  function send() {
    const text = draft.body.trim()
    if (!text) return
    if (simulate) {
      mock(false)
      fail('模拟发送失败，内容已保留。')
      return
    }
    const t = structuredClone(s)
    const entry = post(t, draftKey, text, reply, draft.tags)
    if (reply) mark(t, s.who, item.id, reply.id)
    setState(t)
    fail('')
    refresh((k) => k + 1)
    go('entry-' + entry, true)
    tip(reply ? '回复已保存至本地演示' : '评论已保存至本地演示')
  }
  function visit(n: (typeof notes)[number]) {
    open(null)
    viewRev(n.rev)
    toggle(false)
    fail('')
    refresh((k) => k + 1)
    setFrom(undefined)
    change((t) => {
      t.item = n.item
      t.notes.find((x) => x.id === n.id)!.read = true
    })
    if (n.entry) go('entry-' + n.entry, true)
    else go('handoff', true)
  }
  return {
    s,
    setState,
    panel,
    open,
    viewRev,
    phone,
    preview,
    toast,
    simulate,
    mock,
    session,
    err,
    fail,
    invoke,
    filterKey,
    refresh,
    form,
    setForm,
    remember,
    jumpFrom,
    setFrom,
    fold,
    toggle,
    full,
    expand,
    scroll,
    item,
    person,
    idx,
    rounds,
    current,
    entries,
    notes,
    unread,
    related,
    missing,
    draftKey,
    draft,
    reply,
    rid,
    response,
    tip,
    change,
    top,
    view,
    mark,
    jump,
    seeTalk,
    choose,
    as,
    create,
    request,
    decide,
    setDraft,
    startReply,
    send,
    visit,
  }
}
