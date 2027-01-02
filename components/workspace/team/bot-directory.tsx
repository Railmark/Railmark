'use client'

import { Search, Sparkles, X } from 'lucide-react'
import { useMemo, useRef } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { BotEngine, BotRole, TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SeamlessPaneToggle, type ListPane } from '../shared/list-detail-split'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotEngineIcon } from './bot-engine-avatar'
import type { BotStudioDraft } from './use-bot-studio-state'
import styles from './team-bots-studio.module.scss'

const STAGE_GROUPS: readonly { role: BotRole; getLabel: () => string }[] = [
  { role: 'planner', getLabel: () => t('需求分析') },
  { role: 'coder', getLabel: () => t('编码实现') },
  { role: 'verifier', getLabel: () => t('测试验收') },
  { role: 'custom', getLabel: () => t('自定义') },
]

const ENGINE_FILTER_CYCLE: readonly ('all' | BotEngine)[] = [
  'all',
  'claude',
  'codex',
  'opencode',
  'gemini',
  'antigravity',
  'cursor',
  'grok',
  'custom',
]

export function BotDirectory({
  pane,
  allBots,
  visibleBots,
  workflows,
  activeBotId,
  dirtyBotIds,
  draftsById,
  runnerSnapshot,
  query,
  engineFilter,
  composingCreate,
  hasPausedCreateDraft,
  createDraft,
  onChangeQuery,
  onChangeEngineFilter,
  onSelectBot,
  onResumeDraft,
  onResetFilters,
}: {
  pane: ListPane
  allBots: TeamActor[]
  visibleBots: TeamActor[]
  workflows: TeamWorkflow[]
  activeBotId?: number
  dirtyBotIds: Set<number>
  draftsById: Record<number, BotStudioDraft>
  runnerSnapshot: BotRunnerSnapshot
  query: string
  engineFilter: 'all' | BotEngine
  composingCreate: boolean
  hasPausedCreateDraft: boolean
  createDraft: BotStudioDraft
  onChangeQuery: (value: string) => void
  onChangeEngineFilter: (value: 'all' | BotEngine) => void
  onSelectBot: (botId: number) => void
  onResumeDraft: () => void
  onResetFilters: () => void
}) {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const engineCounts = useMemo(() => {
    const counts: Partial<Record<'all' | BotEngine, number>> = { all: allBots.length }
    for (const bot of allBots) {
      const eng = bot.botEngine ?? 'codex'
      counts[eng] = (counts[eng] ?? 0) + 1
    }
    return counts
  }, [allBots])

  return (
    <div className={styles.listPane}>
      <div className={styles.paneHead}>
        <div className={styles.dirComposite}>
          <div className={styles.dirSearch}>
            <Search className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              aria-label={t('搜索 Bot')}
              placeholder={t('搜索 Bot…')}
              value={query}
              onChange={e => onChangeQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  if (query) onChangeQuery('')
                  else e.currentTarget.blur()
                }
              }}
            />
            {query ? (
              <button
                type="button"
                className={styles.dirSearchClear}
                aria-label={t('清空 Bot 搜索')}
                onClick={() => { onChangeQuery(''); searchInputRef.current?.focus() }}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <Select aria-label={t('按执行引擎筛选')} className="h-full shrink-0" value={engineFilter}
            onValueChange={value => onChangeEngineFilter(value as 'all' | BotEngine)}>
            <SelectTrigger className={styles.filterTrigger} data-active={engineFilter !== 'all' ? 'true' : undefined}>
              <SelectValue>
                {engineFilter !== 'all' ? <BotEngineIcon engine={engineFilter} className="size-3.5 shrink-0" /> : null}
                <span className="truncate">{engineFilter === 'all' ? t('全部引擎') : BOT_ENGINE_LABELS[engineFilter]}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="min-w-[180px]">
              {ENGINE_FILTER_CYCLE.map(engine => {
                const label = engine === 'all' ? t('全部引擎') : BOT_ENGINE_LABELS[engine]
                return (
                  <SelectItem key={engine} value={engine} textValue={label}>
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {engine !== 'all' ? <BotEngineIcon engine={engine} className="size-3.5 shrink-0" /> : null}
                        <span className="truncate">{label}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-muted tabular-nums">{engineCounts[engine] ?? 0}</span>
                    </span>
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </div>
        <SeamlessPaneToggle pane={pane} />
      </div>

      <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.dirScroll }}>
        {hasPausedCreateDraft ? (
          <button
            type="button"
            className={styles.draftSlot}
            aria-current={composingCreate ? 'true' : undefined}
            onClick={onResumeDraft}
          >
            <div className={styles.avatarBare}>
              <BotCharacterAvatar
                avatar={createDraft.avatar}
                seed={{ name: createDraft.name, role: createDraft.botRole, slotKey: createDraft.slotKey }}
                mode="static"
                size={28}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex min-w-0 items-center gap-1 truncate text-[12.5px] font-medium text-[var(--accent-soft-foreground)]">
                  <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t('新建草稿 · {0}', createDraft.name.trim() || t('未命名 Bot'))}</span>
                </span>
                <span className="shrink-0 text-[11px] text-[var(--accent-soft-foreground)]">
                  {composingCreate ? t('编辑中') : t('草稿')}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted">
                <BotEngineIcon engine={createDraft.botEngine} className="size-3 shrink-0" />
                <span className="truncate">{BOT_ENGINE_LABELS[createDraft.botEngine]}</span>
              </div>
            </div>
          </button>
        ) : null}

        {visibleBots.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <p className="text-xs text-muted">{t('当前筛选下没有匹配的 Bot')}</p>
            <button type="button" className={styles.pillBtn} onClick={onResetFilters}>
              {t('查看全部 Bot')}
            </button>
          </div>
        ) : (
          STAGE_GROUPS.map(stage => {
            const group = visibleBots.filter(b => (b.botRole ?? 'custom') === stage.role)
            if (group.length === 0) return null
            return (
              <div key={stage.role}>
                <div className={styles.stageHead}>
                  <span>{stage.getLabel()}</span>
                  <span className="tabular-nums">{group.length}</span>
                </div>
                {group.map(bot => {
                  const draft = draftsById[bot.id]
                  const active = !composingCreate && activeBotId === bot.id
                  const dirty = dirtyBotIds.has(bot.id)
                  const effName = draft?.name ?? bot.displayName
                  const effEngine = draft?.botEngine ?? bot.botEngine ?? 'codex'
                  const effAvatar = draft?.avatar ?? bot.botConfig?.avatar
                  const effSkills = draft
                    ? getBotSkillNames({ builtinSkillIds: draft.builtinSkillIds, customSkills: draft.customSkills })
                    : getBotSkillNames(bot.botConfig)
                  const wfCount = workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === bot.id)).length
                  const runner = runnerSnapshot.runners.find(r => r.id === effEngine)
                  const unready = runnerSnapshot.runtime === 'desktop' && effEngine !== 'grok' && effEngine !== 'custom' && !runner?.available
                  const tail = unready
                    ? t('未安装')
                    : !bot.enabled
                      ? t('已停用')
                      : effSkills[0]
                        ? `✦ ${effSkills[0]}`
                        : (draft?.triggerMode ?? bot.triggerMode ?? 'manual') === 'auto'
                          ? t('自动唤醒')
                          : t('手动确认')

                  return (
                    <button
                      key={bot.id}
                      type="button"
                      className={styles.botRow}
                      aria-current={active ? 'true' : undefined}
                      data-disabled={!bot.enabled ? 'true' : undefined}
                      onClick={() => onSelectBot(bot.id)}
                    >
                      <div className={styles.avatarBare}>
                        <BotCharacterAvatar
                          avatar={effAvatar}
                          seed={{ id: bot.id, name: effName, role: draft?.botRole ?? bot.botRole, slotKey: bot.botConfig?.slotKey }}
                          mode="static"
                          size={28}
                          disabled={!bot.enabled}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {dirty ? <Tip content={t('有未保存修改')}><i className={styles.dirtyDot} /></Tip> : null}
                            <span className="truncate text-[12.5px] font-medium">{effName}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-muted tabular-nums">{t('{0} 流', wfCount)}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted">
                          <BotEngineIcon engine={effEngine} className="size-3 shrink-0" />
                          <span className="truncate">{BOT_ENGINE_LABELS[effEngine]} · {tail}</span>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )
          })
        )}
      </ScrollArea>
    </div>
  )
}
