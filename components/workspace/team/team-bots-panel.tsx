'use client'

import { Plus, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { detectBotRunnersClient, type BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { BOT_REASONING_META, formatReasoningEffortBadge } from '@/lib/cloud/bot-model-options'
import { BOT_BLUEPRINTS, getBotRoleDisplay, getBotSkillNames } from '@/lib/cloud/bot-templates'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { BotEngine, TeamActor } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { usePageArchetype } from '@/lib/page-archetype'
import { readableError } from '@/lib/utils'
import { ErrorLine } from '@/components/ui/form-parts'
import { Button } from '@/components/ui/button'
import { ListDetailSplit, SeamlessPaneToggle, useListPane } from '../shared/list-detail-split'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotCreatePane } from './bot-create-pane'
import { BotDirectory } from './bot-directory'
import { BotIslandView } from './bot-island-view'
import { BotRunnerHealthPopover } from './bot-runtime-popovers'
import { BotStudioPane } from './bot-studio-pane'
import { RemoveBotDialog } from './remove-bot-dialog'
import { blueprintToDraft, draftToBotConfig, useBotStudioState } from './use-bot-studio-state'
import styles from './team-bots-studio.module.scss'

const STARTER_BLUEPRINT_IDS = ['planner', 'coder', 'verifier', 'frontend-ui'] as const

export function TeamBotsPage({ onOpenWorkflow, onOpenSquads }: {
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenSquads?: (id?: number) => void
}) {
  const archetype = usePageArchetype('bots')
  const { teams, activeTeamId, actors, squads, workflows, saveBot, toggleBot, removeActor, toggleSquadActor } = useTeamStore()
  const activeTeam = teams.find(team => team.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const bots = useMemo(() => actors.filter(a => a.kind === 'bot'), [actors])
  const hasWorkspaceHeader = useHasWorkspaceHeader()

  const [engineFilter, setEngineFilter] = useState<'all' | BotEngine>('all')
  const [query, setQuery] = useState('')
  const [selectedBotId, setSelectedBotId] = useState<number>()
  const [mobileDetail, setMobileDetail] = useState(false)
  const [runnersOpen, setRunnersOpen] = useState(false)
  const [runnerSnapshot, setRunnerSnapshot] = useState<BotRunnerSnapshot>({ runtime: 'web', runners: [] })
  const [refreshingRunners, setRefreshingRunners] = useState(false)
  const [togglingId, setTogglingId] = useState<number>()
  const [busySquadId, setBusySquadId] = useState<number>()
  const [initializingMatrix, setInitializingMatrix] = useState(false)
  const [removingTarget, setRemovingTarget] = useState<TeamActor>()
  const runnerTriggerRef = useRef<HTMLElement | null>(null)
  const removeTriggerRef = useRef<HTMLElement | null>(null)

  const refreshRunners = useCallback(async () => {
    setRefreshingRunners(true)
    try { setRunnerSnapshot(await detectBotRunnersClient()) } finally { setRefreshingRunners(false) }
  }, [])
  useEffect(() => { void refreshRunners() }, [refreshRunners])

  const keyword = query.trim().toLowerCase()
  const visibleBots = useMemo(() => bots.filter(bot => {
    if (engineFilter !== 'all' && (bot.botEngine ?? 'codex') !== engineFilter) return false
    if (!keyword) return true
    const roleInfo = bot.botRole ? BOT_ROLE_PRESETS[bot.botRole] : BOT_ROLE_PRESETS.custom
    return [
      bot.displayName, bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : 'Codex CLI',
      roleInfo.label, getBotRoleDisplay(bot), bot.botConfig?.modelOverride ?? '',
      formatReasoningEffortBadge(bot.botConfig?.reasoningEffort),
      bot.botConfig?.reasoningEffort ? BOT_REASONING_META[bot.botConfig.reasoningEffort].label : '',
      bot.botConfig?.customCommand ?? '', getBotSkillNames(bot.botConfig).join(' '), bot.botPrompt ?? '',
    ].join(' ').toLowerCase().includes(keyword)
  }), [bots, engineFilter, keyword])

  const activeBot = visibleBots.find(bot => bot.id === selectedBotId) ?? visibleBots[0]
  const studio = useBotStudioState({
    teamId: activeTeamId, bots, activeBot, isAdmin, runnerSnapshot, saveBot, toggleSquadActor,
    onSelectBot: id => { setQuery(''); setEngineFilter('all'); setSelectedBotId(id); setMobileDetail(true) },
  })
  const pane = useListPane('bots', Boolean(activeBot || studio.composingCreate))
  const pendingSquads = activeBot ? studio.pendingSquads[activeBot.id]?.length ?? 0 : 0

  async function handleToggleBot(botId: number, enabled: boolean): Promise<void> {
    if (togglingId === botId) return
    setTogglingId(botId); studio.setError('')
    try { await toggleBot(botId, enabled) } catch (p) { studio.setError(readableError(p)) } finally { setTogglingId(undefined) }
  }

  async function handleToggleSquad(botId: number, squadId: number): Promise<void> {
    if (busySquadId === squadId) return
    setBusySquadId(squadId); studio.setError('')
    try { await toggleSquadActor(squadId, botId) } catch (p) { studio.setError(readableError(p)) } finally { setBusySquadId(undefined) }
  }

  async function handleInitMatrix(): Promise<void> {
    if (!isAdmin || initializingMatrix) return
    setInitializingMatrix(true); studio.setError('')
    try {
      for (const bpId of STARTER_BLUEPRINT_IDS) {
        const bp = BOT_BLUEPRINTS.find(item => item.id === bpId)
        if (!bp) continue
        const draft = blueprintToDraft(bp)
        await saveBot({
          teamId: activeTeamId, displayName: draft.name, botRole: draft.botRole,
          botEngine: draft.botEngine, botPrompt: draft.prompt, botConfig: draftToBotConfig(draft),
          triggerMode: 'manual', enabled: true,
        })
      }
      studio.flashNotice(t('已初始化标准研发 4 角色矩阵'))
    } catch (p) { studio.setError(readableError(p)) } finally { setInitializingMatrix(false) }
  }

  const readyRunners = runnerSnapshot.runners.filter(r => r.available).length
  const totalRunners = runnerSnapshot.runners.length || 4

  const headerActions = (
    <div className="flex items-center gap-2">
      <button type="button" className={styles.runnerPill} aria-haspopup="dialog" aria-expanded={runnersOpen} data-active={runnersOpen ? 'true' : undefined} aria-label={t('本机执行引擎诊断')}
        onClick={e => { runnerTriggerRef.current = e.currentTarget; setRunnersOpen(prev => !prev) }}>
        <span className="size-1.5 rounded-full" style={{ background: readyRunners > 0 ? 'var(--success)' : 'var(--muted)' }} />
        <span className="tabular-nums">
          {runnerSnapshot.runtime === 'desktop' ? t('本机引擎 {0}/{1} 就绪', readyRunners, totalRunners) : t('本机引擎')}
        </span>
      </button>
      {isAdmin ? (
        studio.composingCreate ? (
          <button type="button" className={styles.pillBtn} data-active="true" disabled={studio.saving}
            onClick={studio.pauseCreate}>← {t('收起并保留草稿')}</button>
        ) : (
          <button type="button" className={styles.primaryPill} onClick={() => { studio.startCreate(); setMobileDetail(true) }}>
            <Plus className="size-3.5" aria-hidden="true" /><span>{studio.hasPausedCreateDraft ? t('继续新建') : t('新建 Bot')}</span>
          </button>
        )
      ) : null}
    </div>
  )

  return (
    <section aria-labelledby="team-bots-title" className={styles.studioRoot}
      data-workspace-dirty={studio.hasAnyDirty || studio.createDirty ? 'true' : undefined}>
      <h1 id="team-bots-title" tabIndex={-1} className="sr-only">{t('Bot 机器')}</h1>

      {hasWorkspaceHeader ? (
        <WorkspaceHeaderSlot actions={headerActions} />
      ) : (
        <header className={styles.standaloneHeader}>
          {headerActions}
        </header>
      )}

      {studio.error ? <div className="px-4 pt-2"><ErrorLine message={studio.error} /></div> : null}
      {!studio.composingCreate && activeBot && pendingSquads > 0 ? (
        <ErrorLine className="m-2" message={t('Bot 已创建，仍有 {0} 个小团队未加入。', pendingSquads)}
          action={<Button type="button" size="xs" variant="outline" isPending={studio.saving}
            onClick={() => void studio.retrySquads(activeBot.id)}>{t('重试加入')}</Button>} />
      ) : null}
      {studio.notice ? (
        <div role="status" aria-live="polite"
          className="pointer-events-none absolute right-4 top-3 z-40 w-max max-w-[90%] rounded-full border border-border/70 bg-surface px-3.5 py-1.5 text-center text-xs font-medium text-foreground shadow-lg">
          {studio.notice}
        </div>
      ) : null}

      {bots.length === 0 && !studio.composingCreate ? (
        <div className={styles.emptyStage}>
          <div className={styles.emptyAvatars}>
            <BotCharacterAvatar avatar={{ shape: 'chat', color: '#7c8cff', material: 'flat', mood: 'happy' }} mode="live" size={56} />
            <BotCharacterAvatar avatar={{ shape: 'controller', color: '#34d399', material: 'flat' }} mode="live" size={64} />
            <BotCharacterAvatar avatar={{ shape: 'lightbulb', color: '#fb7185', material: 'fluffy', mood: 'happy' }} mode="live" size={64} />
            <BotCharacterAvatar avatar={{ shape: 'shield', color: '#2dd4bf', material: 'flat' }} mode="live" size={56} />
          </div>
          <h2 className="text-base font-semibold">{t('还没有配置 Bot 机器')}</h2>
          <p className="max-w-md text-xs leading-relaxed text-muted">
            {t('每台 Bot 绑定本机 CLI 执行器、专属 3D 形象与执行红线，供小团队与编排流节点直接指派调度。')}
          </p>
          {isAdmin ? (
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
              <button type="button" disabled={initializingMatrix} className={styles.primaryPill} style={{ height: 32, padding: '0 16px' }} onClick={() => void handleInitMatrix()}>
                <Sparkles className="size-3.5" aria-hidden="true" /><span>{t('初始化标准研发 Bot 矩阵')}</span>
              </button>
              <button type="button" className={styles.pillBtn} style={{ height: 32, padding: '0 14px' }}
                onClick={() => { studio.startCreate(studio.hasPausedCreateDraft ? undefined : 'custom'); setMobileDetail(true) }}>
                {studio.hasPausedCreateDraft ? t('继续新建') : t('空白新建')}
              </button>
            </div>
          ) : null}
        </div>
      ) : archetype === 'island' && !studio.composingCreate ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <BotIslandView
            bots={visibleBots} activeBot={activeBot} draft={activeBot ? studio.getDraftFor(activeBot) : undefined} isAdmin={isAdmin}
            isDirty={activeBot ? studio.dirtyBotIds.has(activeBot.id) : false} dirtyBotIds={studio.dirtyBotIds}
            saving={studio.saving} togglingId={togglingId} runnerSnapshot={runnerSnapshot}
            squads={squads} workflows={workflows} query={query} engineFilter={engineFilter}
            busySquadId={busySquadId} polishState={studio.polishState}
            onQueryChange={setQuery} onEngineFilterChange={setEngineFilter}
            onResetFilters={() => { setEngineFilter('all'); setQuery('') }}
            onSelectBot={id => { setSelectedBotId(id); setMobileDetail(true) }}
            onPatchDraft={patch => activeBot && studio.patchBotDraft(activeBot, patch)}
            onSaveActive={() => activeBot && void studio.saveBotDraft(activeBot)}
            onSaveAll={() => void studio.saveAllDrafts()}
            onDiscardActive={() => activeBot && studio.discardBotDraft(activeBot.id)}
            onDiscardAll={studio.discardAllDrafts}
            onToggleEnabled={() => activeBot && void handleToggleBot(activeBot.id, !activeBot.enabled)}
            onDuplicate={() => activeBot && void studio.duplicateBot(activeBot)}
            onOpenRemove={trigger => { if (activeBot) { removeTriggerRef.current = trigger; setRemovingTarget(activeBot) } }}
            onToggleSquad={sqId => activeBot && void handleToggleSquad(activeBot.id, sqId)}
            onRunAiPolish={() => activeBot && void studio.runAiPolish(activeBot)}
            onApplyPolish={() => activeBot && studio.applyPolish(activeBot)}
            onDismissPolish={studio.dismissPolish}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <ListDetailSplit pane={pane} flush seamless mobileDetail={mobileDetail} list={
            <BotDirectory
              pane={pane} allBots={bots} visibleBots={visibleBots} workflows={workflows} activeBotId={activeBot?.id}
              dirtyBotIds={studio.dirtyBotIds} draftsById={studio.draftsById} runnerSnapshot={runnerSnapshot}
              query={query} engineFilter={engineFilter} composingCreate={studio.composingCreate}
              hasPausedCreateDraft={studio.hasPausedCreateDraft} createDraft={studio.createDraft}
              onChangeQuery={setQuery} onChangeEngineFilter={setEngineFilter}
              onSelectBot={id => { if (studio.composingCreate) studio.pauseCreate(); setSelectedBotId(id); setMobileDetail(true) }}
              onResumeDraft={() => { studio.startCreate(); setMobileDetail(true) }}
              onResetFilters={() => { setEngineFilter('all'); setQuery('') }}
            />
          }>
            {studio.composingCreate ? (
              <BotCreatePane
                pane={pane} draft={studio.createDraft} activeBlueprintId={studio.activeBlueprintId}
                initialSquadIds={studio.initialSquadIds} allSquads={squads} runnerSnapshot={runnerSnapshot}
                aiGoal={studio.aiGoal} aiBusy={studio.aiBusy} canUndoAi={studio.canUndoAi} saving={studio.saving} dirty={studio.createDirty}
                onMobileBack={() => setMobileDetail(false)} onChangeDraft={studio.setCreateDraft}
                onApplyBlueprint={studio.applyBlueprint} onChangeAiGoal={studio.setAiGoal}
                onRunAiDraft={() => void studio.runAiDraft()} onUndoAiDraft={studio.undoAiDraft}
                onToggleInitialSquad={sqId => studio.setInitialSquadIds(prev => (prev.includes(sqId) ? prev.filter(x => x !== sqId) : [...prev, sqId]))}
                onDiscard={studio.discardCreate} onSubmit={() => void studio.submitCreate()}
              />
            ) : activeBot ? (
              <BotStudioPane
                pane={pane} bot={activeBot} draft={studio.getDraftFor(activeBot)} isAdmin={isAdmin}
                isDirty={studio.dirtyBotIds.has(activeBot.id)} dirtyCount={studio.dirtyBotIds.size}
                saving={studio.saving} toggling={togglingId === activeBot.id} runnerSnapshot={runnerSnapshot}
                squads={squads} botSquads={squads.filter(s => s.actorIds.includes(activeBot.id))}
                botWorkflows={workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === activeBot.id))}
                busySquadId={busySquadId} polishState={studio.polishState}
                onMobileBack={() => setMobileDetail(false)} onPatchDraft={patch => studio.patchBotDraft(activeBot, patch)}
                onSaveActive={() => void studio.saveBotDraft(activeBot)} onSaveAll={() => void studio.saveAllDrafts()}
                onDiscardActive={() => studio.discardBotDraft(activeBot.id)} onDiscardAll={studio.discardAllDrafts}
                onToggleEnabled={() => void handleToggleBot(activeBot.id, !activeBot.enabled)}
                onDuplicate={() => void studio.duplicateBot(activeBot)}
                onOpenRemove={trigger => { removeTriggerRef.current = trigger; setRemovingTarget(activeBot) }}
                onRunAiPolish={() => void studio.runAiPolish(activeBot)} onApplyPolish={() => studio.applyPolish(activeBot)}
                onDismissPolish={studio.dismissPolish} onToggleSquad={sqId => void handleToggleSquad(activeBot.id, sqId)}
                onNavigateSquad={onOpenSquads} onOpenWorkflow={onOpenWorkflow}
              />
            ) : pane.collapsed ? (
              <div className={styles.detailPane} data-pane-collapsed="true">
                <div className={styles.paneHead}><SeamlessPaneToggle pane={pane} /></div>
              </div>
            ) : null}
          </ListDetailSplit>
        </div>
      )}

      <BotRunnerHealthPopover
        open={runnersOpen} anchor={runnerTriggerRef} runnerSnapshot={runnerSnapshot} refreshing={refreshingRunners}
        onRefresh={() => void refreshRunners()} onClose={() => setRunnersOpen(false)}
      />

      <RemoveBotDialog
        bot={removingTarget}
        usedSquads={removingTarget ? squads.filter(s => s.actorIds.includes(removingTarget.id)) : []}
        usedWorkflows={removingTarget ? workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === removingTarget.id)) : []}
        onConfirm={async id => {
          await removeActor(id)
          if (selectedBotId === id) setSelectedBotId(visibleBots.find(b => b.id !== id)?.id)
        }}
        onDisableInstead={id => toggleBot(id, false)}
        restoreFocus={() => {
          const target = removeTriggerRef.current
          if (target?.isConnected) target.focus({ preventScroll: true })
          else document.getElementById('team-bots-title')?.focus({ preventScroll: true })
        }}
        onClose={() => setRemovingTarget(undefined)}
      />
    </section>
  )
}
