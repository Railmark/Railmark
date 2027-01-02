'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollabList } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import { resolveInboxContext } from '@/lib/inbox/context'
import { filterInbox } from '@/lib/inbox/model'
import type { InboxItem, InboxSource } from '@/lib/inbox/types'
import { usePageArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'
import { useRoomData } from '../collab/rooms'
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { ListDetailSplit, SeamlessPaneToggle, useListPane } from '../shared/list-detail-split'
import { useHasWorkspaceHeader } from '../shell/workspace-header-layout'
import { InboxPreview } from './inbox-preview'
import { InboxRow } from './inbox-row'
import { usePersonalMessages } from './provider'
import styles from './inbox.module.scss'

type PersonalMessages = NonNullable<ReturnType<typeof usePersonalMessages>>
const pageSize = 30

export function InboxPage() {
  const inbox = usePersonalMessages()
  if (!inbox) return null
  return (
    <section className={styles.root} aria-label={t('收件箱')} aria-busy={inbox.loading}>
      <InboxList key={inbox.identity} inbox={inbox} />
    </section>
  )
}

function InboxList({ inbox }: { inbox: PersonalMessages }) {
  const { filter, setFilter, items, counts, problems, saving, mark, visit } = inbox
  const archetype = usePageArchetype('myWork')
  const hasHeader = useHasWorkspaceHeader()
  const data = useWorkspace(s => s.data)
  const actors = useTeamStore(s => s.actors)
  const sessions = useCollabList()
  const rooms = useRoomData()?.rooms
  const pane = useListPane('myWork', true)

  const [limit, setLimit] = useState(pageSize)
  const [snapshot, setSnapshot] = useState<Set<string>>()
  const [selectedId, setSelectedId] = useState<string>()
  const [mobileDetail, setMobileDetail] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const back = useRef<{ id: string; index: number; top: number } | null>(null)

  const filtered = useMemo(
    () => filterInbox(items, filter.state, filter.source),
    [items, filter.state, filter.source],
  )
  const rows = useMemo(
    () => (snapshot ? filtered.filter(row => snapshot.has(row.id)) : filtered),
    [filtered, snapshot],
  )
  const visibleRows = useMemo(() => rows.slice(0, limit), [rows, limit])
  const unread = useMemo(() => filtered.filter(row => row.unread), [filtered])
  const filteredView = filter.state !== 'all' || filter.source !== 'all'
  const freeze = useCallback(() => {
    setSnapshot(prev => prev ?? new Set(filtered.map(item => item.id)))
  }, [filtered])

  const contextMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveInboxContext>>()
    for (const row of visibleRows) {
      map.set(row.id, resolveInboxContext(row, { data, actors, sessions, rooms }))
    }
    return map
  }, [visibleRows, data, actors, sessions, rooms])

  const selectedRow = useMemo(
    () => visibleRows.find(row => row.id === selectedId) ?? visibleRows[0],
    [visibleRows, selectedId],
  )
  const selectedContext = selectedRow ? contextMap.get(selectedRow.id) : undefined

  useEffect(() => {
    if (selectedRow && selectedRow.id !== selectedId) setSelectedId(selectedRow.id)
    else if (!selectedRow && selectedId) setSelectedId(undefined)
  }, [selectedRow, selectedId])

  const handleVisit = useCallback((row: InboxItem, index?: number) => {
    freeze()
    const resolvedIndex = index ?? rows.findIndex(item => item.id === row.id)
    back.current = { id: row.id, index: Math.max(0, resolvedIndex), top: viewport.current?.scrollTop ?? 0 }
    visit(row)
  }, [freeze, rows, visit])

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

  // Keyboard navigation: Up/Down or J/K, M to mark read, Enter to open original record.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="listbox"]')) return
    if (!visibleRows.length) return
    const idx = selectedRow ? visibleRows.findIndex(row => row.id === selectedRow.id) : -1
    if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J') {
      event.preventDefault()
      const next = visibleRows[Math.min(visibleRows.length - 1, idx + 1)]
      if (next) {
        setSelectedId(next.id)
        viewport.current?.querySelector<HTMLElement>(`[data-inbox-item="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' })
      }
    } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
      event.preventDefault()
      const prev = visibleRows[Math.max(0, idx <= 0 ? 0 : idx - 1)]
      if (prev) {
        setSelectedId(prev.id)
        viewport.current?.querySelector<HTMLElement>(`[data-inbox-item="${CSS.escape(prev.id)}"]`)?.scrollIntoView({ block: 'nearest' })
      }
    } else if ((event.key === 'm' || event.key === 'M') && selectedRow?.unread && !saving) {
      event.preventDefault()
      void mark([selectedRow])
    } else if (event.key === 'Enter' && selectedRow && !target?.closest('button, a')) {
      event.preventDefault()
      handleVisit(selectedRow, idx)
    }
  }

  const queueContent = (
    <div className={styles.queuePane} data-archetype={archetype}>
      <div className={styles.queueInner}>
        <div className={styles.queueBar}>
          <div className={styles.queueTopRow}>
            <OptionSelect
              aria-label={t('提醒来源')}
              className={styles.sourceSelect}
              value={filter.source}
              onChange={value => setFilter({ ...filter, source: value as InboxSource | 'all' })}
              options={[
                { value: 'all', label: t('全部来源') },
                { value: 'mentions', label: t('提及与回复') },
                { value: 'review', label: t('审核与交接') },
                { value: 'other', label: t('其他协作') },
              ]}
            />
            {archetype === 'studio' && !pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
          </div>
          <div className={styles.queueFilterRow}>
            <div role="group" aria-label={t('收件箱状态')} className={styles.segPills}>
              {(['all', 'unread', 'pending'] as const).map(state => (
                <button
                  key={state}
                  type="button"
                  className={styles.segPill}
                  aria-pressed={state === filter.state}
                  onClick={() => setFilter({ ...filter, state })}
                >
                  {state === 'all' ? t('全部') : state === 'unread' ? t('未读 {0}', counts.unread) : t('待我处理 {0}', counts.pending)}
                </button>
              ))}
            </div>
            {!hasHeader ? (
              <Button
                size="xs"
                variant="ghost"
                className="rounded-full"
                disabled={!unread.length || !!saving}
                tooltip={t('仅标记当前筛选中的未读消息')}
                aria-label={t('全部标为已读（{0}）', unread.length)}
                onClick={() => void mark(unread)}
              >
                {t('全部标为已读（{0}）', unread.length)}
              </Button>
            ) : null}
          </div>
        </div>

        <ScrollArea
          className="min-h-0 flex-1"
          scrollbarSize="thin"
          viewportProps={{
            ref: viewport,
            tabIndex: -1,
            className: styles.listViewport,
            onScroll: event => { if (event.currentTarget.scrollTop > 60) freeze() },
          }}
        >
          {inbox.loading ? <p role="status" className={styles.emptyPane}>{t('正在同步收件箱…')}</p> : null}
          {!filtered.length && !inbox.loading && !problems.length ? (
            <div className={styles.emptyPane}>
              <p>{filteredView ? t('没有符合筛选条件的消息') : t('暂无消息')}</p>
              {filteredView ? (
                <Button size="xs" variant="secondary" className="rounded-full" onClick={() => setFilter({ state: 'all', source: 'all' })}>
                  {t('清除筛选')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {visibleRows.length > 0 ? (
            <ul className={styles.rowList}>
              {visibleRows.map((row, index) => (
                <InboxRow
                  key={row.id}
                  row={row}
                  context={contextMap.get(row.id)!}
                  selected={row.id === selectedRow?.id}
                  saving={!!saving}
                  onSelect={() => { setSelectedId(row.id); setMobileDetail(true) }}
                  onOpen={() => handleVisit(row, index)}
                  onMarkRead={() => void mark([row])}
                />
              ))}
            </ul>
          ) : null}
          {rows.length > limit ? (
            <div className={styles.loadMoreWrap}>
              <Button size="xs" variant="ghost" className="rounded-full" onClick={() => { freeze(); setLimit(n => n + pageSize) }}>
                {t('加载更早的消息')}
              </Button>
            </div>
          ) : null}
        </ScrollArea>
      </div>
    </div>
  )

  const previewContent = (
    <InboxPreview
      row={selectedRow}
      context={selectedContext}
      archetype={archetype}
      pane={pane}
      mobileDetail={mobileDetail}
      saving={!!saving}
      onBackToList={() => setMobileDetail(false)}
      onMarkRead={row => void mark([row])}
      onVisit={row => handleVisit(row)}
    />
  )

  return (
    <>
      {problems.length > 0 ? (
        <div role="alert" className={styles.alertBar}>
          <span>{t('部分消息尚未同步，计数可能不完整')}</span>
          <Button size="xs" variant="ghost" className="rounded-full" onClick={inbox.retry}>{t('重试')}</Button>
          {problems.map(([source, message]) => (
            <span key={source} className="wrap-anywhere">{source} · {message}</span>
          ))}
        </div>
      ) : null}
      <div className={styles.splitWrap} data-archetype={archetype} onKeyDown={handleKeyDown}>
        {rows.length < filtered.length ? (
          <div className={styles.freshBanner}>
            <Button size="xs" variant="secondary" className="rounded-full" onClick={() => {
              setSnapshot(undefined)
              if (viewport.current) viewport.current.scrollTop = 0
            }}>
              {t('有新消息，点击查看')}
            </Button>
          </div>
        ) : null}
        {archetype === 'island' ? (
          <FloatingIslandSplit
            className={styles.islandGrid}
            inspectorWidth={396}
            table={queueContent}
            inspector={previewContent}
          />
        ) : (
          <ListDetailSplit pane={pane} seamless mobileDetail={mobileDetail} list={queueContent}>
            {previewContent}
          </ListDetailSplit>
        )}
      </div>
    </>
  )
}
