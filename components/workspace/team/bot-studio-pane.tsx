'use client'

import { Label } from '@heroui/react/label'
import { Switch } from '@heroui/react/switch'
import { Tip } from '@/components/ui/tip'
import { Copy, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { formatReasoningEffortBadge, normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { composeBotEffectivePrompt, findBuiltinSkill } from '@/lib/cloud/bot-skills-catalog'
import { BOT_ENGINE_META, type BotBlueprint } from '@/lib/cloud/bot-templates'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { BotEngine, TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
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
  const mountedSkills = useMemo(() => [
    ...draft.builtinSkillIds
      .map(id => findBuiltinSkill(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map(s => ({ id: s.id, name: s.shortName, summary: s.summary })),
    ...draft.customSkills.map(s => ({ id: s.id, name: s.name, summary: s.summary })),
  ], [draft.builtinSkillIds, draft.customSkills])
  const engineMeta = BOT_ENGINE_META[draft.botEngine]
  const detectedRunner = runnerSnapshot.runners.find(r => r.id === draft.botEngine)
  const isUnready = runnerSnapshot.runtime === 'desktop' && draft.botEngine !== 'grok' && draft.botEngine !== 'custom' && !detectedRunner?.available
  const fallbackRunner = isUnready
    ? runnerSnapshot.runners.find(r => r.available && r.id !== draft.botEngine && r.id in BOT_ENGINE_META)
    : undefined
  const fallbackEngine = fallbackRunner?.id as BotEngine | undefined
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

  function handleApplyBlueprint(bp: BotBlueprint): void {
    onPatchDraft({
      botRole: bp.botRole,
      roleLabel: bp.roleLabel || BOT_ROLE_PRESETS[bp.botRole].label,
      prompt: bp.defaultPrompt,
      builtinSkillIds: [...bp.builtinSkillIds],
    })
  }

  function handleAppendBlueprint(bp: BotBlueprint): void {
    const base = draft.prompt.trim()
    const nextPrompt = base ? `${base}\n\n${bp.defaultPrompt.trim()}` : bp.defaultPrompt.trim()
    onPatchDraft({ prompt: nextPrompt })
  }

  return (
    <div className={styles.detailPane} data-pane-collapsed={pane.collapsed ? 'true' : undefined} data-overlay-open={avatarOpen || engineCfgOpen || squadsOpen || undefined}>
      <div className={styles.paneHead}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!pane.desktop ? (
            <button type="button" className={styles.mobileBackBtn} onClick={onMobileBack}>← {t('目录')}</button>
          ) : null}
          {pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
          <Tip content={t('定制 Bot 3D 形象')}><button ref={avatarAnchor} type="button" disabled={!isAdmin} className={styles.avatarTrigger} aria-label={t('定制 Bot 3D 形象')}
            aria-haspopup="dialog" aria-expanded={avatarOpen}
            onClick={() => setAvatarOpen(prev => !prev)}>
            <BotCharacterAvatar avatar={draft.avatar} seed={{ id: bot.id, name: draft.name, role: draft.botRole, slotKey: draft.slotKey }} mode="live" size={40} disabled={!bot.enabled} />
          </button></Tip>
          <BotIdentity
            key={bot.id}
            nameInput={{ 'aria-label': t('AI 助手名称'), value: draft.name, readOnly: !isAdmin,
              onChange: event => onPatchDraft({ name: event.target.value }) }}
            onRevertName={name => onPatchDraft({ name })}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {showDirtyBar && isAdmin ? (
            <>
              <span className="hidden items-center gap-1.5 text-[11.5px] text-muted xl:inline-flex">
                <i className={styles.dirtyDot} aria-hidden="true" />
                <span>{isDirty ? t('未保存修改') : t('其他 {0} 台未保存', dirtyCount)}</span>
              </span>
              <button type="button" disabled={saving} className={styles.pillBtn} onClick={isDirty ? onDiscardActive : onDiscardAll}>
                {isDirty ? t('恢复原值') : t('恢复全部草稿')}
              </button>
              <button type="button" disabled={saving || (isDirty && !draft.name.trim())} className={styles.primaryPill} onClick={isDirty ? onSaveActive : onSaveAll}>
                {isDirty ? t('保存修改 (⌘S)') : t('保存全部 (⌘S)')}
              </button>
              <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            </>
          ) : null}
          <Switch
            size="sm"
            isSelected={bot.enabled}
            isDisabled={!isAdmin || toggling}
            className="shrink-0"
            onChange={() => onToggleEnabled()}
          >
            <Switch.Content className="inline-flex cursor-pointer items-center gap-1.5">
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label className="cursor-pointer select-none text-[11.5px] font-medium text-muted">
                {bot.enabled ? t('已启用') : t('已停用')}
              </Label>
            </Switch.Content>
          </Switch>
          {isAdmin ? (
            <>
              <Tip content={t('复制副本')}><button type="button" disabled={saving} className={`${styles.pillBtn} ${styles.duplicateBot}`}
                aria-label={t('复制副本')} onClick={onDuplicate}>
                <Copy className="size-3.5" aria-hidden="true" /><span>{t('复制副本')}</span>
              </button></Tip>
              <Tip content={t('移除 AI 助手')}><button type="button" className={styles.dangerIconPill} aria-label={t('移除 AI 助手')} onClick={e => onOpenRemove(e.currentTarget)}>
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button></Tip>
            </>
          ) : null}
        </div>
      </div>

      {isUnready ? (
        <div className={styles.degradedBanner} role="status">
          <span>{t('本机未检测到 {0} 可执行文件，该 AI 助手暂无法本地运行', engineMeta.label)}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {isAdmin && fallbackEngine ? (
              <button type="button" className={styles.pillBtn} style={{ height: 24 }}
                onClick={() => onPatchDraft({ botEngine: fallbackEngine, modelOverride: '', reasoningEffort: undefined })}>
                {t('切换至本机 {0}', BOT_ENGINE_META[fallbackEngine].label)}
              </button>
            ) : null}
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
        <ScrollViewport size={0} className={styles.studioGrid}>
          <ScrollArea className="flex-1 min-w-0 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.promptCol }}>
            <BotEditorWell
              mode="studio"
              isAdmin={isAdmin}
              prompt={draft.prompt}
              composedPrompt={composedPrompt}
              mountedSkills={mountedSkills}
              botEngine={draft.botEngine}
              modelBadge={modelBadge}
              triggerMode={draft.triggerMode}
              isUnready={isUnready}
              engineCfgOpen={engineCfgOpen}
              polishState={showPolish ? polishState : null}
              onChangePrompt={prompt => onPatchDraft({ prompt })}
              onRunAiPolish={onRunAiPolish}
              onApplyPolish={onApplyPolish}
              onDismissPolish={onDismissPolish}
              onApplyBlueprint={handleApplyBlueprint}
              onAppendBlueprint={handleAppendBlueprint}
              onOpenEngineCfg={trigger => { engineTriggerRef.current = trigger; setEngineCfgOpen(prev => !prev) }}
              onChangeTriggerMode={triggerMode => onPatchDraft({ triggerMode })}
            />
          </ScrollArea>

          <BotContextRail
            capabilities={draft.capabilities} onChangeCapabilities={capabilities => onPatchDraft({ capabilities })}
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
