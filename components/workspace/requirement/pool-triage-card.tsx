'use client'

import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { OverflowTip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { PoolDatePolicy, PoolImpact, PoolPreview } from '../pool/pool-planner-preview'
import { adjustment, type Result } from '../pool/pool-result'
import { ConflictLink, Timeline } from '../pool/timeline'
import { useBatchPlan } from '../version/batch-planning'

export function PoolTriageCard({
  requirement,
  rows,
  onSelectNext,
  onSaved,
}: {
  requirement: Requirement
  rows?: Requirement[]
  onSelectNext?: (next: Requirement) => void
  onSaved?: (result: Result) => void
}) {
  const data = useWorkspace(s => s.data)
  if (!data) return null
  const openVersions = data.versions.filter(v => v.state === 'open')
  if (!openVersions.length) return null

  return (
    <PoolTriageInner
      data={data}
      requirement={requirement}
      rows={rows ?? []}
      initialVersionId={openVersions[0].id}
      onSelectNext={onSelectNext}
      onSaved={onSaved}
    />
  )
}

function PoolTriageInner({
  data,
  requirement,
  rows,
  initialVersionId,
  onSelectNext,
  onSaved,
}: {
  data: Workspace
  requirement: Requirement
  rows: Requirement[]
  initialVersionId: number
  onSelectNext?: (next: Requirement) => void
  onSaved?: (result: Result) => void
}) {
  const index = rows.findIndex(r => r.id === requirement.id)
  const skip = (index >= 0 ? rows.slice(index + 1).find(r => !r.versionId) : undefined)
    ?? rows.find(r => !r.versionId && r.id !== requirement.id)

  const plan = useBatchPlan({
    data,
    ids: [requirement.id],
    autoSyncWhenClean: true,
    protectCompletedDates: true,
    initialVersionId: requirement.versionId || initialVersionId,
    onClose: (gap, command, options) => {
      const res = adjustment(data, command, options, (requirement.key || t('需求')) + t(' 的版本安排已更新'), gap)
      onSaved?.(res)
      if (!requirement.versionId && skip && onSelectNext) onSelectNext(skip)
    },
  })

  const targetVersion = data.versions.find(v => v.id === plan.value)
  const canSkip = !requirement.versionId && !!skip && !!onSelectNext
  const submitLabel = !targetVersion || !plan.changed
    ? t('安排版本')
    : t('移入 {0}{1}', targetVersion.name.split(' ')[0], canSkip ? t(' 并继续') : '')

  return (
    <section aria-label={t('入版排期')} className="space-y-2.5 pt-1">
      <Timeline
        reader
        versions={data.versions}
        value={plan.value}
        plans={plan.details.map(d => d.req.plannedDate || '')}
        onChange={plan.changeValue}
        disabled={plan.busy}
      />
      <PoolDatePolicy version={targetVersion} plan={plan} />
      {(plan.stale || plan.outsideCount > 0 || (plan.changed > 0 && plan.details.length > 1)) && <PoolPreview plan={plan} />}
      <div className="space-y-1.5 pt-1">
        <PoolImpact plan={plan} data={data} />
        {plan.stale && <p role="alert" className="text-xs text-danger">{t('规划已更新，请核对当前值并重新预览。')}</p>}
        <ErrorLine message={plan.error} />
        {(plan.stale || plan.error) && (
          <Button size="xs" variant="outline" disabled={plan.busy} onClick={plan.refresh}>{t('重新预览')}</Button>
        )}
        {plan.outsideCount && !plan.dates ? <ConflictLink /> : null}
        <Button
          size="sm"
          className="w-full max-w-full overflow-hidden rounded-full"
          isPending={plan.busy}
          disabled={plan.blocked || plan.busy}
          onClick={plan.submit}
        >
          <OverflowTip className="min-w-0 truncate">{submitLabel}</OverflowTip>
          {canSkip && <ArrowRight className="shrink-0" aria-hidden />}
        </Button>
        {canSkip && (
          <Button
            size="xs"
            variant="ghost"
            className="w-full rounded-full"
            disabled={plan.busy}
            onClick={() => onSelectNext(skip)}
          >
            {t('暂不安排')}
          </Button>
        )}
      </div>
    </section>
  )
}
