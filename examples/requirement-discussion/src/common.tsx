import { ReactNode, useState } from 'react'
import {
  ChevronDown,
  Search,
  CalendarDays,
  SignalHigh,
  SignalMedium,
  CircleDot,
  CircleDashed,
  Circle,
  ArrowUpDown,
  History,
  SlidersHorizontal,
  GitBranch,
} from 'lucide-react'
import { Avatar } from '@heroui/react/avatar'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../../../components/ui/dialog'
import { issues, stages, user, label, at, type Item, type Store, type Entry, type Decision } from './model'

export function Face({ id, sm = false }: { id: number; sm?: boolean }) {
  const p = user(id)
  return (
    <Avatar aria-hidden className={'face ' + p.color + (sm ? ' mini' : '')}>
      <Avatar.Fallback>{p.name[0]}</Avatar.Fallback>
    </Avatar>
  )
}
export function Person({ id, role = false }: { id: number; role?: boolean }) {
  return (
    <span className="person">
      <Face id={id} sm />
      {label(id)}
      {role && <small>{user(id).role}</small>}
    </span>
  )
}
export function Body({ entry }: { entry: Entry }) {
  return (
    <span className="copy">
      {entry.body.split(/(@[^\s@]+ #\d+)/g).map((v, i) =>
        entry.mentions.some((id) => v === at(id)) ? (
          <b key={i} className="mention">
            {v}
          </b>
        ) : (
          v
        ),
      )}
    </span>
  )
}
export function Modal({
  title,
  close,
  children,
  foot,
  kind = '',
}: {
  title: string
  close: () => void
  children: ReactNode
  foot?: ReactNode
  kind?: string
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent scroll="inside" className={'sheet ' + kind}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody>{children}</DialogBody>
        {foot && <DialogFooter>{foot}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}
export function State({ item }: { item: Item }) {
  const Icon = [CircleDot, Circle, CircleDashed][item.state]
  return (
    <span className={'state st' + item.state}>
      <Icon size={14} />
      {stages[item.state]}
    </span>
  )
}
export function Queue({ s, select }: { s: Store; select: (id: number) => void }) {
  const [query, filter] = useState(''),
    [reverse, flip] = useState(false)
  const matched = issues.filter((i) =>
    ('RM-' + i.id + i.title + i.line + label(i.dev)).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <div className="queue">
      <div className="row queue-title">
        <b>版本需求</b>
        <small>{matched.length}</small>
        <button className="icon push" aria-label="组内倒序" aria-pressed={reverse} onClick={() => flip(!reverse)}>
          <ArrowUpDown size={15} />
        </button>
      </div>
      <label className="queue-filter">
        <Search size={15} />
        <input
          aria-label="搜索需求"
          type="search"
          placeholder="搜索需求或编号"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      {!matched.length && <p className="empty">没有匹配的需求</p>}
      {stages.map((_, k) => {
        const rows = matched.filter((r) => r.state === k)
        if (!rows.length) return null
        return (
          <details key={k} className="group" open>
            <summary className="row">
              <State item={rows[0]} />
              <small>{rows.length}</small>
              <ChevronDown className="push" size={14} />
            </summary>
            {(reverse ? rows.reverse() : rows).map((i) => {
              const unread = s.notes.some((n) => n.to === s.who && n.item === i.id && !n.read)
              const L = i.high ? SignalHigh : SignalMedium
              return (
                <button
                  key={i.id}
                  className="issue"
                  onClick={() => select(i.id)}
                  aria-current={s.item === i.id ? 'page' : undefined}
                >
                  <span className="row">
                    <L className={i.high ? 'orange-ink' : ''} size={16} />
                    RM-{i.id}
                    {unread && <i className="new" aria-label="未读" />}
                    <span className="push row">
                      {i.date && <CalendarDays size={12} />}
                      {i.date || '未定日期'}
                    </span>
                  </span>
                  <strong>{i.title}</strong>
                  <span className="row">
                    <i className={'line line' + i.id} />
                    {i.line}
                    <span className="push">{label(i.dev)}</span>
                  </span>
                </button>
              )
            })}
          </details>
        )
      })}
    </div>
  )
}
export function Properties({ item, rounds, view }: { item: Item; rounds: Decision[]; view: (r: Decision) => void }) {
  const records = rounds
    .flatMap((r) => [
      { text: '提交确认', time: r.sent, who: item.dev, r },
      ...(r.state === 'returned'
        ? [{ text: '退回补充', time: r.rev === 1 ? '09:12' : r.rev === 2 ? '09:48' : r.sent, who: item.pm, r }]
        : []),
      ...(r.draftTime ? [{ text: '暂存结论', time: r.draftTime, who: item.pm, r }] : []),
      ...(r.signed ? [{ text: '最终确认', time: r.signed, who: item.pm, r }] : []),
      ...(r.received ? [{ text: '继续研发', time: r.received, who: item.dev, r }] : []),
    ])
    .reverse()
  return (
    <div className="props">
      <h2>
        <SlidersHorizontal size={15} />
        属性
      </h2>
      <dl>
        <dt>状态</dt>
        <dd>
          <State item={item} />
        </dd>
        <dt>优先级</dt>
        <dd>
          {item.high ? <SignalHigh size={17} className="orange-ink" /> : <SignalMedium size={17} />}{' '}
          {item.high ? '高' : '中'}
        </dd>
        <dt>归属小队</dt>
        <dd>{user(item.dev).team}</dd>
        <dt>负责人</dt>
        <dd>
          <Person id={item.dev} />
        </dd>
        <dt>产品确认人</dt>
        <dd>
          <Person id={item.pm} />
        </dd>
        <dt>研发接收人</dt>
        <dd>
          <Person id={item.dev} />
        </dd>
        <dt>版本</dt>
        <dd>V1.9 · 交易提效</dd>
        <dt>计划日</dt>
        <dd>
          <CalendarDays size={14} />
          {item.date ? '2027-' + item.date : '未定日期'}
        </dd>
        <dt>业务线</dt>
        <dd>
          <i className={'line line' + item.id} />
          {item.line}
        </dd>
      </dl>
      <details className="activity" open>
        <summary className="row">
          <History size={16} />
          交接记录 <small>{records.length}</small>
          <ChevronDown className="push" size={14} />
        </summary>
        {records.length ? (
          records.map((e, i) => (
            <button className="event" key={i} onClick={() => view(e.r)}>
              <span className="row">
                <i className={'event-dot ' + (e.text === '最终确认' ? 'success' : '')} />
                <b>{e.text}</b>
                <small className="push">{e.time}</small>
              </span>
              <small>
                {user(e.who).role} · {label(e.who)} · 第 {e.r.rev} 版
              </small>
            </button>
          ))
        ) : (
          <p className="empty">暂无交接记录</p>
        )}
      </details>
      <details className="activity">
        <summary className="row">
          <GitBranch size={15} />
          工作日志
          <ChevronDown className="push" size={14} />
        </summary>
        <p className="log">
          {item.id === 248 ? '09:15　客服反馈集中在银行通道超时。已拆分重试入口和服务端去重任务。' : '暂无工作日志'}
        </p>
      </details>
    </div>
  )
}
