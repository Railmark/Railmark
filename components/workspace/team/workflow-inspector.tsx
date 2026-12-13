'use client'

import { Chip } from '@heroui/react/chip'
import { Play, ShieldCheck, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { REQUIREMENT_STATES } from '../../../lib/constants'
import type { TeamActor, WorkflowNode } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { ScrollArea } from '../../ui/scroll-area'
import { Separator } from '../../ui/separator'
import { Textarea } from '../../ui/textarea'
import { BotEngineIcon } from './bot-engine-avatar'
import styles from './workflow-canvas.module.scss'

const stateOptions = REQUIREMENT_STATES.map(s => ({ value: s.id, label: s.label }))

export function WorkflowInspector({
  node,
  bots,
  isAdmin,
  onPatch,
  onRemove,
  onClose,
}: {
  node?: WorkflowNode
  bots: TeamActor[]
  isAdmin: boolean
  onPatch: (id: string, patch: Partial<WorkflowNode['data']>) => void
  onRemove: (id: string) => void
  onClose: () => void
}) {
  const [cached, setCached] = useState(node)
  if (node && node !== cached) setCached(node)
  const open = !!node
  const current = node ?? cached

  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  const kind = current?.data.kind ?? 'bot'
  const KindIcon = kind === 'trigger' ? Play : ShieldCheck
  const kindLabel = kind === 'trigger' ? '触发入口' : kind === 'review' ? '人类审阅' : 'Bot 节点'

  return (
    <aside
      aria-label="节点属性检查器"
      aria-hidden={!open}
      inert={!open}
      data-open={open}
      className={styles.inspectorPanel}
    >
      <Card variant="default" className={cn(styles.inspectorCard, 'h-full gap-0 overflow-hidden p-0 shadow-none')}>
        <header className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {kind === 'bot' ? (
              <BotEngineIcon engine={current?.data.botEngine} className="size-3.5 shrink-0 text-foreground" />
            ) : (
              <KindIcon aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
            )}
            <span className="truncate text-xs font-semibold">{kindLabel}</span>
            {!isAdmin && (
              <Chip size="sm" variant="secondary"><Chip.Label>只读</Chip.Label></Chip>
            )}
          </div>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="收起节点属性" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </header>

        <Separator />

        {current && (
          <ScrollArea className="min-h-0 flex-1">
            <div key={current.id} className="rm-enter space-y-3.5 p-3.5">
              <Field id="wf-node-title" label="节点名称">
                <Input
                  id="wf-node-title"
                  disabled={!isAdmin}
                  value={current.data.title}
                  onChange={e => onPatch(current.id, { title: e.target.value })}
                />
              </Field>

              <Field id="wf-node-subtitle" label="阶段说明">
                <Textarea
                  id="wf-node-subtitle"
                  rows={2}
                  disabled={!isAdmin}
                  placeholder="说明此节点的执行范围或验收要求"
                  value={current.data.subtitle ?? ''}
                  onChange={e => onPatch(current.id, { subtitle: e.target.value })}
                />
              </Field>

              {current.data.kind === 'bot' && (
                <Field id="wf-node-bot" label="绑定 Bot 机器">
                  {(() => {
                    const matchedBot = bots.find(b => b.id === current.data.botActorId)
                    const botSelectValue = matchedBot ? String(matchedBot.id) : '__unassigned__'
                    const botOptions = [
                      ...(!matchedBot ? [{ value: '__unassigned__', label: '未绑定（请重新选择 Bot）' }] : []),
                      ...bots.map(b => ({ value: String(b.id), label: b.displayName })),
                    ]
                    return (
                      <OptionSelect
                        id="wf-node-bot"
                        className="w-full"
                        disabled={!isAdmin || bots.length === 0}
                        value={botSelectValue}
                        options={botOptions}
                        onChange={v => {
                          if (v === '__unassigned__') return
                          const matched = bots.find(b => b.id === Number(v))
                          if (matched) {
                            onPatch(current.id, {
                              botActorId: matched.id,
                              title: matched.displayName,
                              botEngine: matched.botEngine,
                              botRole: matched.botRole,
                            })
                          }
                        }}
                      />
                    )
                  })()}
                </Field>
              )}

              <Field id="wf-node-state" label={current.data.kind === 'trigger' ? '入口状态' : '通过后流转状态'}>
                <OptionSelect
                  id="wf-node-state"
                  className="w-full"
                  disabled={!isAdmin}
                  value={String((current.data.kind === 'trigger' ? current.data.triggerState : current.data.onPassState) ?? 'todo')}
                  options={stateOptions}
                  onChange={v => onPatch(
                    current.id,
                    current.data.kind === 'trigger' ? { triggerState: v } : { onPassState: v },
                  )}
                />
              </Field>
            </div>
          </ScrollArea>
        )}

        {isAdmin && current && current.data.kind !== 'trigger' && (
          <>
            <Separator />
            <footer className="flex shrink-0 items-center justify-end px-3.5 py-2.5">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="text-muted hover:text-danger"
                onClick={() => onRemove(current.id)}
              >
                <Trash2 aria-hidden="true" className="size-3" />删除节点
              </Button>
            </footer>
          </>
        )}
      </Card>
    </aside>
  )
}
