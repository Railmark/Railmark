'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { ChevronsLeft, ChevronsRight, GitFork, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { BotCharacterAvatar } from './bot-character-avatar'
import { getWorkflowReadiness } from './workflow-layout'
import styles from './workflow-switcher.module.scss'

function WorkflowMetaRow({
  workflow,
  actors,
  squads,
}: {
  workflow: TeamWorkflow
  actors: TeamActor[]
  squads: TeamSquad[]
}) {
  const { botNodeCount, readyBotCount, missingBotCount, boundSquads, stageBots } = getWorkflowReadiness(workflow, actors, squads)
  return (
    <span className={styles.dirRowMeta}>
      {stageBots.length > 0 && (
        <span className={styles.avatarChain} aria-hidden="true">
          {stageBots.slice(0, 4).map(bot => (
            <BotCharacterAvatar
              key={bot.id}
              avatar={bot.botConfig?.avatar}
              seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
              mode="static"
              size={18}
            />
          ))}
        </span>
      )}
      {boundSquads.slice(0, 2).map(sq => (
        <Tip key={sq.id} content={sq.name}><span className={styles.squadChip}>{sq.issuePrefix}</span></Tip>
      ))}
      {missingBotCount > 0 ? (
        <span className={styles.readyWarn}>{t('缺 {0} Bot', missingBotCount)}</span>
      ) : botNodeCount > 0 ? (
        <span className={styles.readyOk}>{readyBotCount}/{botNodeCount} {t('就绪')}</span>
      ) : (
        <span className="ms-auto text-[11px] tabular-nums text-muted">{workflow.nodes.length} {t('节点')}</span>
      )}
    </span>
  )
}

export function WorkflowDirectoryIsland({
  workflows,
  currentId,
  currentName,
  actors,
  squads,
  open,
  onToggleOpen,
  onSelect,
}: {
  workflows: TeamWorkflow[]
  currentId: number
  currentName: string
  actors: TeamActor[]
  squads: TeamSquad[]
  isAdmin?: boolean
  busy?: boolean
  open: boolean
  onToggleOpen: (open: boolean) => void
  onSelect: (id: number) => void
  onCreate?: () => void
}) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [onlyEnabled, setOnlyEnabled] = useState(false)

  const hasDisabled = workflows.some(w => !w.enabled)
  const q = query.trim().toLowerCase()
  const visible = workflows.filter(w => {
    if (onlyEnabled && !w.enabled) return false
    if (!q) return true
    return w.name.toLowerCase().includes(q) || (w.description ?? '').toLowerCase().includes(q)
  })

  if (!open) {
    return (
      <button
        type="button"
        className={cn(styles.cornerPill, styles.topLeftPill)}
        aria-label={t('展开编排流目录')}
        onClick={() => onToggleOpen(true)}
      >
        <GitFork className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
        <OverflowTip className="max-w-[160px] truncate">{currentName}</OverflowTip>
        <span className="text-[11px] tabular-nums text-muted">· {t('共 {0} 条流', workflows.length)}</span>
        <ChevronsRight className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
      </button>
    )
  }

  return (
    <aside aria-label={t('已有编排流目录')} className={styles.dirIsland}>
      <div className={styles.dirHeader}>
        <span className={styles.dirTitle}>
          <span>{t('编排流')}</span>
          <span className="tabular-nums text-muted">{workflows.length}</span>
        </span>
        <div className="flex items-center gap-1">
          {hasDisabled && (
            <button
              type="button"
              className={styles.capBtn}
              style={{ height: 22, padding: '0 8px', fontSize: 11 }}
              aria-pressed={onlyEnabled}
              onClick={() => setOnlyEnabled(v => !v)}
            >
              {onlyEnabled ? t('仅启用') : t('全部')}
            </button>
          )}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="rounded-full text-muted"
            aria-label={t('搜索编排流')}
            aria-pressed={searchOpen}
            onClick={() => { setSearchOpen(v => !v); if (searchOpen) setQuery('') }}
          >
            {searchOpen ? <X className="size-3" aria-hidden="true" /> : <Search className="size-3" aria-hidden="true" />}
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="rounded-full text-muted"
            aria-label={t('折叠编排流目录')}
            title={t('折叠编排流目录')}
            onClick={() => onToggleOpen(false)}
          >
            <ChevronsLeft className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {searchOpen && (
        <div className={styles.dirSearch}>
          <Search className="size-3 shrink-0 text-muted" aria-hidden="true" />
          <input
            type="search"
            autoFocus
            aria-label={t('搜索编排流')}
            placeholder={t('搜索编排流名称…')}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { setQuery(''); setSearchOpen(false) } }}
          />
        </div>
      )}

      <div className={styles.dirCard}>
        <ScrollArea className="max-h-[420px] min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ size: 0 }}>
          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-6 text-center text-xs text-muted" role="status">
              <span>{t('没有匹配的编排流')}</span>
              {(query || onlyEnabled) && (
                <Button type="button" size="xs" variant="secondary" className="rounded-full" onClick={() => { setQuery(''); setOnlyEnabled(false) }}>
                  {t('清除搜索')}
                </Button>
              )}
            </div>
          ) : (
            <ul aria-label={t('编排流列表')} className={styles.dirList}>
              {visible.map(wf => {
                const active = wf.id === currentId
                return (
                  <li key={wf.id}>
                    <button
                      type="button"
                      id={`workflow-card-${wf.id}`}
                      aria-label={t('打开编排流 {0}', wf.name)}
                      aria-current={active ? 'true' : undefined}
                      data-active={active || undefined}
                      className={styles.dirItem}
                      onClick={() => onSelect(wf.id)}
                    >
                      <span className={styles.dirRowTop}>
                        <OverflowTip className={styles.dirRowName}>{wf.name}</OverflowTip>
                        {!wf.enabled && <Chip size="sm" variant="soft"><Chip.Label>{t('已停用')}</Chip.Label></Chip>}
                        {wf.isDefault && <Chip size="sm" variant="soft" color="accent"><Chip.Label>{t('默认')}</Chip.Label></Chip>}
                      </span>
                      <WorkflowMetaRow workflow={wf} actors={actors} squads={squads} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </ScrollArea>
      </div>
    </aside>
  )
}

export function WorkflowFilmstripDeck({
  workflows,
  currentId,
  actors,
  squads,
  isAdmin,
  busy,
  onSelect,
  onCreate,
}: {
  workflows: TeamWorkflow[]
  currentId: number
  actors: TeamActor[]
  squads: TeamSquad[]
  isAdmin: boolean
  busy: boolean
  onSelect: (id: number) => void
  onCreate: () => void
}) {
  return (
    <nav aria-label={t('编排流画廊')} className={styles.deckWrap}>
      <ScrollArea horizontal scrollbarSize="thin" className="min-w-0" viewportProps={{ size: 0 }}>
        <ul aria-label={t('编排流列表')} className={styles.deckTrack}>
          {workflows.map(wf => {
            const active = wf.id === currentId
            return (
              <li key={wf.id} className="shrink-0">
                <button
                  type="button"
                  id={`workflow-card-${wf.id}`}
                  aria-label={t('打开编排流 {0}', wf.name)}
                  aria-current={active ? 'true' : undefined}
                  data-active={active || undefined}
                  className={styles.deckCard}
                  onClick={() => onSelect(wf.id)}
                >
                  <span className={styles.dirRowTop}>
                    <OverflowTip className={styles.dirRowName}>{wf.name}</OverflowTip>
                    {!wf.enabled && <Chip size="sm" variant="soft"><Chip.Label>{t('已停用')}</Chip.Label></Chip>}
                    {wf.isDefault && <Chip size="sm" variant="soft" color="accent"><Chip.Label>{t('默认')}</Chip.Label></Chip>}
                  </span>
                  <WorkflowMetaRow workflow={wf} actors={actors} squads={squads} />
                </button>
              </li>
            )
          })}
          {isAdmin && (
            <li className="shrink-0">
              <button type="button" disabled={busy} className={styles.deckCreateCard} onClick={onCreate}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t('新建编排流')}</span>
              </button>
            </li>
          )}
        </ul>
      </ScrollArea>
    </nav>
  )
}
