'use client'

import { t } from '@/lib/i18n'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { sanitizeIssuePrefix } from '@/lib/cloud/workflow-templates'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { SaveSquadInput, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { readableError } from '@/lib/utils'
import { DiscardChangesDialog } from '@/components/editors/discard-changes-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field as FormField, FieldLabel } from '@/components/ui/field'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { SquadActorField } from './squad-actor-autocomplete'

function initialState(squad: TeamSquad | undefined, workflows: TeamWorkflow[]) {
  const fallbackWf = squad?.defaultWorkflowId ?? workflows[0]?.id
  return {
    name: squad?.name ?? '',
    prefix: squad?.issuePrefix ?? 'SQ',
    description: squad?.description ?? '',
    workflowId: fallbackWf ? String(fallbackWf) : '__none__',
    selectedIds: squad?.actorIds ?? [],
  }
}

export function SquadEditorDialog({
  open,
  squad,
  onSave,
  restoreFocus,
  onClose,
}: {
  open: boolean
  squad?: TeamSquad
  onSave: (input: SaveSquadInput) => Promise<number>
  restoreFocus?: () => void
  onClose: () => void
}) {
  const { activeTeamId, actors, workflows } = useTeamStore()
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('SQ')
  const [description, setDescription] = useState('')
  const [workflowId, setWorkflowId] = useState<string>('__none__')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const normalizedPrefix = sanitizeIssuePrefix(prefix)
  const prefixChanged = Boolean(prefix.trim()) && prefix.trim().toUpperCase() !== normalizedPrefix
  const start = initialState(squad, workflows)
    setName(start.name)
    setPrefix(start.prefix)
    setDescription(start.description)
    setWorkflowId(start.workflowId)
    setSelectedIds(start.selectedIds)
    setError('')
    setNameError('')
    setConfirming(false)
  }, [open, squad, workflows])

  const normalizedPrefix = sanitizeIssuePrefix(prefix)
  const prefixChanged = Boolean(prefix.trim()) && prefix.trim().toUpperCase() !== normalizedPrefix
  const start = initialState(squad, workflows)
  const dirty = name !== start.name || prefix !== start.prefix || description !== start.description
    || workflowId !== start.workflowId
    || JSON.stringify([...selectedIds].sort((a, b) => a - b)) !== JSON.stringify([...start.selectedIds].sort((a, b) => a - b))

  function requestClose(): void {
    if (busy) return
    if (dirty) setConfirming(true)
    else onClose()
  }

  const humans = actors.filter(a => a.kind === 'human' && a.enabled)
  const bots = actors.filter(a => a.kind === 'bot')
  const humanIdSet = new Set(humans.map(a => a.id))
  const botIdSet = new Set(bots.map(a => a.id))
  const selectedHumanIds = selectedIds.filter(id => humanIdSet.has(id))
  const selectedBotIds = selectedIds.filter(id => botIdSet.has(id))

  function updateHumans(nextHumanIds: number[]): void {
    setSelectedIds([...nextHumanIds, ...selectedBotIds])
  }

  function updateBots(nextBotIds: number[]): void {
    setSelectedIds([...selectedHumanIds, ...nextBotIds])
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) {
      setNameError(t('请输入小团队名称'))
      requestAnimationFrame(() => nameRef.current?.focus())
      return
    }
    setNameError('')
    setBusy(true)
    setError('')
    try {
      if (selectedHumanIds.length + selectedBotIds.length !== selectedIds.length) {
        throw new Error(t('成员名单已变更，请重新打开小队核对。'))
      }
      await onSave({
        id: squad?.id,
        teamId: activeTeamId,
        name: name.trim(),
        issuePrefix: sanitizeIssuePrefix(prefix),
        description: description.trim(),
        defaultWorkflowId: workflowId === '__none__' ? undefined : Number(workflowId),
        actorIds: selectedIds,
      })
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={next => { if (!next) requestClose() }}>
      <DialogContent
        scroll="inside"
        className="sm:max-w-lg"
        onCloseAutoFocus={event => {
          if (!restoreFocus) return
          event.preventDefault()
          restoreFocus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{squad ? t('编辑小团队') : t('新建小团队')}</DialogTitle>
          <DialogDescription>{t('自由组合空间里的成员与 Bot 机器，并绑定默认编排流。')}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={e => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-3.5 pt-1">
            <div className="grid items-start gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <FormField>
                  <FieldLabel id="squad-name-label" htmlFor="squad-name" className="items-center gap-1">
                    {t('小团队名称')}<span aria-hidden="true" className="text-danger">*</span>
                  </FieldLabel>
                  <Input
                    ref={nameRef}
                    id="squad-name"
                    required
                    aria-invalid={Boolean(nameError) || undefined}
                    placeholder={t('例如 支付前端组 / 数据中台')}
                    value={name}
                    onChange={e => { setName(e.target.value); if (nameError) setNameError('') }}
                  />
                  {nameError && <p role="alert" className="mt-1 text-xs text-danger">{nameError}</p>}
                </FormField>
              </div>
              <FormField>
                <div className="flex items-baseline justify-between gap-1.5">
                  <FieldLabel id="squad-prefix-label" htmlFor="squad-prefix">{t('编号前缀')}</FieldLabel>
                  <span className="text-[11px] text-muted">{t('如 PAY')}</span>
                </div>
                <Input
                  id="squad-prefix"
                  maxLength={8}
                  placeholder="SQ"
                  className="font-mono uppercase"
                  value={prefix}
                  onChange={e => setPrefix(e.target.value.toUpperCase())}
                />
                {prefixChanged ? (
                  <p className="mt-1 text-[11px] font-mono text-warning">
                    {t('实际前缀：{0}', normalizedPrefix)}
                  </p>
                ) : null}
              </FormField>
            </div>

            <FormField>
              <div className="flex items-baseline justify-between gap-1.5">
                <FieldLabel id="squad-desc-label" htmlFor="squad-desc">{t('职责说明')}</FieldLabel>
                <span className="text-[11px] text-muted">{t('选填')}</span>
              </div>
              <Textarea
                id="squad-desc"
                rows={2}
                className="min-h-14 resize-none"
                placeholder={t('简述该小团队负责的业务模块或版本目标')}
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </FormField>

            <Field id="squad-wf" label={t('默认编排流')}>
              <OptionSelect
                id="squad-wf"
                className="w-full"
                value={workflowId}
                options={[
                  { value: '__none__', label: t('暂不指定默认流') },
                  ...workflows.map(w => ({ value: String(w.id), label: w.name })),
                ]}
                onChange={setWorkflowId}
              />
            </Field>

            <Separator />

            <div className="space-y-3">
              <FormField>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel id="squad-humans-label" htmlFor="squad-humans">{t('编入成员')}</FieldLabel>
                  <span className="text-[11px] tabular-nums text-muted">{t('已选')} {selectedHumanIds.length}</span>
                </div>
                <SquadActorField
                  key={open ? `humans-${squad?.id ?? 'new'}` : 'humans-closed'}
                  id="squad-humans"
                  labelId="squad-humans-label"
                  kind="human"
                  actors={humans}
                  selectedIds={selectedHumanIds}
                  onChange={updateHumans}
                />
              </FormField>

              <FormField>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel id="squad-bots-label" htmlFor="squad-bots">{t('编入 Bot 机器')}</FieldLabel>
                  <span className="text-[11px] tabular-nums text-muted">{t('已选')} {selectedBotIds.length}</span>
                </div>
                <SquadActorField
                  key={open ? `bots-${squad?.id ?? 'new'}` : 'bots-closed'}
                  id="squad-bots"
                  labelId="squad-bots-label"
                  kind="bot"
                  actors={bots}
                  selectedIds={selectedBotIds}
                  onChange={updateBots}
                />
              </FormField>
            </div>

            <ErrorLine message={error} />
          </DialogBody>
          <Separator className="mt-3" />
          <DialogFooter className="flex-wrap items-center justify-between gap-3 pt-3">
            <span className="text-xs tabular-nums text-muted">
              {selectedIds.length > 0
                ? t('已选 {0} 位成员 · {1} 个 Bot', selectedHumanIds.length, selectedBotIds.length)
                : t('可先创建，稍后随时编入成员与 Bot')}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>{t('取消')}</Button>
              <Button type="submit" disabled={busy} isPending={busy}>
                {squad ? t('保存小团队') : t('创建小团队')}
              </Button>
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
