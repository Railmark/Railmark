import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { GitOps, type GitCommit, type GitHistory } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { OverflowTip } from '@/components/ui/tip'
import { commitGraph } from './git-graph'
import { CompactGraphCells, GraphCells, GraphHeader, graphStyle, type GraphLabels } from './git-graph-row'
import styles from './git-graph.module.scss'

export interface GitCommitGroup {
  title: string
  head?: string
  exclude?: string
  commits?: GitCommit[]
  empty?: string
  error?: string
  more?: boolean
}

export function CommitList({ directoryId, group, selectedHash, graph, compact = false, onSelect }: {
  directoryId: number
  group: GitCommitGroup
  selectedHash?: string
  graph?: GraphLabels
  compact?: boolean
  onSelect: (commit: GitCommit, button: HTMLButtonElement, keyboard: boolean) => void
}) {
  const { title, head, exclude = '', commits, empty = t('暂无提交'), error, more } = group
  const [older, setOlder] = useState<GitHistory>()
  const [pageError, setPageError] = useState('')
  const [loading, setLoading] = useState(false)
  const [activeHash, setActiveHash] = useState('')
  const list = useRef<HTMLUListElement>(null)
  const pageTrigger = useRef<HTMLButtonElement>(null)
  const focusIndex = useRef<number | null>(null)
  const items = useMemo(() => [...(commits ?? []), ...(older?.commits ?? [])], [commits, older])
  const canLoad = Boolean(head && (older?.more ?? more))
  const drawGraph = Boolean(graph)
  const layout = useMemo(() => drawGraph ? commitGraph(items, canLoad) : null, [drawGraph, items, canLoad])
  const tabHash = items.some(commit => commit.fullHash === activeHash) ? activeHash : selectedHash ?? items[0]?.fullHash

  useLayoutEffect(() => {
    const index = focusIndex.current
    focusIndex.current = null
    if (index !== null && (document.activeElement === pageTrigger.current || document.activeElement === document.body)) {
      list.current?.querySelectorAll<HTMLButtonElement>('button[data-commit-row]')[index]?.focus()
    }
  }, [older])

  async function loadEarlier(): Promise<void> {
    if (!head || !canLoad || loading) return
    setLoading(true)
    setPageError('')
    try {
      const page = await GitOps.gitHistoryPage(directoryId, head, exclude, items.length)
      if (document.activeElement === pageTrigger.current && page.commits.length) focusIndex.current = items.length
      setOlder({ ...page, commits: [...(older?.commits ?? []), ...page.commits] })
    } catch (error) {
      setPageError(readableError(error))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section aria-label={title} className="group/commits" style={layout && !compact ? graphStyle(layout.width) : undefined}>
      {graph ? (!compact && <GraphHeader />) :
        <OverflowTip as="h3" className="sticky top-0 z-10 truncate border-y border-border/80 bg-default/40 px-3 py-1.5 text-xs font-medium text-foreground/80 group-first/commits:border-t-0">{title}</OverflowTip>}
      {error && <div className="p-2"><ErrorLine message={error} /></div>}
      {!commits ? (
        !error && <ContentSkeleton rows={3} label={t('正在读取分支提交…')} />
      ) : items.length ? (
        <ul ref={list} className={graph ? (compact ? styles.compactList : undefined) : 'divide-y divide-border/70 px-1.5'} onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          if (!(event.target instanceof HTMLElement) || !event.target.matches('button[data-commit-row]')) return
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-commit-row]')]
          const index = buttons.findIndex(button => button === event.target)
          if (index < 0) return
          const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key]
          if (next === undefined) return
          event.preventDefault()
          buttons[next]?.focus()
        }}>
          {layout && graph ? layout.rows.map(row => {
            const commit = row.commit
            const selected = selectedHash === commit.fullHash
            return <li key={commit.fullHash}>
              <button type="button" data-commit-row className={compact ? styles.compactRow : styles.row} aria-pressed={selected}
                tabIndex={tabHash === commit.fullHash ? 0 : -1} onFocus={() => setActiveHash(commit.fullHash)}
                onClick={event => onSelect(commit, event.currentTarget, event.detail === 0)}>
                {compact
                  ? <CompactGraphCells row={row} labels={graph} width={layout.width} selected={selected} />
                  : <GraphCells row={row} labels={graph} width={layout.width} selected={selected} />}
              </button>
            </li>
          }) : items.map(commit => {
            const selected = selectedHash === commit.fullHash
            return (
              <li key={commit.fullHash} className="py-0.5">
                <Button type="button" data-commit-row variant={selected ? 'secondary' : 'ghost'} size="sm"
                  className="h-auto min-h-10 w-full justify-start px-2 py-1 text-start text-sm leading-4"
                  tabIndex={tabHash === commit.fullHash ? 0 : -1} onFocus={() => setActiveHash(commit.fullHash)}
                  aria-pressed={selected} onClick={event => onSelect(commit, event.currentTarget, event.detail === 0)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{commit.subject || t('无提交说明')}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-normal text-muted-foreground">
                      <code className="shrink-0 font-mono">{commit.hash}</code>
                      <span className="min-w-0 flex-1 truncate">{commit.author}</span>
                      <time className="shrink-0" dateTime={commit.date}>{displayDate(commit.date)}</time>
                    </span>
                  </span>
                </Button>
              </li>
            )
          })}
        </ul>
      ) : <p className="p-2.5 text-xs text-muted-foreground">{empty}</p>}
      {pageError && <div className="p-2"><ErrorLine message={pageError} /></div>}
      {canLoad ? (
        <div className="px-2.5 py-1.5">
          <Button ref={pageTrigger} type="button" size="sm" variant="outline" aria-disabled={loading}
            onClick={() => void loadEarlier()}>{loading ? t('正在加载…') : t('加载更早的提交')}</Button>
        </div>
      ) : older && <p role="status" className="px-2.5 py-1.5 text-xs text-muted-foreground">{t('已显示全部')} {items.length} {t('条提交')}</p>}
    </section>
  )
}
