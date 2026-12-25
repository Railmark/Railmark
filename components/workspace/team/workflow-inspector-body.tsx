'use client'

import { conditions } from '@/lib/orchestration/risk'
import { t } from '@/lib/i18n'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { REQUIREMENT_STATES } from '@/lib/constants'
import type { TeamActor, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Textarea } from '@/components/ui/textarea'
import { BotCharacterAvatar } from './bot-character-avatar'
import { getWorkflowNodeOrder } from './workflow-layout'
import styles from './workflow-switcher.module.scss'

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
  const orderById = getWorkflowNodeOrder(nodes)
  const incoming = edges.filter(edge => edge.target === node.id)
  const outgoing = edges.filter(edge => edge.source === node.id)
  const matchedBot = node.data.kind === 'bot' ? bots.find(b => b.id === node.data.botActorId) : undefined
  const activeCondition = node.data.condition ?? 'always'
  const activeState = String((node.data.kind === 'trigger' ? node.data.triggerState : node.data.onPassState) ?? 'todo')
  const candidateInputs = nodes.filter(n => n.id !== node.id && n.data.kind !== 'trigger')
  const followingEdges = !node.data.inputNodeIds
  const activeInputs = node.data.inputNodeIds ?? incoming.map(e => e.source).filter(id => nodeById.get(id)?.data.kind !== 'trigger')

  return (
    <div key={node.id} className="rm-enter space-y-3.5 p-3.5">
      <Field id="wf-node-title" label={t('节点名称')}>
        <Input id="wf-node-title" disabled={!isAdmin} value={node.data.title} onChange={e => onPatch(node.id, { title: e.target.value })} />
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
          <div className="flex items-center gap-2 rounded-2xl bg-[var(--table-tray-bg,var(--surface-lane))] p-2">
            <BotCharacterAvatar
              avatar={matchedBot?.botConfig?.avatar}
              seed={{ id: matchedBot?.id, name: matchedBot?.displayName ?? node.data.title, role: node.data.botRole, slotKey: matchedBot?.botConfig?.slotKey }}
              mode="static"
              size={28}
            />
            <div className="min-w-0 flex-1">
              <OptionSelect
                id="wf-node-bot"
                className="w-full"
                disabled={!isAdmin || bots.length === 0}
                value={matchedBot ? String(matchedBot.id) : '__unassigned__'}
                options={[
                  ...(!matchedBot ? [{ value: '__unassigned__', label: t('未绑定（请重新选择 Bot）') }] : []),
                  ...bots.map(b => ({ value: String(b.id), label: b.displayName })),
                ]}
                onChange={v => {
                  if (v === '__unassigned__') return
                  const next = bots.find(b => b.id === Number(v))
                  if (next) onPatch(node.id, { botActorId: next.id, title: next.displayName, botEngine: next.botEngine, botRole: next.botRole })
                }}
              />
              {matchedBot && (
                <p className="mt-1 truncate px-1 font-mono text-[10.5px] text-muted">
                  {BOT_ENGINE_LABELS[matchedBot.botEngine ?? 'codex']} · {matchedBot.enabled ? t('就绪') : t('已停用')}
                </p>
              )}
            </div>
          </div>
        </Field>
      )}

      {node.data.kind === 'bot' && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted">{t('专家执行条件')}</p>
          <div className={styles.capRow} role="group" aria-label={t('专家执行条件')}>
            {Object.entries(conditions).map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={!isAdmin}
                aria-pressed={activeCondition === value}
                className={styles.capBtn}
                onClick={() => onPatch(node.id, { condition: value as keyof typeof conditions })}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>
      )}

      {node.data.kind !== 'trigger' && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted">{t('上游输入产物')}</p>
          <div className={styles.capRow} role="group" aria-label={t('上游输入产物')}>
            <button
              type="button"
              disabled={!isAdmin}
              aria-pressed={followingEdges}
              className={styles.capBtn}
              onClick={() => onPatch(node.id, { inputNodeIds: undefined })}
            >
              {followingEdges && <Check className="size-3" aria-hidden="true" />}
              <span>{t('跟随连线')}</span>
            </button>
            {candidateInputs.map(src => {
              const selected = !followingEdges && activeInputs.includes(src.id)
              const num = String(orderById.get(src.id) ?? 1).padStart(2, '0')
              return (
                <button
                  key={src.id}
                  type="button"
                  disabled={!isAdmin}
                  aria-pressed={selected}
                  className={styles.capBtn}
                  onClick={() => {
                    const base = followingEdges ? [] : activeInputs
                    const next = selected ? base.filter(id => id !== src.id) : [...base, src.id]
                    onPatch(node.id, { inputNodeIds: next.length ? next : undefined })
                  }}
                >
                  {selected && <Check className="size-3" aria-hidden="true" />}
                  <span className="truncate">#{num} {src.data.title}</span>
                </button>
              )
            })}
          </div>
          <p className="text-[10.5px] leading-snug text-muted">{t('只能引用已完成的上游节点。契约、交付和验收的必要输入始终保留。')}</p>
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-muted">
          {node.data.kind === 'trigger' ? t('入口状态') : t('通过后流转状态')}
        </p>
        <div className={styles.capRow} role="group" aria-label={node.data.kind === 'trigger' ? t('入口状态') : t('通过后流转状态')}>
          {REQUIREMENT_STATES.map(s => (
            <button
              key={s.id}
              type="button"
              disabled={!isAdmin}
              aria-pressed={activeState === s.id}
              className={styles.capBtn}
              onClick={() => onPatch(node.id, node.data.kind === 'trigger' ? { triggerState: s.id } : { onPassState: s.id })}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-medium text-muted">{t('上下游跳转')}</p>
          <div className={styles.capRow}>
            {incoming.map(edge => {
              const src = nodeById.get(edge.source)
              if (!src) return null
              const num = String(orderById.get(src.id) ?? 1).padStart(2, '0')
              return (
                <button key={edge.id} type="button" className={styles.capBtn} onClick={() => onSelectNode?.(src.id)}>
                  <ArrowLeft className="size-3" aria-hidden="true" />
                  <span className="truncate">#{num} {src.data.title}</span>
                </button>
              )
            })}
            {outgoing.map(edge => {
              const tgt = nodeById.get(edge.target)
              if (!tgt) return null
              const num = String(orderById.get(tgt.id) ?? 1).padStart(2, '0')
              return (
                <button key={edge.id} type="button" className={styles.capBtn} onClick={() => onSelectNode?.(tgt.id)}>
                  <span className="truncate">#{num} {tgt.data.title}</span>
                  <ArrowRight className="size-3" aria-hidden="true" />
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
