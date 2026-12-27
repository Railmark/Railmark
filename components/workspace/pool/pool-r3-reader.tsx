'use client'

import { ArrowRight } from 'lucide-react'
import { useState, useCallback, type ReactNode } from 'react'
import { requirementType, requirementTypeLabel } from '@/lib/requirement-type'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { directionOf } from '../dashboard/dashboard-data'
import { Direction, Person } from '../dashboard/dashboard-parts'
import { useCommentOnly } from '@/lib/discussion/permission'
import { PoolReader, type ReaderProps } from './pool-reader'
import { RequirementListDate } from '../requirement/requirement-list-date'
import { ActorPicker } from '../shared/actor-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import { StateLabel } from '../shared/status'
import { useBatchPlan } from '../version/batch-planning'
import { adjustment, type Result } from './pool-result'
import type { View } from './pool-toolbar'
import { ConflictLink, Timeline } from './timeline'
import { PoolDatePolicy, PoolImpact, PoolPreview } from './pool-planner-preview'
import styles from './pool-r3.module.scss'
import reader from './pool-r3-reader.module.scss'

export function PoolR3Reader({
  data,
  rows,
  item,
  childrenItems,
  source,
  expandToggle,
  navigation,
  onEditing,
  onBack,
  onRead,
  onOpen,
  onSaved,
}: {
  data: Workspace
  rows: Requirement[]
  item: Requirement
  childrenItems: Requirement[]
  source?: View
  navigation: ReaderProps['navigation']
  onEditing: (value: boolean) => void
  expandToggle?: ReactNode
  onBack: () => void
  onRead: (item: Requirement) => void
  onOpen: (item: Requirement) => void
  onSaved: (result: Result) => void
}) {
  const [editing, setEditing] = useState(false)
  const handleEdit = useCallback((value: boolean) => { setEditing(value); onEditing(value) }, [onEditing])
  const version = data.versions.find(v => v.id === item.versionId)
  const commentOnly = useCommentOnly()
  const readOnly = commentOnly || item.state === 'canceled' || !!item.versionId && version?.state !== 'open'
  const index = rows.indexOf(item)
  const skip = rows.slice(index + 1).find(r => !r.versionId) ?? rows.find(r => !r.versionId && r.id !== item.id)
  const store = useWorkspace.getState()
  const plan = useBatchPlan({
    data,
    ids: [item.id],
    autoSyncWhenClean: true,
    protectCompletedDates: true,
    initialVersionId: item.versionId || data.versions.find(v => v.state === 'open')?.id,
    onClose: (gap, command, options) =>
      onSaved(adjustment(data, command, options, (item.key || t('需求')) + t(' 的版本安排已更新'), gap)),
  })
  const targetVersion = data.versions.find(v => v.id === plan.value)
  const canSkip = !item.versionId && !!skip

  return (
    <section className={styles.r3Tray} aria-label={t('需求审阅')} aria-busy={plan.busy}>
      <div className={styles.r3Card}>
        <div className={styles.r3Main}>
          <PoolReader island navigation={navigation} onEditing={handleEdit} data={data} item={item} rows={rows} childrenItems={childrenItems} source={source}
            paneToggle={expandToggle} onBack={onBack} onRead={onRead} onOpen={onOpen} onSaved={onSaved} />
        </div>

        <aside inert={editing} className={`${styles.r3Rail} ${reader.rail}`} aria-label={t('属性与排期')}>
          <ScrollArea className={reader.scroll} viewportProps={{ size: 0, className: `${styles.r3RailBody} ${reader.viewport}` }}>
            <span className={styles.r3RailTitle}>{t('属性')}</span>
            <div className={styles.r3KvList}>
              <div className={styles.r3Kv}><span>{t('状态')}</span>{readOnly ? <StateLabel state={item.state} plain /> : <RequirementStatusPicker requirement={item} plain />}</div>
              <div className={styles.r3Kv}><span>{t('优先级')}</span>{readOnly ? <PriorityLabel priority={item.priority} /> : <PriorityPicker requirement={item} />}</div>
              <div className={styles.r3Kv}><span>{t('经办人')}</span>{readOnly ? <Person name={item.assignee} /> : (
                <ActorPicker actorId={item.assigneeActorId} value={item.assignee ?? ''} squadId={item.squadId ?? 0}
                  onChange={(assignee, assigneeActorId) => void store.saveRequirementEdit(item.id, { assignee, assigneeActorId, revision: item.revision })} />
              )}</div>
              <div className={styles.r3Kv}><span>{t('计划日')}</span>{readOnly ? <span className="tabular-nums">{item.plannedDate || t('未定日期')}</span> : <RequirementListDate item={item} />}</div>
              <div className={styles.r3Kv}><span>{t('业务线')}</span><button type="button" className="hover:text-accent-soft-foreground" onClick={() => store.openDirection(directionOf(item))}><Direction name={directionOf(item)} /></button></div>
              <div className={styles.r3Kv}><span>{t('类型')}</span><span className="text-foreground">{requirementTypeLabel(requirementType(item))}</span></div>
            </div>

            {!readOnly ? (
              <>
                <Timeline reader versions={data.versions} value={plan.value} plans={plan.details.map(d => d.req.plannedDate || '')}
                  onChange={plan.changeValue} disabled={plan.busy}
                  reset={!!item.versionId && (
                    <Button type="button" size="xs" variant={plan.value === 0 ? 'secondary' : 'ghost'} disabled={plan.busy}
                      aria-pressed={plan.value === 0} onClick={() => plan.changeValue(plan.value === 0 ? item.versionId : 0)}>
                      {plan.value === 0 ? t('保留原版本') : t('移出版本')}
                    </Button>
                  )} />
                <PoolDatePolicy version={targetVersion} plan={plan} />
                {(plan.stale || plan.outsideCount > 0 || (plan.changed > 0 && plan.details.length > 1)) && <PoolPreview plan={plan} />}
              </>
            ) : (
              <p className="text-xs text-muted">{item.state === 'canceled' || commentOnly ? t('正文只读，仍可评论和咨询 Bot。') : t('所属版本已发布或不可用，需求只读。')}</p>
            )}
          </ScrollArea>

          {!readOnly && (
            <div className={styles.r3RailFoot}>
              <PoolImpact plan={plan} data={data} />
              {plan.stale && <p role="alert" className="text-xs text-danger">{t('规划已更新，请核对当前值并重新预览。')}</p>}
              <ErrorLine message={plan.error} />
              {(plan.stale || plan.error) && <Button size="xs" variant="outline" disabled={plan.busy} onClick={plan.refresh}>{t('重新预览')}</Button>}
              {plan.outsideCount && !plan.dates ? <ConflictLink /> : null}
              <Button size="sm" className="w-full rounded-full" isPending={plan.busy} disabled={plan.blocked || plan.busy} onClick={plan.submit}>
                {plan.value === 0 ? t('确认移出版本')
                  : !targetVersion || !plan.changed ? t('安排版本')
                    : t('移入 {0}{1}', targetVersion.name.split(' ')[0], canSkip ? t(' 并继续') : '')}
                {canSkip && <ArrowRight aria-hidden />}
              </Button>
              {canSkip && (
                <Button size="xs" variant="ghost" className="w-full rounded-full" disabled={plan.busy} onClick={() => onRead(skip)}>
                  {t('暂不安排')}
                </Button>
              )}
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}
