'use client'

import { conditions } from '@/lib/orchestration/risk'
import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { ArrowRight, Play, ShieldCheck, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { REQUIREMENT_STATES } from '@/lib/constants'
import type { TeamActor, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { BotEngineIcon } from './bot-engine-avatar'
import styles from './workflow-canvas.module.scss'

const stateOptions = REQUIREMENT_STATES.map(s => ({ value: s.id, label: s.label }))

export function WorkflowInspectorBody({
  node,
  nodes,
  edges,
  bots,
  isAdmin,
  onPatch,
  onSelectNode,
}: {
  node: WorkflowNode
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  bots: TeamActor[]
  isAdmin: boolean
  onPatch: (id: string, patch: Partial<WorkflowNode['data']>) => void
  onSelectNode?: (id: string) => void
}) {
  const nodeById = new Map(nodes.map(item => [item.id, item]))
  const incoming = edges.filter(edge => edge.target === node.id)
  const outgoing = edges.filter(edge => edge.source === node.id)

  return (
    <div key={node.id} className="rm-enter space-y-3.5 p-3.5">
      <Field id="wf-node-title" label={t('节点名称')}>
        <Input
          id="wf-node-title"
          disabled={!isAdmin}
          value={node.data.title}
          onChange={e => onPatch(node.id, { title: e.target.value })}
        />
      </Field>

      <Field id="wf-node-subtitle" label={t('阶段说明')}>
        <Textarea
          id="wf-node-subtitle"
          rows={2}
          disabled={!isAdmin}
          className="resize-none"
          placeholder={t('说明此节点的执行范围或验收要求')}
          value={node.data.subtitle ?? ''}
          onChange={e => onPatch(node.id, { subtitle: e.target.value })}
        />
      </Field>

      {node.data.kind === 'bot' && (
        <Field id="wf-node-bot" label={t('绑定 Bot 机器')}>
          {(() => {
            const matchedBot = bots.find(b => b.id === node.data.botActorId)
            const botSelectValue = matchedBot ? String(matchedBot.id) : '__unassigned__'
            const botOptions = [
              ...(!matchedBot ? [{ value: '__unassigned__', label: t('未绑定（请重新选择 Bot）') }] : []),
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
                    onPatch(node.id, {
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

      {node.data.kind === 'bot' && <Field id="wf-condition" label={t('专家执行条件')}>
        <OptionSelect id="wf-condition" disabled={!isAdmin} value={node.data.condition ?? 'always'}
          options={Object.entries(conditions).map(([value, label]) => ({ value, label: t(label) }))}
          onChange={v => onPatch(node.id, { condition: v as keyof typeof conditions })} />
      </Field>}

      {node.data.kind !== 'trigger' && <details>
        <summary>{t('输入产物 · {0}', node.data.inputNodeIds ? t('指定来源') : t('跟随连线'))}</summary>
        <button type="button" disabled={!isAdmin} onClick={()=>onPatch(node.id,{inputNodeIds:undefined})}>{t('恢复跟随连线')}</button>
        {nodes.filter(n=>n.id!==node.id && n.data.kind!=='trigger').map(n=>{
          const sources=node.data.inputNodeIds ?? incoming.map(e=>e.source).filter(id=>nodeById.get(id)?.data.kind!=='trigger')
          return <label key={n.id}><input type="checkbox" disabled={!isAdmin} checked={sources.includes(n.id)}
            onChange={e=>onPatch(node.id,{inputNodeIds:e.target.checked?[...sources,n.id]:sources.filter(id=>id!==n.id)})}/>{n.data.title}</label>
        })}
        <p>{t('只能引用已完成的上游节点。契约、交付和验收的必要输入始终保留。')}</p>
      </details>}
      <Field id="wf-node-state" label={node.data.kind === 'trigger' ? t('入口状态') : t('通过后流转状态')}>
        <OptionSelect
          id="wf-node-state"
          className="w-full"
          disabled={!isAdmin}
          value={String((node.data.kind === 'trigger' ? node.data.triggerState : node.data.onPassState) ?? 'todo')}
          options={stateOptions}
          onChange={v => onPatch(
            node.id,
            node.data.kind === 'trigger' ? { triggerState: v } : { onPassState: v },
          )}
        />
      </Field>

      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="space-y-2 border-t border-border/70 pt-3">
          <p className="text-[11px] font-medium text-muted">{t('流转关系')}</p>
          <div className="space-y-1.5 text-xs">
            {incoming.map(edge => {
              const source = nodeById.get(edge.source)
              if (!source) return null
              return (
                <button
                  key={edge.id}
                  type="button"
                  onClick={() => onSelectNode?.(source.id)}
                  className="group flex w-full items-center justify-between gap-2 rounded-lg border border-border/70 bg-[var(--surface-lane)] px-2.5 py-1.5 text-start transition-colors hover:border-border hover:bg-[var(--surface-row-hover)]"
                >
                  <span className="min-w-0 truncate text-foreground/90">
                    {t('上游：')}{source.data.title}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted">
                    {edge.label ? String(edge.label) : t('进入')}
                    <ArrowRight aria-hidden="true" className="size-3 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
                  </span>
                </button>
              )
            })}
            {outgoing.map(edge => {
              const target = nodeById.get(edge.target)
              if (!target) return null
              return (
                <button
                  key={edge.id}
                  type="button"
                  onClick={() => onSelectNode?.(target.id)}
                  className="group flex w-full items-center justify-between gap-2 rounded-lg border border-border/70 bg-[var(--surface-lane)] px-2.5 py-1.5 text-start transition-colors hover:border-border hover:bg-[var(--surface-row-hover)]"
                >
                  <span className="min-w-0 truncate text-foreground/90">
                    {t('下游：')}{target.data.title}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted">
                    {edge.label ? String(edge.label) : t('通过')}
                    <ArrowRight aria-hidden="true" className="size-3 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5" />
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function WorkflowInspector({
  node,
  nodes,
  edges,
  bots,
  isAdmin,
  onPatch,
  onRemove,
  onSelectNode,
  onClose,
}: {
  node?: WorkflowNode
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  bots: TeamActor[]
  isAdmin: boolean
  onPatch: (id: string, patch: Partial<WorkflowNode['data']>) => void
  onRemove: (id: string) => void
  onSelectNode?: (id: string) => void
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
  const kindLabel = kind === 'trigger' ? t('触发入口') : kind === 'review' ? t('人类审阅') : t('Bot 节点')

  return (
    <aside
      aria-label={t('节点属性检查器')}
      aria-hidden={!open}
      inert={!open}
      data-open={open}
      className={styles.inspectorPanel}
    >
      <div className="flex h-full w-full min-w-[280px] flex-col bg-surface md:w-[300px]">
        <header className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {kind === 'bot' ? (
              <BotEngineIcon engine={current?.data.botEngine} className="size-3.5 shrink-0 text-foreground" />
            ) : (
              <KindIcon aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
            )}
            <span className="truncate text-xs font-semibold">{kindLabel}</span>
            {!isAdmin && (
              <Chip size="sm" variant="secondary"><Chip.Label>{t('只读')}</Chip.Label></Chip>
            )}
          </div>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={t('收起节点属性')} onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </header>

        <Separator />

        {current && (
          <div className="min-h-0 flex-1 overflow-hidden">
            <ScrollShadow size={24} orientation="vertical" className="h-full max-h-full overscroll-contain">
              <WorkflowInspectorBody
                node={current}
                nodes={nodes}
                edges={edges}
                bots={bots}
                isAdmin={isAdmin}
                onPatch={onPatch}
                onSelectNode={onSelectNode}
              />
            </ScrollShadow>
          </div>
        )}

        {current && (
          <>
            <Separator />
            <footer className="mt-auto flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5">
              {current.data.kind === 'trigger' ? (
                <span className="text-[11px] text-muted">{t('触发入口为编排起点，不可删除')}</span>
              ) : isAdmin ? (
                <>
                  <span className="text-[11px] text-muted">{t('点击连线节点可快速切换')}</span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="text-muted hover:bg-danger/10 hover:text-danger"
                    onClick={() => onRemove(current.id)}
                  >
                    <Trash2 aria-hidden="true" className="size-3" />{t('删除节点')}
                  </Button>
                </>
              ) : null}
            </footer>
          </>
        )}
      </div>
    </aside>
  )
}
