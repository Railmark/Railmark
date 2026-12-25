'use client'

import { Copy, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { formatReasoningEffortBadge, normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { composeBotEffectivePrompt } from '@/lib/cloud/bot-skills-catalog'
import { BOT_ENGINE_META } from '@/lib/cloud/bot-templates'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { SeamlessPaneToggle, type ListPane } from '../shared/list-detail-split'
import { BotAvatarPopover } from './bot-avatar-popover'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotContextRail } from './bot-context-rail'
import { BotEditorWell } from './bot-editor-well'
import { BotIdentity } from './bot-identity'
import { toggleGuardInPrompt } from './bot-prompt-guards'
import { BotEngineConfigPopover, BotSquadsPopover } from './bot-runtime-popovers'
import { draftToBotConfig, type BotStudioDraft } from './bot-studio-drafts'
import type { StudioPolishState } from './use-bot-studio-state'
import styles from './team-bots-studio.module.scss'


export function BotStudioPane({
  pane, bot, draft, isAdmin, isDirty, dirtyCount, saving, toggling, runnerSnapshot,
  squads, botSquads, botWorkflows, busySquadId, polishState,
  onMobileBack, onPatchDraft, onSaveActive, onSaveAll, onDiscardActive, onDiscardAll,
  onToggleEnabled, onDuplicate, onOpenRemove, onRunAiPolish, onApplyPolish, onDismissPolish,
  onToggleSquad, onNavigateSquad, onOpenWorkflow,
}: {
  pane: ListPane
  bot: TeamActor
  draft: BotStudioDraft
  isAdmin: boolean
  isDirty: boolean
  dirtyCount: number
  saving: boolean
  toggling: boolean
  runnerSnapshot: BotRunnerSnapshot
  squads: TeamSquad[]
  botSquads: TeamSquad[]
  botWorkflows: TeamWorkflow[]
  busySquadId?: number
  polishState: StudioPolishState | null
  onMobileBack: () => void
  onPatchDraft: (patch: Partial<BotStudioDraft>) => void
  onSaveActive: () => void
  onSaveAll: () => void
  onDiscardActive: () => void
  onDiscardAll: () => void
  onToggleEnabled: () => void
  onDuplicate: () => void
  onOpenRemove: (trigger: HTMLElement | null) => void
  onRunAiPolish: () => void
  onApplyPolish: () => void
  onDismissPolish: () => void
  onToggleSquad: (squadId: number) => void
  onNavigateSquad?: (squadId?: number) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
}) {
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [engineCfgOpen, setEngineCfgOpen] = useState(false)
  const [squadsOpen, setSquadsOpen] = useState(false)
  const [copiedInstall, setCopiedInstall] = useState(false)

  const avatarAnchor = useRef<HTMLButtonElement>(null)
  const engineTriggerRef = useRef<HTMLElement | null>(null)
  const squadsTriggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setAvatarOpen(false); setEngineCfgOpen(false); setSquadsOpen(false)
  }, [bot.id])

  const draftConfig = useMemo(() => draftToBotConfig(draft), [draft])
  const composedPrompt = useMemo(() => composeBotEffectivePrompt(draft.prompt, draftConfig), [draft.prompt, draftConfig])
  const engineMeta = BOT_ENGINE_META[draft.botEngine]
  const detectedRunner = runnerSnapshot.runners.find(r => r.id === draft.botEngine)
  const isUnready = runnerSnapshot.runtime === 'desktop' && draft.botEngine !== 'grok' && draft.botEngine !== 'custom' && !detectedRunner?.available
  const modelBadge = [draft.modelOverride.trim() || detectedRunner?.detectedModel || t('默认模型'), formatReasoningEffortBadge(draft.reasoningEffort)].filter(Boolean).join(' · ')
  const showDirtyBar = isDirty || dirtyCount > 0
  const showPolish = polishState && polishState.botId === bot.id
  const selectedSquadIds = useMemo(() => new Set(botSquads.map(s => s.id)), [botSquads])
  const installCmd = draft.botEngine === 'gemini' ? 'npm install -g @google/gemini-cli' : ''

  async function handleCopyInstall(): Promise<void> {
    if (!installCmd) return
    await copyToClipboard(installCmd); setCopiedInstall(true)
    window.setTimeout(() => setCopiedInstall(false), 1600)
  }

  return (
    <div className={styles.detailPane} data-pane-collapsed={pane.collapsed ? 'true' : undefined} data-overlay-open={avatarOpen || engineCfgOpen || squadsOpen || undefined}>
      <div className={styles.paneHead}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!pane.desktop ? (
            <button type="button" className={styles.mobileBackBtn} onClick={onMobileBack}>← {t('目录')}</button>
          ) : null}
          {pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
          <button ref={avatarAnchor} type="button" disabled={!isAdmin} className={styles.avatarTrigger} aria-label={t('定制 Bot 3D 形象')} title={t('定制 Bot 3D 形象')}
            aria-haspopup="dialog" aria-expanded={avatarOpen}
            onClick={() => setAvatarOpen(prev => !prev)}>
            <BotCharacterAvatar avatar={draft.avatar} seed={{ id: bot.id, name: draft.name, role: draft.botRole, slotKey: draft.slotKey }} mode="live" size={32} disabled={!bot.enabled} />
          </button>
          <BotIdentity
            key={bot.id}
            nameInput={{ 'aria-label': t('Bot 名称'), value: draft.name, readOnly: !isAdmin,
              onChange: event => onPatchDraft({ name: event.target.value }) }}
            onRevertName={name => onPatchDraft({ name })}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" disabled={!isAdmin || toggling} className={styles.pillBtn} onClick={onToggleEnabled}>
            <span className="size-1.5 rounded-full" style={{ background: bot.enabled ? 'var(--success)' : 'var(--muted)' }} />
            <span>{bot.enabled ? t('已启用') : t('已停用')}</span>
          </button>
          {isAdmin ? (
            <>
              <button type="button" disabled={saving} className={`${styles.pillBtn} ${styles.duplicateBot}`}
                aria-label={t('复制副本')} title={t('复制副本')} onClick={onDuplicate}>
                <Copy className="size-3.5" aria-hidden="true" /><span>{t('复制副本')}</span>
              </button>
              <button type="button" className={styles.dangerIconPill} aria-label={t('移除 Bot')} title={t('移除 Bot')} onClick={e => onOpenRemove(e.currentTarget)}>
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {isUnready ? (
        <div className={styles.degradedBanner} role="status">
          <span>{t('本机未检测到 {0} 可执行文件，该 Bot 暂无法本地调度', engineMeta.label)}</span>
          <div className="flex items-center gap-1.5">
            {installCmd ? (
              <button type="button" className={styles.pillBtn} data-tone="amber" style={{ height: 24 }} onClick={() => void handleCopyInstall()}>
                {copiedInstall ? t('已复制') : t('复制安装命令')}
              </button>
            ) : null}
            {isAdmin ? (
              <button type="button" className={styles.pillBtn} style={{ height: 24 }}
                onClick={e => { engineTriggerRef.current = e.currentTarget; setEngineCfgOpen(true) }}>
                {t('切换引擎')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className={styles.workSheet}>
        {showPolish ? (
          <section className={styles.aiPolishBand} aria-label={t('AI 润色建议')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--accent-soft-foreground)]">✦ {t('AI 润色建议')}</span>
                {polishState.fallbackNotice ? (
                  <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-soft-foreground)]">{polishState.fallbackNotice}</span>
                ) : null}
                <span className="text-[11.5px] text-muted">{polishState.loading ? t('正在推演结构化规则优化…') : polishState.summary}</span>
              </div>
              {!polishState.loading ? (
                <div className="flex items-center gap-1.5">
                  <button type="button" className={styles.pillBtn} style={{ height: 25 }} onClick={onDismissPolish}>{t('保留原文')}</button>
                  <button type="button" className={styles.primaryPill} style={{ height: 25, fontSize: 11.5 }} onClick={onApplyPolish}>✓ {t('应用润色结果')}</button>
                </div>
              ) : null}
            </div>
            {!polishState.loading ? (
              <div className={styles.polishDiff}>
                <div className={styles.diffDel}><span>−</span><span className="truncate">{polishState.beforeSnippet}</span></div>
                <div className={styles.diffAdd}>
                  <span>+</span>
                  <span className="truncate">{polishState.afterPrompt.split('\n').find(l => l.trim().startsWith('- ')) ?? polishState.afterPrompt.slice(0, 88)}</span>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        <ScrollViewport size={0} className={styles.studioGrid}>
          <ScrollArea className="flex-1 min-w-0 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.promptCol }}>
            <BotEditorWell
              mode="studio"
              isAdmin={isAdmin}
              prompt={draft.prompt}
              composedPrompt={composedPrompt}
              botEngine={draft.botEngine}
              modelBadge={modelBadge}
              triggerMode={draft.triggerMode}
              isUnready={isUnready}
              engineCfgOpen={engineCfgOpen}
              polishing={Boolean(showPolish && polishState.loading)}
              onChangePrompt={prompt => onPatchDraft({ prompt })}
              onRunAiPolish={onRunAiPolish}
              onOpenEngineCfg={trigger => { engineTriggerRef.current = trigger; setEngineCfgOpen(prev => !prev) }}
              onChangeTriggerMode={triggerMode => onPatchDraft({ triggerMode })}
            />
          </ScrollArea>

          <BotContextRail
            mode="studio" isAdmin={isAdmin} botRole={draft.botRole} prompt={draft.prompt}
            builtinSkillIds={draft.builtinSkillIds} customSkills={draft.customSkills} skillsOpen={skillsOpen}
            botSquads={botSquads} botWorkflows={botWorkflows}
            onOpenSkills={() => setSkillsOpen(true)}
            onCloseSkills={() => setSkillsOpen(false)}
            onToggleBuiltinSkill={id => onPatchDraft({
              builtinSkillIds: draft.builtinSkillIds.includes(id)
                ? draft.builtinSkillIds.filter(x => x !== id) : [...draft.builtinSkillIds, id],
            })}
            onAddCustomSkill={skill => onPatchDraft({ customSkills: [...draft.customSkills, skill] })}
            onRemoveCustomSkill={id => onPatchDraft({ customSkills: draft.customSkills.filter(s => s.id !== id) })}
            onToggleGuard={guard => onPatchDraft({ prompt: toggleGuardInPrompt(draft.prompt, guard) })}
            onOpenSquadsPopover={trigger => { squadsTriggerRef.current = trigger; setSquadsOpen(prev => !prev) }}
            onNavigateSquad={onNavigateSquad}
            onOpenWorkflow={onOpenWorkflow}
          />
        </ScrollViewport>
      </div>

      {showDirtyBar && isAdmin ? (
        <footer className={styles.bottomBar}>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <i className={styles.dirtyDot} aria-hidden="true" />
            <span>{isDirty ? t('「{0}」有未保存修改', draft.name.trim() || bot.displayName) : t('其他 {0} 台 Bot 含未保存草稿', dirtyCount)}</span>
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={saving} className={styles.pillBtn} onClick={isDirty ? onDiscardActive : onDiscardAll}>
              {isDirty ? t('恢复原值') : t('恢复全部草稿')}
            </button>
            <button type="button" disabled={saving || (isDirty && !draft.name.trim())} className={styles.primaryPill} onClick={isDirty ? onSaveActive : onSaveAll}>
              {isDirty ? t('保存修改 (⌘S)') : t('保存全部 (⌘S)')}
            </button>
          </div>
        </footer>
      ) : null}

      <BotAvatarPopover
        open={avatarOpen} anchor={avatarAnchor} botName={draft.name.trim() || bot.displayName} avatar={draft.avatar}
        seed={{ id: bot.id, name: draft.name, role: draft.botRole, slotKey: draft.slotKey }}
        onChange={avatar => onPatchDraft({ avatar })} onClose={() => setAvatarOpen(false)}
      />
      <BotEngineConfigPopover
        open={engineCfgOpen} anchor={engineTriggerRef} botEngine={draft.botEngine}
        modelOverride={draft.modelOverride} reasoningEffort={draft.reasoningEffort} customCommand={draft.customCommand}
        runnerSnapshot={runnerSnapshot}
        onSelectEngine={botEngine => onPatchDraft({ botEngine, modelOverride: '', reasoningEffort: undefined })}
        onChangeModelOverride={modelOverride => onPatchDraft({
          modelOverride,
          reasoningEffort: normalizeReasoningEffortForModel(draft.botEngine, modelOverride, draft.reasoningEffort),
        })}
        onChangeReasoningEffort={reasoningEffort => onPatchDraft({ reasoningEffort })}
        onChangeCustomCommand={customCommand => onPatchDraft({ customCommand })}
        onClose={() => setEngineCfgOpen(false)}
      />
      <BotSquadsPopover
        open={squadsOpen} anchor={squadsTriggerRef} botName={draft.name.trim() || bot.displayName} squads={squads}
        selectedSquadIds={selectedSquadIds} busySquadId={busySquadId}
        onToggleSquad={onToggleSquad} onClose={() => setSquadsOpen(false)}
      />
    </div>
  )
}
