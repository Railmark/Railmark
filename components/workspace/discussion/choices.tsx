import { Check, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import { t } from '@/lib/i18n'
import type { Draft } from './drafts'
import type { Thread } from './use-discussion'
import styles from './discussion.module.scss'

type Choice = { id: string; context: string; body: string }

function Choices<T extends Choice>({ title, choices, selected, choose }: {
  title: string
  choices: T[]
  selected?: string
  choose: (item: T) => void
}) {
  const [open, setOpen] = useState(false)
  return <Popover open={open} onOpenChange={setOpen}>
    <Button type="button" variant="ghost" size="xs" className="px-1 text-accent-soft-foreground">
      {title} · {choices.length}<ChevronDown aria-hidden />
    </Button>
    <PopoverContent align="start" viewportClassName={styles.choices}>
      <PopoverTitle className="px-2 py-1 text-xs">{title}</PopoverTitle>
      {choices.map(item => <button type="button" key={item.id} aria-current={item.id === selected}
        onClick={() => { setOpen(false); choose(item) }}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-muted">{item.context}</span>
          <span className="line-clamp-2">{item.body}</span>
        </span>
        {item.id === selected && <Check className="size-4 shrink-0" aria-hidden />}
      </button>)}
    </PopoverContent>
  </Popover>
}

export function PassageChoices({ thread, id }: { thread: Thread; id: string }) {
  if (thread.active !== id || thread.passageIds.length < 2 || !thread.passageIds.includes(id)) return null
  const choices = thread.rows.filter(row => thread.passageIds.includes(row.id)).map(row => ({
    id: row.id, context: row.authorName + (row.resolvedAt ? ' · ' + t('已解决') : ''), body: row.body,
  }))
  return choices.length > 1 ? <Choices title={t('同段讨论')} choices={choices} selected={id}
    choose={item => thread.jump(item.id)} /> : null
}

export function DraftChoices({ thread, current, others }: { thread: Thread; current: Draft; others: Draft[] }) {
  if (!others.length) return current.body ? <span>{t('本页草稿')}</span> : null
  const drafts = current.body ? [current, ...others] : others
  const choices = drafts.map(draft => {
    const parent = draft.replyTo && thread.rows.find(row => row.id === draft.replyTo)
    const context = draft.replyTo
      ? t('回复') + ' · ' + (parent ? parent.authorName + ' · ' + parent.body : t('正在核对原评论'))
      : draft.anchor?.map(p => p.text).join(' ') || t('无引用评论')
    return { ...draft, context }
  })
  return <Choices title={t('本页草稿')} choices={choices} selected={current.id} choose={item => thread.resume(item)} />
}
