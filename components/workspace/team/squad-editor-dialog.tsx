'use client'

import { Avatar } from '@heroui/react/avatar'
import { Checkbox } from '@heroui/react/checkbox'
import { Chip } from '@heroui/react/chip'
import { Bot } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { BOT_ENGINE_LABELS, sanitizeIssuePrefix } from '../../../lib/cloud/workflow-templates'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { BotRole, SaveSquadInput, TeamSquad } from '../../../lib/cloud/types'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { ScrollArea } from '../../ui/scroll-area'
import { Separator } from '../../ui/separator'
import { Spinner } from '../../ui/spinner'
import styles from './team-squads.module.scss'

function initials(name: string): string {
  const clean = name.trim()
  if (!clean) return 'RM'
  return clean.slice(0, /^[\u4e00-\u9fa5]/.test(clean) ? 1 : 2).toUpperCase()
}

function botRoleIconColor(role?: BotRole): string {
  if (role === 'verifier') return 'text-success'
  if (role === 'planner') return 'text-warning'
  if (role === 'coder') return 'text-accent'
  return 'text-muted'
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
  const selectedSet = new Set(selectedIds)

  function toggleId(id: number): void {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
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
        <form onSubmit={e => void submit(e)}>
          <DialogBody className="space-y-3.5">
            <div className="grid items-start gap-3 sm:grid-cols-3 [&_label]:min-h-5">
              <div className="sm:col-span-2">
                <Field id="squad-name" label="小团队名称" required>
                  <Input id="squad-name" required placeholder="例如 支付前端组 / 数据中台"
                    value={name} onChange={e => setName(e.target.value)} />
                </Field>
              </div>
              <Field id="squad-prefix" label="编号前缀" description="字母开头，如 PAY">
                <Input id="squad-prefix" maxLength={8} placeholder="SQ" className="font-mono uppercase"
                  value={prefix} onChange={e => setPrefix(e.target.value.toUpperCase())} />
              </Field>
            </div>

            <Field id="squad-desc" label="职责说明">
              <Input id="squad-desc" placeholder="简述该小团队负责的业务模块或版本目标（选填）"
                value={description} onChange={e => setDescription(e.target.value)} />
            </Field>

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

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-foreground">编入成员与 Bot</p>
                <Chip size="sm" variant="secondary">
                  <Chip.Label className="tabular-nums">已选 {selectedIds.length}</Chip.Label>
                </Chip>
              </div>
              <ScrollArea className={cn(styles.rosterSurface, 'max-h-60')}>
                <div className="space-y-2.5 pe-1">
                  {humans.length > 0 && (
                    <div className="space-y-1">
                      <p className="px-1 text-[11px] font-medium text-muted">成员 ({humans.length})</p>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {humans.map(actor => {
                          const checked = selectedSet.has(actor.id)
                          return (
                            <Checkbox
                              key={actor.id}
                              isSelected={checked}
                              onChange={() => toggleId(actor.id)}
                              className={cn(styles.actorOption, checked && styles.actorOptionSelected)}
                            >
                              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                              <Checkbox.Content className="min-w-0 flex-1 flex-row items-center gap-2">
                                <Avatar size="sm" variant="soft" color={actor.userId ? 'accent' : 'default'}>
                                  <Avatar.Fallback>{initials(actor.displayName)}</Avatar.Fallback>
                                </Avatar>
                                <span className="min-w-0 flex-1 truncate text-xs">{actor.displayName}</span>
                              </Checkbox.Content>
                            </Checkbox>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {humans.length > 0 && bots.length > 0 && <Separator />}

                  {bots.length > 0 && (
                    <div className="space-y-1">
                      <p className="px-1 text-[11px] font-medium text-muted">Bot 机器 ({bots.length})</p>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {bots.map(bot => {
                          const checked = selectedSet.has(bot.id)
                          return (
                            <Checkbox
                              key={bot.id}
                              isSelected={checked}
                              onChange={() => toggleId(bot.id)}
                              className={cn(styles.actorOption, checked && styles.actorOptionSelected)}
                            >
                              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                              <Checkbox.Content className="min-w-0 flex-1 flex-row items-center gap-2">
                                <Bot aria-hidden="true" className={cn('size-3.5 shrink-0', botRoleIconColor(bot.botRole))} />
                                <span
                                  title={bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : undefined}
                                  className="min-w-0 flex-1 truncate text-xs"
                                >
                                  {bot.displayName}
                                </span>
                              </Checkbox.Content>
                            </Checkbox>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {!humans.length && !bots.length && (
                    <p className="py-4 text-center text-xs text-muted">当前空间还没有可编入的成员或 Bot</p>
                  )}
                </div>
              </ScrollArea>
            </div>

            <ErrorLine message={error} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spinner />}{squad ? '保存小团队' : '创建小团队'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
