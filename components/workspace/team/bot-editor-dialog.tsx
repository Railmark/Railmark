'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ChevronLeft, ChevronRight, GitFork } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import type { SaveBotInput, TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { cn, readableError } from '@/lib/utils'
import { DiscardChangesDialog } from '@/components/editors/discard-changes-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'
import { Separator } from '@/components/ui/separator'
import { BotAiAssistBar } from './bot-ai-assist'
import { BotBlueprintStrip, BotPromptStep } from './bot-editor-parts'
import { BotRunnerFields } from './bot-runner-fields'
import { BotSkillPicker } from './bot-skill-picker'
import { BotStepper, type BotEditorStep } from './bot-stepper'
import stepStyles from './bot-stepper.module.scss'
import { useBotEditorForm } from './use-bot-editor-form'
import { BotCapabilities } from './bot-capabilities'

export function BotEditorDialog({
  open,
  teamId,
  bot,
  usedSquads = [],
  usedWorkflows = [],
  runnerSnapshot,
  refreshingRunners = false,
  onRefreshRunners,
  onSave,
  restoreFocus,
  onClose,
}: {
  open: boolean
  teamId: number
  bot?: TeamActor
  usedSquads?: TeamSquad[]
  usedWorkflows?: TeamWorkflow[]
  runnerSnapshot: BotRunnerSnapshot
  refreshingRunners?: boolean
  onRefreshRunners?: () => void
  onSave: (input: SaveBotInput) => Promise<void>
  restoreFocus?: () => void
  onClose: () => void
}) {
  const [step, setStep] = useState<BotEditorStep>(0)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [aiOpen, setAiOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const {
    form,
    dirty,
    patch,
    currentConfig,
    defaultPrompt,
    promptModified,
    canUndo,
    changeName,
    changeRoleLabel,
    changePrompt,
    changeModelOverride,
    changeReasoningEffort,
    applyBlueprint,
    selectRole,
    selectEngine,
    addCustomSkill,
    removeCustomSkill,
    applyAiDraft,
    undoAiDraft,
  } = useBotEditorForm(open, bot)

  useEffect(() => {
    if (!open) return
    setStep(0)
    setDirection(1)
    setAiOpen(false)
    setError('')
    setConfirming(false)
  }, [open, bot])

  function requestClose(): void {
    if (busy) return
    if (dirty) setConfirming(true)
    else onClose()
  }

  function goToStep(next: BotEditorStep): void {
    if (next === step) return
    setDirection(next > step ? 1 : -1)
    setStep(next)
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy || !form.name.trim()) return
    setBusy(true)
    setError('')
    try {
      await onSave({
        id: bot?.id,
        teamId,
        displayName: form.name,
        botRole: form.botRole,
        botEngine: form.botEngine,
        botPrompt: form.prompt,
        botConfig: currentConfig,
        triggerMode: form.triggerMode,
        enabled: bot?.enabled ?? true,
      })
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  const totalSkillCount = form.builtinSkillIds.length + form.customSkills.length
  const refParts = [
    usedSquads.length > 0 ? `${usedSquads[0].issuePrefix}${usedSquads.length > 1 ? ` +${usedSquads.length - 1}` : ''}` : '',
    usedWorkflows.length > 0 ? t('{0} 条编排流', usedWorkflows.length) : '',
  ].filter(Boolean)

  return (
    <>
    <Dialog open={open} onOpenChange={next => { if (!next) requestClose() }}>
      <DialogContent
        scroll="inside"
        className="sm:max-w-2xl"
        onCloseAutoFocus={event => {
          if (!restoreFocus) return
          event.preventDefault()
          restoreFocus()
        }}
      >
        <DialogHeader className="pb-2">
          <div className="flex flex-wrap items-center gap-2 pe-8">
            <DialogTitle>{bot ? t('编辑 Bot 机器') : t('新建 Bot 机器')}</DialogTitle>
            {bot && refParts.length > 0 ? (
              <Chip size="sm" variant="secondary" aria-label={t('生效范围：{0}', refParts.join(' · '))}>
                <GitFork aria-hidden="true" className="size-3 text-muted" />
                <Chip.Label className="font-mono text-[11px]">{refParts.join(' · ')}</Chip.Label>
              </Chip>
            ) : null}
          </div>
        </DialogHeader>
        <form onSubmit={e => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-3 pt-1">
            <BotStepper
              step={step}
              totalSkills={totalSkillCount}
              canJump={!!form.name.trim()}
              onSelect={goToStep}
            />

            <BotAiAssistBar
              key={`${open ? 'open' : 'closed'}-${bot?.id ?? 'new'}`}
              open={aiOpen}
              runnerSnapshot={runnerSnapshot}
              preferredEngine={form.botEngine}
              modelOverride={form.modelOverride}
              currentName={form.name}
              currentPrompt={form.prompt}
              canUndo={canUndo}
              onOpen={() => setAiOpen(true)}
              onClose={() => setAiOpen(false)}
              onJumpStep={goToStep}
              onApplyDraft={applyAiDraft}
              onUndoDraft={undoAiDraft}
            />

            <div key={step} className={cn('min-h-[26.5rem]', direction >= 0 ? stepStyles.stepForward : stepStyles.stepBackward)}>
              {step === 0 ? (
                <div className="space-y-3">
                  {!bot ? (
                    <BotBlueprintStrip
                      activeBlueprintId={form.activeBlueprintId}
                      onApplyBlueprint={applyBlueprint}
                    />
                  ) : null}

                  <BotRunnerFields
                    name={form.name}
                    roleLabel={form.roleLabel}
                    botRole={form.botRole}
                    botEngine={form.botEngine}
                    modelOverride={form.modelOverride}
                    reasoningEffort={form.reasoningEffort}
                    customCommand={form.customCommand}
                    triggerMode={form.triggerMode}
                    runnerSnapshot={runnerSnapshot}
                    refreshingRunners={refreshingRunners}
                    onChangeName={changeName}
                    onChangeRoleLabel={changeRoleLabel}
                    onSelectRole={selectRole}
                    onSelectEngine={selectEngine}
                    onChangeModelOverride={changeModelOverride}
                    onChangeReasoningEffort={changeReasoningEffort}
                    onChangeCustomCommand={value => patch({ customCommand: value })}
                    onChangeTriggerMode={value => patch({ triggerMode: value })}
                    onRefreshRunners={onRefreshRunners}
                  />
                </div>
              ) : null}

              {step === 1 ? (
                <BotCapabilities value={form.capabilities} onChange={capabilities => patch({ capabilities })} />
              ) : null}
              {step === 1 ? (
                <BotSkillPicker
                  botRole={form.botRole}
                  builtinSkillIds={form.builtinSkillIds}
                  customSkills={form.customSkills}
                  onToggleBuiltin={id => patch({
                    builtinSkillIds: form.builtinSkillIds.includes(id)
                      ? form.builtinSkillIds.filter(item => item !== id)
                      : [...form.builtinSkillIds, id],
                  })}
                  onAddCustom={addCustomSkill}
                  onRemoveCustom={removeCustomSkill}
                />
              ) : null}

              {step === 2 ? (
                <BotPromptStep
                  prompt={form.prompt}
                  defaultPrompt={defaultPrompt}
                  promptModified={promptModified}
                  config={currentConfig}
                  onChangePrompt={changePrompt}
                  onResetPrompt={() => patch({ prompt: defaultPrompt })}
                />
              ) : null}
            </div>

            <ErrorLine message={error} />
          </DialogBody>
          <Separator className="mt-3" />
          <DialogFooter className="flex items-center justify-between gap-2 pt-3">
            <div>
              {step > 0 ? (
                <Button type="button" variant="ghost" disabled={busy} onClick={() => goToStep((step - 1) as BotEditorStep)}>
                  <ChevronLeft aria-hidden="true" className="size-3.5" />{t('上一步')}
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>{t('取消')}</Button>
              {step < 2 ? (
                <Button
                  type="button"
                  variant={bot ? 'secondary' : 'default'}
                  disabled={busy || !form.name.trim()}
                  onClick={() => goToStep((step + 1) as BotEditorStep)}
                >
                  {t('下一步')}<ChevronRight aria-hidden="true" className="size-3.5" />
                </Button>
              ) : null}
              {bot || step === 2 ? (
                <Button type="submit" disabled={busy || !form.name.trim()} isPending={busy}>
                  {bot ? t('保存 Bot') : t('创建 Bot')}
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {confirming && <DiscardChangesDialog onKeep={() => setConfirming(false)} onDiscard={() => {
      setConfirming(false)
      onClose()
    }} />}
    </>
  )
}
