import { ScrollArea } from '@/components/ui/scroll-area'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { useReview } from './review-context'
import { applyGit } from '@/lib/git-operations'
import { ArchiveRestore, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { GitOps, type GitStashEntry } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { OverflowTip } from '@/components/ui/tip'

export function GitStashPopover({ directoryId, stashCount, disabled, onSuccess, onError, onMutated }: {
  directoryId: number
  stashCount: number
  disabled: boolean
  onSuccess: (notice: string) => void
  onError: (message: string) => void
  onMutated: () => void
}) {
  const review=useReview()
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<GitStashEntry[]>()
  const [loadError, setLoadError] = useState('')
  const [popping, setPopping] = useState('')

  useEffect(() => {
    if (!open) return
    let active = true
    setLoadError('')
    GitOps.listStashes(directoryId).then(items => {
      if (active) setEntries(items)
    }).catch(problem => {
      if (active) setLoadError(readableError(problem))
    })
    return () => { active = false }
  }, [open, directoryId, stashCount])

  async function restore(entry: GitStashEntry): Promise<void> {
    if (popping || disabled) return
    setPopping(entry.ref)
    onError('')
    try {
      await applyGit(review,'pop',entry.ref)
      setOpen(false)
      onSuccess(t('已恢复储藏 {0}', entry.ref))
      onMutated()
    } catch (problem) {
      const msg = readableError(problem)
      setLoadError(msg)
      onError(msg)
      onMutated()
    } finally {
      setPopping('')
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="ghost" disabled={disabled}>
          <ArchiveRestore aria-hidden="true" />
          {t('储藏记录')} <span className="tabular-nums">({stashCount})</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-80 max-w-[calc(100vw-1.5rem)]">
        <div className="space-y-2 text-xs">
          <PopoverTitle className="text-xs font-medium">{t('工作区储藏列表')}</PopoverTitle>
          <ErrorLine message={loadError} />
          {!entries && !loadError && (
            <ContentSkeleton rows={3} label={t('正在读取储藏记录…')} />
          )}
          {entries && entries.length === 0 && (
            <p className="py-1 text-muted-foreground">{t('当前没有储藏记录')}</p>
          )}
          {entries && entries.length > 0 && (
            <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-56' }}>
              <ul className="divide-y divide-border/70">
                {entries.map(entry => (
                  <li key={entry.ref} className="flex items-start justify-between gap-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <OverflowTip as="p" className="truncate font-medium wrap-anywhere">{entry.message}</OverflowTip>
                      <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
                        <code className="font-mono">{entry.ref}</code>
                        {entry.date && <time dateTime={entry.date}>{displayDate(entry.date, 'time')}</time>}
                      </p>
                    </div>
                    <Button type="button" size="xs" variant="outline" disabled={Boolean(popping)}
                      onClick={() => void restore(entry)}>
                      {popping === entry.ref ? <Spinner aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
                      {t('恢复')}
                    </Button>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
