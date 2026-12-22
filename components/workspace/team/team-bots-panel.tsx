'use client'

import { t } from '@/lib/i18n'
import { Bot, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { detectBotRunnersClient, type BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { BOT_REASONING_META, formatReasoningEffortBadge } from '@/lib/cloud/bot-model-options'
import { getBotRoleDisplay, getBotSkillNames } from '@/lib/cloud/bot-templates'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { BotRole, TeamActor } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EmptyPanel } from '../shared/empty-panel'
import { BotCard } from './bot-card'
import { BotEditorDialog } from './bot-editor-dialog'
import { RemoveBotDialog } from './remove-bot-dialog'
import styles from './team-bots.module.scss'
import { useInitialCardAnimation } from './use-initial-card-animation'

type RoleFilter = 'all' | BotRole

const ROLE_FILTERS: { value: RoleFilter, label: string, prefix?: string, suffix?: string }[] = [
  { value: 'all', get label() { return t('全部') } },
  { value: 'planner', get label() { return t('分析') }, get prefix() { return t('需求') } },
  { value: 'coder', get label() { return t('编码') }, get suffix() { return t('实现') } },
  { value: 'verifier', get label() { return t('验收') }, get prefix() { return t('测试') } },
  { value: 'custom', get label() { return t('自定义') } },
]

export function TeamBotsPage({ onOpenWorkflow, onOpenSquads }: {
  onOpenWorkflow: () => void
  onOpenSquads?: (id?: number) => void
}) {
  const { teams, activeTeamId, actors, squads, workflows, saveBot, toggleBot, removeActor } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const bots = actors.filter(a => a.kind === 'bot')
  const enabledCount = bots.filter(b => b.enabled).length
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [query, setQuery] = useState('')
  const [removingId, setRemovingId] = useState<number>()
  const [togglingId, setTogglingId] = useState<number>()
  const [removingTarget, setRemovingTarget] = useState<TeamActor>()
  const [editing, setEditing] = useState<{ open: boolean, bot?: TeamActor }>({ open: false })
  const animateCards = useInitialCardAnimation()
  const [runnerSnapshot, setRunnerSnapshot] = useState<BotRunnerSnapshot>({ runtime: 'web', runners: [] })
  const [refreshingRunners, setRefreshingRunners] = useState(false)
  const [error, setError] = useState('')
  const triggerRef = useRef<HTMLElement | null>(null)
  const removeTriggerRef = useRef<HTMLElement | null>(null)

  const refreshRunners = useCallback(async () => {
    setRefreshingRunners(true)
    try {
      setRunnerSnapshot(await detectBotRunnersClient())
    } finally {
      setRefreshingRunners(false)
    }
  }, [])

  useEffect(() => {
    void refreshRunners()
  }, [refreshRunners])

  const keyword = query.trim().toLowerCase()
  const visibleBots = bots.filter(bot => {
    if (roleFilter !== 'all' && (bot.botRole ?? 'custom') !== roleFilter) return false
    if (!keyword) return true
    const roleInfo = bot.botRole ? BOT_ROLE_PRESETS[bot.botRole] : BOT_ROLE_PRESETS.custom
    const roleDisplay = getBotRoleDisplay(bot)
    const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : 'Codex CLI'
    const skillText = getBotSkillNames(bot.botConfig).join(' ')
    const haystack = [
      bot.displayName,
      engineLabel,
      roleInfo.label,
      roleDisplay,
      bot.botConfig?.modelOverride ?? '',
      formatReasoningEffortBadge(bot.botConfig?.reasoningEffort),
      bot.botConfig?.reasoningEffort ? BOT_REASONING_META[bot.botConfig.reasoningEffort].label : '',
      bot.botConfig?.customCommand ?? '',
      skillText,
      bot.botPrompt ?? '',
    ].join(' ').toLowerCase()
    return haystack.includes(keyword)
  })

  function openEditor(trigger: HTMLElement | null, bot?: TeamActor): void {
    triggerRef.current = trigger
    setEditing({ open: true, bot })
  }

  function restoreFocus(): void {
    if (triggerRef.current?.isConnected) {
      triggerRef.current.focus({ preventScroll: true })
    } else {
      document.getElementById('team-bots-title')?.focus({ preventScroll: true })
    }
  }

  function openRemoveDialog(trigger: HTMLElement | null, targetBot: TeamActor): void {
    removeTriggerRef.current = trigger
    setRemovingTarget(targetBot)
  }

  function restoreRemoveFocus(): void {
    if (removeTriggerRef.current?.isConnected) {
      removeTriggerRef.current.focus({ preventScroll: true })
    } else {
      document.getElementById('team-bots-title')?.focus({ preventScroll: true })
    }
  }

  async function handleToggleBot(botId: number, enabled: boolean): Promise<void> {
    if (togglingId === botId) return
    setTogglingId(botId)
    setError('')
    try {
      await toggleBot(botId, enabled)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setTogglingId(undefined)
    }
  }

  async function handleRemoveBot(botId: number): Promise<void> {
    if (removingId !== undefined) return
    setRemovingId(botId)
    setError('')
    try {
      await removeActor(botId)
    } catch (problem) {
      setError(readableError(problem))
      throw problem
    } finally {
      setRemovingId(undefined)
    }
  }

  return (
    <section aria-labelledby="team-bots-title" className="@container rm-enter space-y-3">
      <h1 id="team-bots-title" className="sr-only">{t('Bot 机器')}</h1>
      <div className={styles.toolbarBand}>
        <div className="flex flex-wrap items-center gap-2.5">
          <Tabs value={roleFilter} onValueChange={v => setRoleFilter(v as RoleFilter)} className="w-full @min-[48rem]:w-auto">
            <TabsList aria-label={t('按角色筛选 Bot')} className="w-full flex-nowrap @min-[48rem]:w-fit">
              {ROLE_FILTERS.map(item => {
                const count = item.value === 'all'
                  ? bots.length
                  : bots.filter(b => (b.botRole ?? 'custom') === item.value).length
                return (
                  <TabsTrigger
                    key={item.value}
                    value={item.value}
                    className="flex-1 justify-center px-1.5 text-xs whitespace-nowrap @min-[48rem]:flex-initial @min-[48rem]:px-2.5"
                  >
                    <span>
                      {item.prefix ? <span className="hidden @min-[36rem]:inline">{item.prefix}</span> : null}
                      {item.label}
                      {item.suffix ? <span className="hidden @min-[36rem]:inline">{item.suffix}</span> : null}
                      {' '}({count})
                    </span>
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </Tabs>
          <span className="text-xs text-muted tabular-nums">
            {t('{0} 个可用 · {1} 个停用', enabledCount, bots.length - enabledCount)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <InputGroup variant="secondary" className="w-full min-w-0 @min-[48rem]:w-56">
            <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
            <InputGroupInput
              aria-label={t('搜索 Bot')}
              placeholder={t('按名称、引擎、模型或 Skill 筛选…')}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {query.trim().length > 0 && (
              <InputGroupAddon align="inline-end">
                <Button type="button" size="icon-xs" variant="ghost" aria-label={t('清空 Bot 搜索')} onClick={() => setQuery('')}>
                  <X aria-hidden="true" className="size-3.5" />
                </Button>
              </InputGroupAddon>
            )}
          </InputGroup>
          {isAdmin && (
            <Button type="button" size="sm" className="shrink-0" onClick={event => openEditor(event.currentTarget)}>
              <Plus aria-hidden="true" />{t('新建 Bot')}
            </Button>
          )}
        </div>
      </div>

      {!isAdmin && (
        <p className="text-xs text-muted">{t('仅管理员可配置 Bot（全员均可在需求中指派）')}</p>
      )}

      <ErrorLine message={error} />

      {!visibleBots.length ? (
        <EmptyPanel
          variant="inline"
          surface="outline"
          icon={<Bot className="size-4" />}
          title={bots.length ? t('当前筛选下没有匹配的 Bot') : t('还没有配置 Bot 机器')}
          body={bots.length ? t('调整角色筛选或搜索词，或新建一个对应角色的 Bot。') : t('点击右上角「新建 Bot」添加分析、编码或验收机器。')}
          action={bots.length ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => {
                setRoleFilter('all')
                setQuery('')
              }}
            >
              {t('查看全部 Bot')}
            </Button>
          ) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 content-start gap-3.5 @min-[40rem]:grid-cols-[repeat(auto-fill,minmax(20.5rem,1fr))]">
          {visibleBots.map((bot, index) => (
            <BotCard
              key={bot.id}
              bot={bot}
              index={index}
              animate={animateCards}
              botSquads={squads.filter(s => s.actorIds.includes(bot.id))}
              botWorkflows={workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === bot.id))}
              isAdmin={isAdmin}
              toggling={togglingId === bot.id}
              removing={removingId === bot.id}
              onToggle={(id, enabled) => void handleToggleBot(id, enabled)}
              onEdit={(trigger, targetBot) => openEditor(trigger, targetBot)}
              onRemove={(trigger, targetBot) => openRemoveDialog(trigger, targetBot)}
              onOpenWorkflow={onOpenWorkflow}
              onOpenSquads={onOpenSquads}
            />
          ))}
        </div>
      )}

      <BotEditorDialog
        open={editing.open}
        teamId={activeTeamId}
        bot={editing.bot}
        usedSquads={editing.bot ? squads.filter(s => s.actorIds.includes(editing.bot!.id)) : []}
        usedWorkflows={editing.bot ? workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === editing.bot!.id)) : []}
        runnerSnapshot={runnerSnapshot}
        refreshingRunners={refreshingRunners}
        onRefreshRunners={() => void refreshRunners()}
        onSave={saveBot}
        restoreFocus={restoreFocus}
        onClose={() => setEditing({ open: false })}
      />

      <RemoveBotDialog
        bot={removingTarget}
        usedSquads={removingTarget ? squads.filter(s => s.actorIds.includes(removingTarget.id)) : []}
        usedWorkflows={removingTarget ? workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === removingTarget.id)) : []}
        onConfirm={handleRemoveBot}
        restoreFocus={restoreRemoveFocus}
        onClose={() => setRemovingTarget(undefined)}
      />
    </section>
  )
}
