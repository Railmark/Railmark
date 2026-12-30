'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { formatReasoningEffortBadge, normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { composeBotEffectivePrompt, findBuiltinSkill } from '@/lib/cloud/bot-skills-catalog'
import type { BotBlueprint } from '@/lib/cloud/bot-templates'
import type { TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { SeamlessPaneToggle, type ListPane } from '../shared/list-detail-split'
import { BotAvatarPopover } from './bot-avatar-popover'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotContextRail } from './bot-context-rail'
import { BotEditorWell } from './bot-editor-well'
import { BotIdentity } from './bot-identity'
import { toggleGuardInPrompt } from './bot-prompt-guards'
import { BotEngineConfigPopover } from './bot-runtime-popovers'
import { draftToBotConfig, type BotStudioDraft } from './bot-studio-drafts'
import styles from './team-bots-studio.module.scss'

export function BotCreatePane({
  pane, draft, activeBlueprintId, initialSquadIds, allSquads, runnerSnapshot,
  aiGoal, aiBusy, canUndoAi, saving, dirty,
  onMobileBack, onChangeDraft, onApplyBlueprint, onChangeAiGoal, onRunAiDraft,
  onUndoAiDraft, onToggleInitialSquad, onDiscard, onSubmit,
}: {
  pane: ListPane
  draft: BotStudioDraft
  activeBlueprintId: string
  initialSquadIds: number[]
  allSquads: TeamSquad[]
  runnerSnapshot: BotRunnerSnapshot
  aiGoal: string
  aiBusy: boolean
  canUndoAi: boolean
  saving: boolean
  dirty: boolean
  onMobileBack: () => void
  onChangeDraft: (updater: (prev: BotStudioDraft) => BotStudioDraft) => void
  onApplyBlueprint: (bp: BotBlueprint) => void
  onChangeAiGoal: (value: string) => void
  onRunAiDraft: () => void
  onUndoAiDraft: () => void
  onToggleInitialSquad: (squadId: number) => void
  onDiscard: () => void
  onSubmit: () => void
}) {
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [engineCfgOpen, setEngineCfgOpen] = useState(false)
  const [draftAction, setDraftAction] = useState<'discard' | BotBlueprint>()
  const avatarTriggerRef = useRef<HTMLButtonElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const engineTriggerRef = useRef<HTMLElement | null>(null)
  const draftConfig = useMemo(() => draftToBotConfig(draft), [draft])
  const composedPrompt = useMemo(() => composeBotEffectivePrompt(draft.prompt, draftConfig), [draft.prompt, draftConfig])
  const mountedSkills = useMemo(() => [
    ...draft.builtinSkillIds
      .map(id => findBuiltinSkill(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map(s => ({ id: s.id, name: s.shortName, summary: s.summary })),
    ...draft.customSkills.map(s => ({ id: s.id, name: s.name, summary: s.summary })),
  ], [draft.builtinSkillIds, draft.customSkills])
  const modelBadge = [draft.modelOverride.trim() || t('默认模型'), formatReasoningEffortBadge(draft.reasoningEffort)]
    .filter(Boolean).join(' · ')
  const canSubmit = !saving && !aiBusy && Boolean(draft.name.trim())

  useEffect(() => { nameInputRef.current?.focus({ preventScroll: true }) }, [])

  function changeDraft(action: 'discard' | BotBlueprint) {
    if (dirty) setDraftAction(action)
    else if (action === 'discard') onDiscard()
    else onApplyBlueprint(action)
  }

  return (
    <div className={styles.detailPane} data-pane-collapsed={pane.collapsed ? 'true' : undefined} data-overlay-open={avatarOpen || engineCfgOpen || undefined} aria-busy={saving}
      onKeyDown={event => {
        if (!event.defaultPrevented && (event.metaKey || event.ctrlKey) && event.key === 'Enter'
          && canSubmit && !draftAction && !avatarOpen && !engineCfgOpen && !skillsOpen) {
          event.preventDefault()
          onSubmit()
        }
      }}>
      <div className={styles.paneHead}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!pane.desktop ? (
            <button type="button" className={styles.mobileBackBtn} onClick={onMobileBack}>← {t('目录')}</button>
          ) : null}
          {pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
          <button
            ref={avatarTriggerRef}
            type="button"
            className={styles.avatarTrigger}
            aria-label={t('定制新建 Bot 形象')}
            aria-haspopup="dialog" aria-expanded={avatarOpen}
            onClick={() => setAvatarOpen(prev => !prev)}
          >
            <BotCharacterAvatar avatar={draft.avatar} seed={{ name: draft.name, role: draft.botRole, slotKey: draft.slotKey }} mode="live" size={40} />
          </button>
          <BotIdentity
            alwaysEditable
            nameInput={{ ref: nameInputRef, 'aria-label': t('新建 Bot 名称'), placeholder: t('输入 Bot 名称…'), value: draft.name,
              onChange: event => {
                const name = event.currentTarget.value
                onChangeDraft(prev => ({ ...prev, name }))
              } }}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" disabled={saving} className={styles.pillBtn} onClick={() => changeDraft('discard')}>{t('放弃草稿')}</button>
          <button type="button" disabled={!canSubmit} aria-busy={saving || undefined} className={styles.primaryPill} onClick={onSubmit}>
            {t('创建并启用 Bot')}
          </button>
        </div>
      </div>

      <div className={styles.workSheet} data-entering="true">
        <ScrollViewport size={0} className={styles.studioGrid}>
          <ScrollArea className="flex-1 min-w-0 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.promptCol }}>
            <BotEditorWell
              mode="create" isAdmin prompt={draft.prompt} composedPrompt={composedPrompt} mountedSkills={mountedSkills}
              botEngine={draft.botEngine} modelBadge={modelBadge} triggerMode={draft.triggerMode}
              engineCfgOpen={engineCfgOpen} activeBlueprintId={activeBlueprintId}
              aiGoal={aiGoal} aiBusy={aiBusy} canUndoAi={canUndoAi}
              onChangePrompt={prompt => onChangeDraft(prev => ({ ...prev, prompt }))}
              onChangeAiGoal={onChangeAiGoal} onRunAiDraft={onRunAiDraft} onUndoAiDraft={onUndoAiDraft}
              onApplyBlueprint={bp => changeDraft(bp)}
              onOpenEngineCfg={trigger => { engineTriggerRef.current = trigger; setEngineCfgOpen(prev => !prev) }}
              onChangeTriggerMode={triggerMode => onChangeDraft(prev => ({ ...prev, triggerMode }))}
            />
          </ScrollArea>

          <BotContextRail
            capabilities={draft.capabilities} onChangeCapabilities={capabilities => onChangeDraft(prev => ({ ...prev, capabilities }))}
            mode="create" isAdmin botRole={draft.botRole} prompt={draft.prompt}
            builtinSkillIds={draft.builtinSkillIds} customSkills={draft.customSkills} skillsOpen={skillsOpen}
            botSquads={[]} allSquads={allSquads} selectedSquadIds={initialSquadIds} botWorkflows={[]}
            onOpenSkills={() => setSkillsOpen(true)}
            onCloseSkills={() => setSkillsOpen(false)}
            onToggleBuiltinSkill={id => onChangeDraft(prev => ({
              ...prev,
              builtinSkillIds: prev.builtinSkillIds.includes(id)
                ? prev.builtinSkillIds.filter(x => x !== id) : [...prev.builtinSkillIds, id],
            }))}
            onAddCustomSkill={skill => onChangeDraft(prev => ({ ...prev, customSkills: [...prev.customSkills, skill] }))}
            onRemoveCustomSkill={id => onChangeDraft(prev => ({ ...prev, customSkills: prev.customSkills.filter(s => s.id !== id) }))}
            onToggleGuard={guard => onChangeDraft(prev => ({ ...prev, prompt: toggleGuardInPrompt(prev.prompt, guard) }))}
            onToggleInitialSquad={onToggleInitialSquad}
          />
        </ScrollViewport>
      </div>

      <BotAvatarPopover
        open={avatarOpen} anchor={avatarTriggerRef} botName={draft.name.trim() || t('新建 Bot')} avatar={draft.avatar}
        seed={{ name: draft.name, role: draft.botRole, slotKey: draft.slotKey }}
        onChange={avatar => onChangeDraft(prev => ({ ...prev, avatar }))} onClose={() => setAvatarOpen(false)}
      />
      <BotEngineConfigPopover
        open={engineCfgOpen} anchor={engineTriggerRef} botEngine={draft.botEngine}
        modelOverride={draft.modelOverride} reasoningEffort={draft.reasoningEffort} customCommand={draft.customCommand}
        runnerSnapshot={runnerSnapshot}
        onSelectEngine={botEngine => onChangeDraft(prev => ({ ...prev, botEngine, modelOverride: '', reasoningEffort: undefined }))}
        onChangeModelOverride={modelOverride => onChangeDraft(prev => ({
          ...prev, modelOverride,
          reasoningEffort: normalizeReasoningEffortForModel(prev.botEngine, modelOverride, prev.reasoningEffort),
        }))}
        onChangeReasoningEffort={reasoningEffort => onChangeDraft(prev => ({ ...prev, reasoningEffort }))}
        onChangeCustomCommand={customCommand => onChangeDraft(prev => ({ ...prev, customCommand }))}
        onClose={() => setEngineCfgOpen(false)}
      />
      <Dialog open={Boolean(draftAction)} onOpenChange={open => { if (!open) setDraftAction(undefined) }}>
        <DialogContent role="alertdialog" size="sm">
          <DialogHeader>
            <DialogTitle>{draftAction === 'discard' ? t('放弃这份新建草稿？') : t('替换草稿中的配置？')}</DialogTitle>
            <DialogDescription>{draftAction === 'discard'
              ? t('当前填写的配置将被清空。')
              : t('切换模板会替换当前的角色、执行规则和 Skills。')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraftAction(undefined)}>{t('继续编辑')}</Button>
            <Button variant="destructive" onClick={() => {
              setDraftAction(undefined)
              if (draftAction === 'discard') onDiscard()
              else if (draftAction) onApplyBlueprint(draftAction)
            }}>{draftAction === 'discard' ? t('放弃草稿') : t('替换配置')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
