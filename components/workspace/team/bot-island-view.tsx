'use client'

import type { Selection, SortDescriptor } from 'react-aria-components'
import { Bot, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { BOT_ENGINE_META, BOT_ENGINE_ORDER, getBotRoleDisplay, getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { BotEngine, TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import {
  SortableColumnHeader,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from '@/components/ui/table'
import { EmptyPanel } from '../shared/empty-panel'
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotEngineIcon } from './bot-engine-avatar'
import { BotIslandInspector } from './bot-island-inspector'
import type { BotStudioDraft } from './bot-studio-drafts'
import type { StudioPolishState } from './use-bot-studio-state'
import studioStyles from './team-bots-studio.module.scss'
import styles from './team-island.module.scss'

export function BotIslandView({
  bots, activeBot, draft, isAdmin, isDirty, dirtyBotIds, saving, togglingId, runnerSnapshot,
  squads, workflows, query, engineFilter, busySquadId, polishState,
  onQueryChange, onEngineFilterChange, onResetFilters, onSelectBot, onPatchDraft, onSaveActive, onSaveAll, onDiscardActive, onDiscardAll,
  onToggleEnabled, onDuplicate, onOpenRemove, onToggleSquad, onRunAiPolish, onApplyPolish, onDismissPolish,
}: {
  bots: TeamActor[]
  activeBot?: TeamActor
  draft?: BotStudioDraft
  isAdmin: boolean
  isDirty: boolean
  dirtyBotIds: Set<number>
  saving: boolean
  togglingId?: number
  runnerSnapshot: BotRunnerSnapshot
  squads: TeamSquad[]
  workflows: TeamWorkflow[]
  query: string
  engineFilter: 'all' | BotEngine
  busySquadId?: number
  polishState: StudioPolishState | null
  onQueryChange: (q: string) => void
  onEngineFilterChange: (e: 'all' | BotEngine) => void
  onResetFilters: () => void
  onSelectBot: (id: number) => void
  onPatchDraft: (patch: Partial<BotStudioDraft>) => void
  onSaveActive: () => void
  onSaveAll: () => void
  onDiscardActive: () => void
  onDiscardAll: () => void
  onToggleEnabled: () => void
  onDuplicate: () => void
  onOpenRemove: (trigger: HTMLElement | null) => void
  onToggleSquad: (squadId: number) => void
  onRunAiPolish: () => void
  onApplyPolish: () => void
  onDismissPolish: () => void
}) {
  const [sort, setSort] = useState<SortDescriptor>({ column: 'name', direction: 'ascending' })
  const engineOptions = useMemo(() => ([
    { value: 'all', label: t('全部引擎') },
    ...BOT_ENGINE_ORDER.map(e => ({ value: e, label: BOT_ENGINE_META[e].label })),
  ]), [])

  const sorted = useMemo(() => {
    const dir = sort.direction === 'descending' ? -1 : 1
    return [...bots].sort((a, b) => {
      if (sort.column === 'engine') return (a.botEngine ?? 'codex').localeCompare(b.botEngine ?? 'codex') * dir
      if (sort.column === 'skills') return (getBotSkillNames(a.botConfig).length - getBotSkillNames(b.botConfig).length) * dir
      if (sort.column === 'usage') {
        const ua = workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === a.id)).length
        const ub = workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === b.id)).length
        return (ua - ub) * dir
      }
      if (sort.column === 'status') return (Number(a.enabled) - Number(b.enabled)) * dir
      return a.displayName.localeCompare(b.displayName, 'zh-CN') * dir
    })
  }, [bots, sort, workflows])

  const selectedKeys = useMemo(
    () => (activeBot ? new Set([String(activeBot.id)]) : new Set<string>()),
    [activeBot?.id],
  )
  const otherDirtyCount = dirtyBotIds.size - (isDirty && activeBot ? 1 : 0)

  function onSelectionChange(keys: Selection) {
    if (keys === 'all') return
    const first = [...keys][0]
    if (first !== undefined) onSelectBot(Number(first))
  }

  const toolbar = (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <div className={styles.searchCapsule}>
          <Search className="size-3.5 shrink-0" aria-hidden />
          <input type="search" aria-label={t('搜索 Bot')} placeholder={t('搜索名称、引擎或 Skill…')}
            value={query} onChange={e => onQueryChange(e.target.value)} />
          {query && (
            <button type="button" className={styles.clearBtn} aria-label={t('清空 Bot 搜索')} onClick={() => onQueryChange('')}>
              <X className="size-3" aria-hidden />
            </button>
          )}
        </div>
        <OptionSelect aria-label={t('按执行引擎筛选')} className={styles.filterPill}
          value={engineFilter} options={engineOptions} onChange={v => onEngineFilterChange(v as 'all' | BotEngine)} />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-muted">{t('{0} 台机器', bots.length)}</span>
    </div>
  )

  const table = (
    <Table variant="primary" className="min-h-0 flex-1">
      <TableScrollContainer>
        {!sorted.length ? (
          <div className="p-8">
            <EmptyPanel
              variant="inline"
              className="border-0 bg-transparent shadow-none"
              icon={<Bot className="size-4" />}
              title={t('当前筛选下没有匹配的 Bot')}
              body={t('试试其他关键词或切换执行引擎筛选。')}
              action={<Button type="button" size="xs" variant="secondary" className="rounded-full" onClick={onResetFilters}>{t('清除筛选')}</Button>}
            />
          </div>
        ) : (
        <TableContent aria-label={t('Bot 机器列表')} selectionMode="single" disallowEmptySelection
          selectedKeys={selectedKeys} onSelectionChange={onSelectionChange}
          sortDescriptor={sort} onSortChange={setSort}>
          <TableHeader>
            <TableColumn id="name" isRowHeader allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('Bot 与角色定位')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="engine" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('执行器与模型')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="skills" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('挂载 Skills')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="usage" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('小团队与引用编排流')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="status" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('状态')}</SortableColumnHeader>}
            </TableColumn>
          </TableHeader>
          <TableBody>
            {sorted.map(bot => {
              const engine = bot.botEngine ?? 'codex'
              const skills = getBotSkillNames(bot.botConfig)
              const sqCount = squads.filter(s => s.actorIds.includes(bot.id)).length
              const wfCount = workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === bot.id)).length
              const roleLabel = getBotRoleDisplay(bot)
              const showRoleSub = roleLabel.trim() !== bot.displayName.trim()
              return (
                <TableRow key={String(bot.id)} id={String(bot.id)}>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-2.5">
                      <BotCharacterAvatar avatar={bot.botConfig?.avatar}
                        seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                        size={28} disabled={!bot.enabled} />
                      <div className={styles.cellStack}>
                        <div className={styles.cellTitleRow}>
                          <span className={styles.cellTitle}>{bot.displayName}</span>
                          {dirtyBotIds.has(bot.id) && <span className={studioStyles.dirtyDot} aria-label={t('有未保存修改')} />}
                        </div>
                        {showRoleSub ? <span className={styles.cellSub}>{roleLabel}</span> : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className={styles.cellStack}>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <BotEngineIcon engine={engine} className="size-3.5 shrink-0" />
                        <span>{BOT_ENGINE_META[engine].label}</span>
                      </span>
                      <span className={styles.cellSub}>{bot.botConfig?.modelOverride || t('默认模型')}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className={styles.statusPill} data-tone={skills.length ? 'accent' : undefined}>
                      {skills.length > 0 ? `${skills.length} · ${skills[0]}` : t('未挂载')}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs tabular-nums text-muted">{t('{0} 团队 · {1} 流', sqCount, wfCount)}</span>
                  </TableCell>
                  <TableCell>
                    <span className={styles.statusPill} data-tone={bot.enabled ? 'ok' : 'off'}>
                      {bot.enabled ? t('已启用') : t('已停用')}
                    </span>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </TableContent>
        )}
      </TableScrollContainer>
    </Table>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FloatingIslandSplit
        toolbar={toolbar}
        table={table}
        inspectorWidth={432}
        inspector={activeBot && draft ? (
          <BotIslandInspector
            key={activeBot.id}
            activeBot={activeBot} draft={draft} isAdmin={isAdmin} isDirty={isDirty} saving={saving}
            togglingId={togglingId} runnerSnapshot={runnerSnapshot} squads={squads} busySquadId={busySquadId}
            polishState={polishState} onPatchDraft={onPatchDraft} onSaveActive={onSaveActive} onDiscardActive={onDiscardActive}
            onToggleEnabled={onToggleEnabled} onDuplicate={onDuplicate} onOpenRemove={onOpenRemove}
            onToggleSquad={onToggleSquad} onRunAiPolish={onRunAiPolish}
            onApplyPolish={onApplyPolish} onDismissPolish={onDismissPolish}
          />
        ) : null}
      />
      {isAdmin && otherDirtyCount > 0 ? (
        <footer className={studioStyles.bottomBar}>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <i className={studioStyles.dirtyDot} aria-hidden="true" />
            <span>{t('其他 {0} 台 Bot 含未保存草稿', otherDirtyCount)}</span>
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={saving} className={studioStyles.pillBtn} onClick={onDiscardAll}>{t('恢复全部草稿')}</button>
            <button type="button" disabled={saving} className={studioStyles.primaryPill} onClick={onSaveAll}>{t('保存全部 (⌘S)')}</button>
          </div>
        </footer>
      ) : null}
    </div>
  )
}
