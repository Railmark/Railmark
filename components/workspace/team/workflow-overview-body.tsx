'use client'

import { useState } from 'react'
import { t } from '@/lib/i18n'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { batchLimits, readBatchLimit, saveBatchLimit } from '@/lib/collab/batch-limit'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Textarea } from '@/components/ui/textarea'
import { BotCharacterAvatar } from './bot-character-avatar'
import { getWorkflowNodeOrder, getWorkflowReadiness } from './workflow-layout'
import styles from './workflow-switcher.module.scss'

export function WorkflowOverviewBody({
  workflow,
  actors,
  squads,
  isAdmin,
  busy,
  onPatchWorkflow,
  onSetDefault,
  onSelectNode,
}: {
  workflow: TeamWorkflow
  actors: TeamActor[]
  squads: TeamSquad[]
  isAdmin: boolean
  busy: boolean
  onPatchWorkflow: (patch: { name?: string, description?: string }) => void
  onSetDefault: () => void
  onSelectNode: (id: string) => void
}) {
  const scope = useTeamStore(scopeKey)
  const { botNodeCount, readyBotCount, missingBotCount, boundSquads } = getWorkflowReadiness(workflow, actors, squads)
  const orderById = getWorkflowNodeOrder(workflow.nodes, workflow.edges)
  const orderedNodes = [...workflow.nodes].sort((a, b) => (orderById.get(a.id) ?? 0) - (orderById.get(b.id) ?? 0))
  const botById = new Map(actors.filter(a => a.kind === 'bot').map(a => [a.id, a]))

  return (
    <div className="rm-enter space-y-3.5 p-3.5">
      <Field id="wf-overview-name" label={t('编排流名称')}>
        <Input id="wf-overview-name" disabled={!isAdmin} value={workflow.name} onChange={e => onPatchWorkflow({ name: e.target.value })} />
      </Field>
      <Field id="wf-overview-desc" label={t('适用场景说明')}>
        <Textarea id="wf-overview-desc" rows={3} disabled={!isAdmin} className="min-h-[72px] resize-y leading-relaxed" value={workflow.description ?? ''} onChange={e => onPatchWorkflow({ description: e.target.value })} />
      </Field>
      <BatchLimitField key={JSON.stringify([scope, workflow.id])} workflowId={workflow.id} />

      {isAdmin && !workflow.isDefault && workflow.enabled && workflow.id > 0 && (
        <Button type="button" size="xs" variant="secondary" disabled={busy} className="w-full rounded-full" onClick={onSetDefault}>
          {t('设为默认')}
        </Button>
      )}

      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-muted">{t('适用小团队')} <span className="tabular-nums">{boundSquads.length}</span></p>
        {boundSquads.length > 0 ? (
          <div className={styles.capRow}>
            {boundSquads.map(sq => (
              <span key={sq.id} className={styles.capBtn}>
                <strong className="font-mono">{sq.issuePrefix}</strong>
                <span>{sq.name}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted">{t('尚未绑定到特定小团队')}</p>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-muted">{t('节点 Bot 就绪体检')}</span>
          <span className={missingBotCount > 0 ? styles.readyWarn : styles.readyOk}>
            {missingBotCount > 0 ? t('缺 {0} Bot', missingBotCount) : `${readyBotCount}/${botNodeCount} ${t('就绪')}`}
          </span>
        </div>
        <div className="space-y-1">
          {orderedNodes.map(n => {
            const num = String(orderById.get(n.id) ?? 1).padStart(2, '0')
            const bot = n.data.botActorId !== undefined ? botById.get(n.data.botActorId) : undefined
            return (
              <button
                key={n.id}
                type="button"
                className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-start text-xs transition-colors hover:bg-[var(--table-row-hover,var(--surface-row-hover))]"
                onClick={() => onSelectNode(n.id)}
              >
                <span className="w-6 font-mono text-[10.5px] font-semibold text-muted">#{num}</span>
                {n.data.kind === 'bot' && (
                  <BotCharacterAvatar avatar={bot?.botConfig?.avatar} seed={{ id: bot?.id, name: bot?.displayName ?? n.data.title, role: n.data.botRole }} mode="static" size={20} />
                )}
                <span className="min-w-0 flex-1 truncate font-medium">{n.data.title}</span>
                {n.data.kind === 'bot' && (
                  <span className={bot?.enabled ? styles.readyOk : styles.readyWarn}>{bot?.enabled ? t('就绪') : t('缺失')}</span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function BatchLimitField({ workflowId }: { workflowId: number }) {
  const [limit, setLimit] = useState(() => readBatchLimit(workflowId))
  const [failed, setFailed] = useState(false)
  function change(value: string) {
    const next = Number(value)
    const saved = saveBatchLimit(workflowId, next)
    setFailed(!saved)
    if (saved) setLimit(next)
  }

  return <Field id="wf-batch-limit" label={t('分批执行')}
    description={workflowId <= 0 ? t('保存编排流后可设置分批执行。') :
      t('默认关闭，接力和咨询按流程连续执行。开启后仅对本机此编排流的下次接力或咨询生效，按自动执行的 Bot 节点或咨询的 Bot 数量计数，到达上限后暂停。人工确认照常进行，此设置不限制并发数或费用。')}>
    <OptionSelect id="wf-batch-limit" disabled={workflowId <= 0} value={String(limit ?? 0)} onChange={change}
      options={batchLimits.map(count => ({ value: String(count), label: count ? t('每批 {0} 个', count) : t('关闭分批') }))} />
    {failed ? <ErrorLine message={t('分批设置保存失败，请检查本机存储权限。')} /> :
      limit === undefined && <ErrorLine message={t('无法读取分批设置，默认关闭分批执行。')} />}
  </Field>
}
