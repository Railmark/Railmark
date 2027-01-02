'use client'

import { ListBox } from '@heroui/react/list-box'
import { ArrowLeft, Check, ChevronDown, ChevronUp, List } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { PickerSearchField } from '@/components/ui/picker-search-field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { renderScrollViewport } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { StateGlyph } from '../shared/status'

export function PoolQuickSwitcher({
  rows,
  current,
  hideBack = false,
  onBackToList,
  onRead,
}: {
  rows: Requirement[]
  current: Requirement
  hideBack?: boolean
  onBackToList?: () => void
  onRead: (item: Requirement) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const index = rows.findIndex(r => r.id === current.id)
  const prev = index > 0 ? rows[index - 1] : undefined
  const next = index >= 0 && index < rows.length - 1 ? rows[index + 1] : undefined

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase()
    if (!kw) return rows
    return rows.filter(r => r.key.toLowerCase().includes(kw) || r.title.toLowerCase().includes(kw))
  }, [rows, query])

  return (
    <div className="flex shrink-0 items-center gap-1">
      {!hideBack && onBackToList && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="shrink-0 rounded-full"
          onClick={onBackToList}
        >
          <ArrowLeft aria-hidden />
          <span>{t('返回需求池')}</span>
        </Button>
      )}

      <Popover open={open} onOpenChange={val => { setOpen(val); if (!val) setQuery('') }}>
        <PopoverTrigger>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="shrink-0 gap-1.5 rounded-full tabular-nums"
            aria-label={t('快速切题')}
          >
            <List size={13} aria-hidden />
            <span>{t('快速切题')}</span>
            <span className="font-mono text-[11px] text-muted">
              {index >= 0 ? index + 1 : 1}/{rows.length}
            </span>
            <ChevronDown size={12} aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 overflow-hidden p-0">
          <div className="border-b border-separator px-2.5 py-2">
            <PickerSearchField
              label={t('搜索切换需求')}
              placeholder={t('搜索编号或标题')}
              value={query}
              onChange={e => setQuery(e.target.value)}
              bare
              autoFocus
            />
          </div>
          <ListBox
            render={renderScrollViewport}
            aria-label={t('快速切题')}
            selectionMode="none"
            className="workspace-list max-h-64 p-1.5"
            renderEmptyState={() => <p className="py-6 text-center text-xs text-muted">{t('暂无匹配结果')}</p>}
            onAction={key => {
              const chosen = rows.find(r => String(r.id) === String(key))
              if (chosen) {
                setOpen(false)
                setQuery('')
                onRead(chosen)
              }
            }}
          >
            {filtered.map(r => (
              <ListBox.Item key={String(r.id)} id={String(r.id)} textValue={`${r.key} ${r.title}`}>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <StateGlyph state={r.state} />
                  <span className="shrink-0 font-mono text-[11px] text-muted">{r.key}</span>
                  <span className="min-w-0 flex-1 truncate text-xs">{r.title}</span>
                </span>
                {r.id === current.id && <Check aria-hidden className="size-3.5 shrink-0 text-accent" />}
              </ListBox.Item>
            ))}
          </ListBox>
        </PopoverContent>
      </Popover>

      <div className="flex items-center gap-0.5">
        <Tip content={t('上一条')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="rounded-full"
            aria-label={t('上一条')}
            disabled={!prev}
            onClick={() => prev && onRead(prev)}
          >
            <ChevronUp size={14} aria-hidden />
          </Button>
        </Tip>
        <Tip content={t('下一条')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="rounded-full"
            aria-label={t('下一条')}
            disabled={!next}
            onClick={() => next && onRead(next)}
          >
            <ChevronDown size={14} aria-hidden />
          </Button>
        </Tip>
      </div>
    </div>
  )
}
