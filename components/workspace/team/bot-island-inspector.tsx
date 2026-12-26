'use client'

import { Check, Copy, RotateCcw, Save, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { formatReasoningEffortBadge, normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { composeBotEffectivePrompt } from '@/lib/cloud/bot-skills-catalog'
import { getBotRoleDisplay, getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
import { BotAnchoredPopover } from './bot-anchored-popover'
import { BotAvatarPopover } from './bot-avatar-popover'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotEditorWell } from './bot-editor-well'
import { BotEngineConfigPopover, BotSquadsPopover } from './bot-runtime-popovers'
import { BotSkillPicker } from './bot-skill-picker'
import { draftToBotConfig, type BotStudioDraft } from './bot-studio-drafts'
import type { StudioPolishState } from './use-bot-studio-state'
import studioStyles from './team-bots-studio.module.scss'
import styles from './team-island.module.scss'

export function BotIslandInspector({
  activeBot, draft, isAdmin, isDirty, saving, togglingId, runnerSnapshot, squads, busySquadId, polishState,
  onPatchDraft, onSaveActive, onDiscardActive, onToggleEnabled, onDuplicate, onOpenRemove, onToggleSquad,
  onRunAiPolish, onApplyPolish, onDismissPolish,
}: {
  activeBot: TeamActor
  draft: BotStudioDraft
  isAdmin: boolean
  isDirty: boolean
  saving: boolean
  togglingId?: number
  runnerSnapshot: BotRunnerSnapshot
  squads: TeamSquad[]
  busySquadId?: number
  polishState: StudioPolishState | null
  onPatchDraft: (patch: Partial<BotStudioDraft>) => void
  onSaveActive: () => void
  onDiscardActive: () => void
  onToggleEnabled: () => void
  onDuplicate: () => void
  onOpenRemove: (trigger: HTMLElement | null) => void
  onToggleSquad: (squadId: number) => void
  onRunAiPolish: () => void
  onApplyPolish: () => void
  onDismissPolish: () => void
}) {
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [engineCfgOpen, setEngineCfgOpen] = useState(false)
  const [squadsOpen, setSquadsOpen] = useState(false)
  const [skillsOpen, setSkillsOpen] = useState(false)
  const avatarAnchor = useRef<HTMLButtonElement>(null)
  const engineAnchor = useRef<HTMLElement | null>(null)
  const squadsAnchor = useRef<HTMLButtonElement>(null)
  const skillsAnchor = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setAvatarOpen(false); setEngineCfgOpen(false); setSquadsOpen(false); setSkillsOpen(false)
  }, [activeBot.id])

  const draftConfig = useMemo(() => draftToBotConfig(draft), [draft])
  const composedPrompt = useMemo(() => composeBotEffectivePrompt(draft.prompt, draftConfig), [draft.prompt, draftConfig])
  const botSquads = useMemo(() => squads.filter(s => s.actorIds.includes(activeBot.id)), [squads, activeBot.id])
  const selectedSquadIds = useMemo(() => new Set(botSquads.map(s => s.id)), [botSquads])
  const detectedRunner = runnerSnapshot.runners.find(r => r.id === draft.botEngine)
  const isUnready = runnerSnapshot.runtime === 'desktop' && draft.botEngine !== 'grok' && draft.botEngine !== 'custom' && !detectedRunner?.available
  const modelBadge = [draft.modelOverride.trim() || detectedRunner?.detectedModel || t('默认模型'), formatReasoningEffortBadge(draft.reasoningEffort)].filter(Boolean).join(' · ')
  const showPolish = polishState && polishState.botId === activeBot.id
  const skillCount = getBotSkillNames(draftConfig).length

  return (
    <FloatingInspectorTray
      ariaLabel={t('Bot 检视与编辑')}
      flush
      fillHeight
      header={
        <div className={styles.inspectorHead}>
          <div className={styles.inspectorTitleGroup}>
            <button ref={avatarAnchor} type="button" className={studioStyles.avatarTrigger}
              aria-label={t('定制 Bot 3D 形象')} onClick={() => setAvatarOpen(prev => !prev)}>
              <BotCharacterAvatar avatar={draft.avatar}
                seed={{ id: activeBot.id, name: draft.name, role: draft.botRole, slotKey: draft.slotKey }}
                mode="live" size={26} disabled={!activeBot.enabled} />
            </button>
            <input aria-label={t('Bot 名称')} readOnly={!isAdmin} value={draft.name}
              onChange={e => onPatchDraft({ name: e.target.value })}
              className="min-w-0 flex-1 rounded-full bg-transparent px-2 py-0.5 text-[13.5px] font-semibold text-foreground outline-none focus:bg-[var(--surface-lane)] focus-visible:ring-2 focus-visible:ring-[var(--focus)]" />
          </div>
          {isAdmin && (
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" disabled={togglingId === activeBot.id} className={styles.statusPill}
                data-tone={activeBot.enabled ? 'ok' : 'off'} onClick={onToggleEnabled}>
                {activeBot.enabled ? t('已启用') : t('已停用')}
              </button>
              <button type="button" className={studioStyles.iconPill} aria-label={t('复制副本')} title={t('复制副本')} onClick={onDuplicate}>
                <Copy className="size-3.5" aria-hidden />
              </button>
              <button type="button" className={studioStyles.dangerIconPill} aria-label={t('移除 Bot')} title={t('移除 Bot')}
                onClick={e => onOpenRemove(e.currentTarget)}>
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </div>
          )}
        </div>
      }
      footer={isDirty && isAdmin ? (
        <div className="flex w-full items-center justify-between gap-2">
          <span className="truncate text-[11px] font-medium text-warning">{t('有未保存修改')}</span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={onDiscardActive}>
              <RotateCcw className="size-3" aria-hidden />{t('恢复原值')}
            </Button>
            <Button type="button" size="xs" className="rounded-full" isPending={saving}
              disabled={!draft.name.trim()} title={!draft.name.trim() ? t('Bot 名称不能为空') : undefined}
              onClick={onSaveActive}>
              <Save className="size-3" aria-hidden />{t('保存')}
            </Button>
          </div>
        </div>
      ) : undefined}
    >
      <div className={styles.botInspectorCol}>
        <div className={styles.botMetaStrip}>
          <button ref={squadsAnchor} type="button" className={styles.statusPill} onClick={() => setSquadsOpen(prev => !prev)}>
            {t('所属小团队')} ({botSquads.length})
          </button>
          <button ref={skillsAnchor} type="button" className={styles.statusPill}
            data-tone={skillCount ? 'accent' : undefined} aria-haspopup="dialog" aria-expanded={skillsOpen}
            onClick={() => setSkillsOpen(prev => !prev)}>
            Skills ({skillCount})
          </button>
          <span className="truncate text-[11px] text-muted">{getBotRoleDisplay(activeBot)}</span>
        </div>

        {showPolish ? (
          <div className={studioStyles.aiPolishBand} role="region" aria-label={t('AI 润色建议')} style={{ margin: '8px 10px 0', borderRadius: 12 }}>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-soft-foreground">
                <Sparkles className="size-3.5" aria-hidden="true" />
                {polishState.loading ? t('正在推演润色建议…') : t('AI 润色建议')}
              </span>
              {!polishState.loading ? (
                <div className="flex items-center gap-1.5">
                  <button type="button" className={studioStyles.pillBtn} onClick={onDismissPolish}>{t('保留原文')}</button>
                  <button type="button" className={studioStyles.primaryPill} style={{ height: 26, padding: '0 10px' }} onClick={onApplyPolish}>
                    <Check className="size-3" aria-hidden="true" />{t('应用润色结果')}
                  </button>
                </div>
              ) : null}
            </div>
            {!polishState.loading ? (
              <>
                {polishState.fallbackNotice ? (
                  <p className="rounded-lg bg-[var(--warning-soft)] px-2 py-1 text-[11px] font-medium text-[var(--warning-soft-foreground)]">{polishState.fallbackNotice}</p>
                ) : null}
                <p className="text-[11px] text-muted">{polishState.summary}</p>
                <div className={studioStyles.polishDiff}>
                  <div className={studioStyles.diffDel}><span>−</span><span className="truncate">{polishState.beforeSnippet}</span></div>
                  <div className={studioStyles.diffAdd}><span>+</span><span className="line-clamp-2">{polishState.afterPrompt.replace(draft.prompt.trim(), '').trim() || polishState.afterPrompt}</span></div>
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col">
          <BotEditorWell
            embedded compactPod isAdmin={isAdmin} prompt={draft.prompt} composedPrompt={composedPrompt}
            botEngine={draft.botEngine} modelBadge={modelBadge} triggerMode={draft.triggerMode}
            isUnready={isUnready} engineCfgOpen={engineCfgOpen} polishing={Boolean(showPolish && polishState.loading)}
            onChangePrompt={value => onPatchDraft({ prompt: value })}
            onRunAiPolish={onRunAiPolish}
            onOpenEngineCfg={trigger => { engineAnchor.current = trigger; setEngineCfgOpen(prev => !prev) }}
            onChangeTriggerMode={triggerMode => onPatchDraft({ triggerMode })}
          />
        </div>
      </div>

      <BotAvatarPopover
        open={avatarOpen} anchor={avatarAnchor} botName={draft.name} avatar={draft.avatar}
        seed={{ id: activeBot.id, name: draft.name, role: draft.botRole, slotKey: draft.slotKey }}
        onChange={avatar => onPatchDraft({ avatar })} onClose={() => setAvatarOpen(false)}
      />
      <BotEngineConfigPopover
        open={engineCfgOpen} anchor={engineAnchor} botEngine={draft.botEngine} modelOverride={draft.modelOverride}
        reasoningEffort={draft.reasoningEffort} customCommand={draft.customCommand} runnerSnapshot={runnerSnapshot}
        onSelectEngine={botEngine => onPatchDraft({ botEngine, reasoningEffort: normalizeReasoningEffortForModel(botEngine, draft.modelOverride, draft.reasoningEffort) })}
        onChangeModelOverride={modelOverride => onPatchDraft({ modelOverride })}
        onChangeReasoningEffort={reasoningEffort => onPatchDraft({ reasoningEffort })}
        onChangeCustomCommand={customCommand => onPatchDraft({ customCommand })}
        onClose={() => setEngineCfgOpen(false)}
      />
      <BotSquadsPopover
        open={squadsOpen} anchor={squadsAnchor} botName={draft.name} squads={squads}
        selectedSquadIds={selectedSquadIds} busySquadId={busySquadId}
        onToggleSquad={onToggleSquad} onClose={() => setSquadsOpen(false)}
      />
      <BotAnchoredPopover open={skillsOpen} anchor={skillsAnchor} placement="bottom end"
        onClose={() => setSkillsOpen(false)} label={t('挂载 Skills 与社区检索')} className="w-[380px] max-w-[92vw] p-3">
        <BotSkillPicker
          botRole={draft.botRole} builtinSkillIds={draft.builtinSkillIds} customSkills={draft.customSkills}
          onToggleBuiltin={id => onPatchDraft({
            builtinSkillIds: draft.builtinSkillIds.includes(id)
              ? draft.builtinSkillIds.filter(x => x !== id)
              : [...draft.builtinSkillIds, id],
          })}
          onAddCustom={skill => onPatchDraft({ customSkills: [...draft.customSkills, skill] })}
          onRemoveCustom={id => onPatchDraft({ customSkills: draft.customSkills.filter(s => s.id !== id) })}
          closeAction={
            <button type="button" className={studioStyles.iconPill} aria-label={t('收起')} onClick={() => setSkillsOpen(false)}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          }
        />
      </BotAnchoredPopover>
    </FloatingInspectorTray>
  )
}
