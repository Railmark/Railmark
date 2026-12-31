'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { OptionSelect } from '@/components/ui/option-select'
import { appLocale, t } from '@/lib/i18n'
import { filterInbox } from '@/lib/inbox/model'
import type { InboxItem, InboxSource } from '@/lib/inbox/types'
import { usePersonalMessages } from './provider'

type PersonalMessages = NonNullable<ReturnType<typeof usePersonalMessages>>
const pageSize = 30

export function InboxPage() {
  const inbox = usePersonalMessages()
  if (!inbox) return null
  return <section className="flex h-full min-h-0 flex-col" aria-label={t('收件箱')} aria-busy={inbox.loading}>
    <InboxList key={JSON.stringify([inbox.identity, inbox.filter])} inbox={inbox} />
  </section>
}

function InboxList({ inbox }: { inbox: PersonalMessages }) {
  const { filter, setFilter, items, counts, problems, saving, mark, visit } = inbox
  const [limit, setLimit] = useState(pageSize)
  const [snapshot, setSnapshot] = useState<Set<string>>()
  const viewport = useRef<HTMLDivElement>(null)
  const back = useRef<{ id: string; index: number; top: number } | null>(null)
  const filtered = filterInbox(items, filter.state, filter.source)
  const rows = snapshot ? filtered.filter(row => snapshot.has(row.id)) : filtered
  const unread = filtered.filter(row => row.unread)
  const filteredView = filter.state !== 'all' || filter.source !== 'all'
  const freeze = () => { if (!snapshot) setSnapshot(new Set(filtered.map(item => item.id))) }

  // React Activity preserves this list while the original comment or review is open.
  useLayoutEffect(() => {
    const position = back.current
    const host = viewport.current
    if (!position || !host) return
    const links = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-inbox-item]'))
    const target = links.find(el => el.dataset.inboxItem === position.id) ?? links[Math.min(position.index, links.length - 1)]
    host.scrollTop = position.top
    ;(target ?? host).focus({ preventScroll: true })
    back.current = null
  }, [])

  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-separator px-4 py-3">
      <div role="group" aria-label={t('收件箱状态')} className="flex flex-wrap gap-1">
        {(['all', 'unread', 'pending'] as const).map(state => <Button key={state} size="sm"
          variant={state === filter.state ? 'secondary' : 'ghost'} aria-pressed={state === filter.state}
          onClick={() => setFilter({ ...filter, state })}>
          {state === 'all' ? t('全部') : state === 'unread' ? t('未读 {0}', counts.unread) : t('待我处理 {0}', counts.pending)}
        </Button>)}
      </div>
      <OptionSelect aria-label={t('提醒来源')} className="w-40" value={filter.source}
        onChange={value => setFilter({ ...filter, source: value as InboxSource | 'all' })}
        options={[
          { value: 'all', label: t('全部来源') }, { value: 'mentions', label: t('提及与回复') },
          { value: 'review', label: t('审核与交接') }, { value: 'other', label: t('其他协作') },
        ]} />
      <Button size="sm" variant="ghost" className="ms-auto" disabled={!unread.length || !!saving}
        tooltip={t('仅标记当前筛选中的未读消息')} aria-label={t('全部标为已读（{0}）', unread.length)}
        onClick={() => void mark(unread)}>{t('全部标为已读（{0}）', unread.length)}</Button>
    </div>
    {!!problems.length && <div role="alert" className="px-4 py-2 text-xs text-danger">
      {t('部分消息尚未同步，计数可能不完整')}
      <Button size="xs" variant="ghost" onClick={inbox.retry}>{t('重试')}</Button>
      {problems.map(([source, message]) => <p key={source} className="wrap-anywhere">{source} · {message}</p>)}
    </div>}
    {rows.length < filtered.length && <Button size="sm" variant="secondary" className="mx-auto my-1" onClick={() => {
      setSnapshot(undefined)
      if (viewport.current) viewport.current.scrollTop = 0
    }}>{t('有新消息，点击查看')}</Button>}
    <ScrollArea className="min-h-0 flex-1" viewportProps={{ ref: viewport, tabIndex: -1, onScroll: e => {
      if (e.currentTarget.scrollTop > 60) freeze()
    } }}>
      {inbox.loading && <p role="status" className="p-4 text-sm text-muted">{t('正在同步收件箱…')}</p>}
      {!filtered.length && !inbox.loading && !problems.length && <div className="flex flex-col items-center gap-2 p-8 text-muted">
        <p>{filteredView ? t('没有符合筛选条件的消息') : t('暂无消息')}</p>
        {filteredView && <Button size="sm" variant="secondary" onClick={() => setFilter({ state: 'all', source: 'all' })}>
          {t('清除筛选')}
        </Button>}
      </div>}
      <ul className="divide-y divide-separator px-4">
        {rows.slice(0, limit).map((row, index) => <li key={row.id} className="flex min-w-0 items-center gap-1">
          <button type="button" data-inbox-item={row.id} className="min-w-0 flex-1 rounded-md p-3 text-start hover:bg-default" onClick={() => {
            freeze()
            back.current = { id: row.id, index, top: viewport.current?.scrollTop ?? 0 }
            visit(row)
          }}>
            <InboxRow row={row} />
          </button>
          {row.unread && <Button variant="ghost" size="xs" disabled={!!saving}
            onClick={() => void mark([row])}>{t('标为已读')}</Button>}
        </li>)}
      </ul>
      {rows.length > limit && <Button variant="ghost" className="mx-auto my-3" onClick={() => {
        freeze()
        setLimit(n => n + pageSize)
      }}>{t('加载更早的消息')}</Button>}
    </ScrollArea>
  </>
}

function InboxRow({ row }: { row: InboxItem }) {
  return <>
    <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {row.unread && <b className="text-accent-soft-foreground">{t('未读')}</b>}
      <span className="wrap-anywhere">{row.author} {row.action}</span>
      {row.status && row.status !== row.action && <span className={row.pending ? 'text-warning-soft-foreground' : ''}>{row.status}</span>}
      <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString(appLocale)}</time>
    </span>
    <strong className="mt-1 block truncate text-sm">{row.title}</strong>
    {row.excerpt && <span className="mt-1 line-clamp-2 text-sm wrap-anywhere text-muted">{row.excerpt}</span>}
  </>
}
