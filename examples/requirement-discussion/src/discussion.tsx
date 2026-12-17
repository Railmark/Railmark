import { useState } from 'react'
import { ArrowUpRight, FileCheck2, MessageCircle, MessagesSquare, Reply, Check, ArrowUp } from 'lucide-react'
import { Face, Body } from './common'
import { label, user, type Store, type Entry, type Decision, type Item } from './model'

export function Thread({
  entries,
  who,
  item,
  rounds,
  notes,
  reply,
  convert,
  read,
  view,
  jump,
  composer,
  goTop,
}: {
  entries: Entry[]
  who: number
  item: Item
  rounds: Decision[]
  notes: Store['notes']
  reply: (e: Entry) => void
  convert: (e: Entry) => void
  read: (id?: number) => void
  view: (r: Decision) => void
  jump: (id: number) => void
  composer: () => void
  goTop: () => void
}) {
  const [filter, setFilter] = useState(false)
  const unread = notes.filter((n) => !n.read && n.entry).map((n) => n.entry)
  const hits = (e: Entry) => e.mentions.includes(who) || entries.find((t) => t.id === e.reply)?.author === who
  const roots = entries.filter((e) => !e.parent && (!filter || hits(e) || entries.some((r) => r.parent === e.id && hits(r))))
  const open = rounds.find((r) => r.state === 'pending' || r.state === 'signed')
  const row = (e: Entry) => {
    const linked = rounds.findLast((r) => r.sources.includes(e.id))
    const ref = entries.find((r) => r.id === e.reply)
    const isNew = unread.includes(e.id)
    return (
      <article
        className={'message' + (e.parent ? ' nested' : '') + (isNew ? ' unread' : '')}
        key={e.id}
        tabIndex={-1}
        id={'entry-' + e.id}
      >
        <Face id={e.author} />
        <div className="msg-body">
          <div className="row meta">
            <b>{label(e.author)}</b>
            <small>{user(e.author).role}</small>
            <time>{e.time}</time>
            {isNew && (
              <button className="new-tag" type="button" onClick={() => read(e.id)} title="标为已读">
                <i className="new" />
                未读
              </button>
            )}
          </div>
          <p>
            {ref && ref.id !== e.parent && (
              <button className="inline-ref" onClick={() => jump(ref.id)}>
                回复 {label(ref.author)}　
              </button>
            )}
            <Body entry={e} />
          </p>
          <div className="row msg-actions">
            <button onClick={() => reply(e)}>
              <Reply size={14} />
              回复
            </button>
            {linked ? (
              <button className={linked.signed ? 'positive' : 'hot'} onClick={() => view(linked)}>
                <FileCheck2 size={14} />
                {linked.signed ? '查看正式结论' : linked.state === 'returned' ? '查看退回记录' : '查看待确认事项'}
                <ArrowUpRight size={13} />
              </button>
            ) : who === item.dev && !open ? (
              <button className="convert" onClick={() => convert(e)}>
                <FileCheck2 size={14} />
                转为待确认事项
              </button>
            ) : null}
          </div>
        </div>
      </article>
    )
  }
  return (
    <section className="talk" id="discussion" tabIndex={-1} aria-label="需求讨论">
      <div className="row talk-head">
        <h2>
          <MessagesSquare size={17} />
          讨论 <small>{entries.length}</small>
        </h2>
        <button className="text-link push" onClick={goTop}>
          <ArrowUp size={14} />
          回到需求
        </button>
      </div>
      <div className="row filters">
        <button aria-pressed={!filter} onClick={() => setFilter(false)}>
          全部
        </button>
        <button aria-pressed={filter} onClick={() => setFilter(true)}>
          与我相关
        </button>
        {unread.length > 0 && (
          <button className="push mark-read" onClick={() => read()}>
            <Check size={14} />
            全部标为已读
          </button>
        )}
      </div>
      {!roots.length && (
        <div className="empty-threads">
          <MessageCircle size={26} />
          <b>{filter ? '暂时没有提及或回复你的评论' : '还没有人参与讨论'}</b>
          <button className="hot" onClick={() => (filter ? setFilter(false) : composer())}>
            {filter ? '查看全部讨论' : '发表第一条评论'}
          </button>
        </div>
      )}
      {roots.map((e) => (
        <div className="conversation" key={e.id}>
          {row(e)}
          {entries.filter((x) => x.parent === e.id).map(row)}
        </div>
      ))}
      <button className="start-talk" onClick={composer}>
        <MessageCircle size={15} />
        发起新讨论
      </button>
    </section>
  )
}
