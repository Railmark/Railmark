import { useState } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { searchResults, stageOf, type Search as Query } from '@/lib/collab/message-search'
import { pendingInstructions } from '@/lib/collab/turn-queue'
import { pendingAdvice } from '@/lib/collab/bot-advice'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { t } from '@/lib/i18n'
import { actorName, useSession } from './context'
import { timeline } from './room-messages'

export function MessageSearch() {
  const view = useSession()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState<Query>({})
  const messages = timeline(view.session.messages, view.room?.messages ?? [])
  const hideActiveSheet = !!(view.staleQuestions || pendingInstructions(view.session) || pendingAdvice(view.session))
  const rows = open ? searchResults(view.session, messages, query, hideActiveSheet) : []
  const members = [...new Set(messages.map(m => m.actorId))]
  const update = (key: keyof Query, value: string) => setQuery({ ...query, [key]: value === 'all' ? '' : value })
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger>
      <Button size="icon-sm" variant="ghost" aria-label={t('搜索群消息')}><Search /></Button>
    </PopoverTrigger>
    <PopoverContent align="end" viewportClassName="max-h-[65dvh]" className="w-[min(22rem,90vw)]">
      <PopoverTitle>{t('搜索群消息')}</PopoverTitle>
      <Input type="search" autoFocus aria-label={t('搜索消息正文')} placeholder={t('搜索消息正文')}
        value={query.keyword ?? ''} onChange={event => setQuery({ ...query, keyword: event.target.value })} />
      <div className="my-2 grid grid-cols-2 gap-2">
        <OptionSelect aria-label={t('发送人')} value={query.actor || 'all'} onChange={value => update('actor', value)}
          options={[{ label: t('全部成员'), value: 'all' }, ...members.map(id => ({ label: actorName(view, id) + ' #' + id, value: String(id) }))]} />
        <OptionSelect aria-label={t('节点')} value={query.stage || 'all'} onChange={value => update('stage', value)}
          options={[{ label: t('全部节点'), value: 'all' }, ...view.session.stages.map((stage, i) => ({ label: stage.title, value: String(i) }))]} />
        <label className="grid min-w-0 gap-1 text-xs">{t('开始日期')}
          <Input type="date" value={query.from ?? ''} onChange={event => update('from', event.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1 text-xs">{t('结束日期')}
          <Input type="date" value={query.until ?? ''} onChange={event => update('until', event.target.value)} />
        </label>
      </div>
      {Object.values(query).some(Boolean) && !rows.length && <p className="text-xs text-muted">{t('未找到匹配项')}</p>}
      {rows.map(({ message, preview }) => {
        const name = actorName(view, message.actorId)
        const stage = stageOf(view.session, message)?.title
        return <button type="button" key={message.id}
          className="block w-full rounded-lg p-2 text-start text-xs hover:bg-default" onClick={() => {
            setOpen(false)
            view.select(view.session.id, undefined, message.id)
          }}>
          <strong>{name}</strong>
          <span className="ms-1 text-muted">
            {stage && stage !== name ? stage + ' · ' : ''}{new Date(message.createdAt).toLocaleString()}
          </span>
          <span className="block line-clamp-3 wrap-anywhere">{preview}</span>
        </button>
      })}
    </PopoverContent>
  </Popover>
}
