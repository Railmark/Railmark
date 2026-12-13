'use client'

import { Chip } from '@heroui/react/chip'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { sanitizeIssuePrefix } from '../../../lib/cloud/workflow-templates'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { SaveSquadInput, TeamSquad } from '../../../lib/cloud/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { Field as FormField, FieldLabel } from '../../ui/field'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { Separator } from '../../ui/separator'
import { Spinner } from '../../ui/spinner'
import { Textarea } from '../../ui/textarea'
import { SquadActorField } from './squad-actor-autocomplete'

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

  useEffect(() => {
    if (!open) return
    setName(squad?.name ?? '')
    setPrefix(squad?.issuePrefix ?? 'SQ')
    setDescription(squad?.description ?? '')
    const fallbackWf = squad?.defaultWorkflowId ?? workflows[0]?.id
    setWorkflowId(fallbackWf ? String(fallbackWf) : '__none__')
    setSelectedIds(squad?.actorIds ?? [])
    setError('')
  }, [open, squad, workflows])

  const humans = actors.filter(a => a.kind === 'human')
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
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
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
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose() }}>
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
          <DialogTitle>{squad ? '编辑小团队' : '新建小团队'}</DialogTitle>
          <DialogDescription>自由组合空间里的成员与 Bot 机器，并绑定默认编排流。</DialogDescription>
        </DialogHeader>
        <form onSubmit={e => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-3.5 pt-1">
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <FormField>
                  <FieldLabel id="squad-name-label" htmlFor="squad-name" className="items-center gap-1">
                    小团队名称<span aria-hidden="true" className="text-danger">*</span>
                  </FieldLabel>
                  <Input
                    id="squad-name"
                    required
                    placeholder="例如 支付前端组 / 数据中台"
                    value={name}
                    onChange={e => setName(e.target.value)}
                  />
                </FormField>
              </div>
              <FormField>
                <div className="flex items-baseline justify-between gap-1.5">
                  <FieldLabel id="squad-prefix-label" htmlFor="squad-prefix">编号前缀</FieldLabel>
                  <span className="text-[11px] text-muted">如 PAY</span>
                </div>
                <Input
                  id="squad-prefix"
                  maxLength={8}
                  placeholder="SQ"
                  className="font-mono uppercase"
                  value={prefix}
                  onChange={e => setPrefix(e.target.value.toUpperCase())}
                />
              </FormField>
            </div>

            <FormField>
              <div className="flex items-baseline justify-between gap-1.5">
                <FieldLabel id="squad-desc-label" htmlFor="squad-desc">职责说明</FieldLabel>
                <span className="text-[11px] text-muted">选填</span>
              </div>
              <Textarea
                id="squad-desc"
                rows={2}
                className="min-h-14 resize-none"
                placeholder="简述该小团队负责的业务模块或版本目标"
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </FormField>

            <Field id="squad-wf" label="默认编排流">
              <OptionSelect
                id="squad-wf"
                className="w-full"
                value={workflowId}
                options={[
                  { value: '__none__', label: '暂不指定默认流' },
                  ...workflows.map(w => ({ value: String(w.id), label: w.name })),
                ]}
                onChange={setWorkflowId}
              />
            </Field>

            <Separator />

            <div className="space-y-3">
              <FormField>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel id="squad-humans-label" htmlFor="squad-humans">编入成员</FieldLabel>
                  <Chip size="sm" variant="secondary">
                    <Chip.Label className="tabular-nums">已选 {selectedHumanIds.length}</Chip.Label>
                  </Chip>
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
                  <FieldLabel id="squad-bots-label" htmlFor="squad-bots">编入 Bot 机器</FieldLabel>
                  <Chip size="sm" variant="secondary">
                    <Chip.Label className="tabular-nums">已选 {selectedBotIds.length}</Chip.Label>
                  </Chip>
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
                ? `已选 ${selectedHumanIds.length} 位成员 · ${selectedBotIds.length} 个 Bot`
                : '可先创建，稍后随时编入成员与 Bot'}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                {busy && <Spinner />}{squad ? '保存小团队' : '创建小团队'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
