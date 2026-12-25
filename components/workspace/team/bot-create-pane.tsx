'use client'

import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { formatReasoningEffortBadge, normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { BOT_BLUEPRINTS, type BotBlueprint } from '@/lib/cloud/bot-templates'
import type { TeamSquad } from '@/lib/cloud/types'
import { BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { SeamlessPaneToggle, type ListPane } from '../shared/list-detail-split'
import { BotAvatarPopover } from './bot-avatar-popover'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotContextRail } from './bot-context-rail'
import { BotEditorWell } from './bot-editor-well'
import { BotIdentity } from './bot-identity'
import { toggleGuardInPrompt } from './bot-prompt-guards'
import { BotEngineConfigPopover } from './bot-runtime-popovers'
import type { BotStudioDraft } from './bot-studio-drafts'
import styles from './team-bots-studio.module.scss'

const QUICK_BLUEPRINTS = BOT_BLUEPRINTS.filter(bp => !bp.slotKey)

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
            <BotCharacterAvatar avatar={draft.avatar} seed={{ name: draft.name, role: draft.botRole, slotKey: draft.slotKey }} mode="live" size={30} />
          </button>
          <BotIdentity
            alwaysEditable
            nameInput={{ ref: nameInputRef, 'aria-label': t('新建 Bot 名称'), placeholder: t('输入 Bot 名称…'), value: draft.name,
              onChange: event => {
                const name = event.currentTarget.value
                onChangeDraft(prev => ({ ...prev, name }))
              } }}
            role={draft.botRole} roleLabel={draft.roleLabel || BOT_ROLE_PRESETS[draft.botRole].label} roleDisabled={saving || aiBusy}
            onRoleChange={botRole => onChangeDraft(prev => ({ ...prev, botRole, roleLabel: BOT_ROLE_PRESETS[botRole].label }))}
          />
        </div>
        <span className="hidden text-[11.5px] text-muted md:inline">{t('可切到左侧其他 Bot 对照配置，草稿在此页保留')}</span>
      </div>

      <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.createSheet }}>
        <div className={styles.blueprintBar}>
          <span className="text-[11.5px] text-muted">{t('快速模板：')}</span>
          {QUICK_BLUEPRINTS.map(bp => (
            <button key={bp.id} type="button" className={styles.pillBtn} style={{ height: 25 }}
              disabled={saving || aiBusy} aria-pressed={activeBlueprintId === bp.id}
              data-active={activeBlueprintId === bp.id ? 'true' : undefined} onClick={() => changeDraft(bp)}>
              {bp.label}
            </button>
          ))}
        </div>

        <div className={styles.workSheet} data-entering="true">
          <div className={styles.aiAssistBand}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--accent-soft-foreground)]">✦ {t('AI 一句话草拟角色、挂载 Skills 与结构化红线')}</span>
              {canUndoAi ? (
                <button type="button" className="text-[11px] text-[var(--accent-soft-foreground)] underline" onClick={onUndoAiDraft}>{t('撤销填充')}</button>
              ) : null}
            </div>
            <textarea
              aria-label={t('用自然语言描述 Bot 职责')}
              rows={2}
              className="w-full resize-none border-0 bg-transparent text-xs leading-relaxed text-foreground outline-none placeholder:text-muted"
              placeholder={t('例如：创建一个审查 Go 并发锁竞争与慢查询红线的只读审计 Bot…')}
              value={aiGoal}
              onChange={e => onChangeAiGoal(e.target.value)}
              onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); onRunAiDraft() } }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-muted">{t('支持角色身份、推荐 Skills 与结构化红线一键推演')}</span>
              <button type="button" disabled={aiBusy || !aiGoal.trim()} className={styles.pillBtn} data-active="true" style={{ height: 26 }} onClick={onRunAiDraft}>
                <Sparkles className="size-3" aria-hidden="true" />
                <span>{aiBusy ? t('正在推演…') : t('智能推演配置')}</span>
              </button>
            </div>
          </div>

          <div className={styles.studioGrid}>
            <ScrollArea className="flex-1 min-w-0 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.promptCol }}>
              <BotEditorWell
                mode="create" isAdmin prompt={draft.prompt} botEngine={draft.botEngine}
                modelBadge={modelBadge} triggerMode={draft.triggerMode} engineCfgOpen={engineCfgOpen}
                onChangePrompt={prompt => onChangeDraft(prev => ({ ...prev, prompt }))}
                onOpenEngineCfg={trigger => { engineTriggerRef.current = trigger; setEngineCfgOpen(prev => !prev) }}
                onChangeTriggerMode={triggerMode => onChangeDraft(prev => ({ ...prev, triggerMode }))}
              />
            </ScrollArea>

            <BotContextRail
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
          </div>
        </div>
      </ScrollArea>

      <footer className={styles.bottomBar}>
        <span className="text-[11.5px] text-muted">{t('新建完成后将自动启用并可立即在编排流节点中指派')}</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={saving} className={styles.pillBtn} onClick={() => changeDraft('discard')}>{t('放弃草稿')}</button>
          <Button type="button" disabled={!canSubmit} isPending={saving} onClick={onSubmit}>{t('创建并启用 Bot')}</Button>
        </div>
      </footer>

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
