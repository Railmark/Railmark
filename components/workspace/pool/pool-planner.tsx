import { t } from '@/lib/i18n'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Workspace } from '@/lib/mygo'
import { useCommentOnly } from '@/lib/discussion/permission'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { fields, useBatchPlan } from '../version/batch-planning'
import { BatchLayout, batchAction, batchOutcome } from './pool-batch-layout'
import { adjustment, type Result } from './pool-result'
import { ConflictLink, Timeline } from './timeline'
import { PoolDatePolicy, PoolImpact, PoolPreview } from './pool-planner-preview'
import styles from './pool.module.scss'

export function PoolPlanner({ data, ids, single, children, header, paneToggle, companion, onCancel, onSaved, canSkip, visibleIds, onSelectionChange }: {
  visibleIds?: ReadonlySet<number>, onSelectionChange?: (ids: Set<number>) => void,
  data: Workspace, ids: number[], single?: number, children?: ReactNode, header?: ReactNode, paneToggle?: ReactNode,
  companion?: boolean, onCancel: () => void, onSaved: (result: Result) => void, canSkip?: boolean
}) {
  const batch = single === undefined
  const readOnly = useCommentOnly()
  const plan = useBatchPlan({
    data, ids, autoSyncWhenClean: true, protectCompletedDates: true, changedOnly: batch,
    initialVersionId: batch ? -1 : single || data.versions.find(v => v.state === 'open')?.id,
    onClose: (gap, command, choices) => {
      const result = batch ? batchOutcome(plan, visibleIds)
        : { text: (data.requirements.find(r => r.id === ids[0])?.key || t('需求')) + t(' 的版本安排已更新') }
      onSaved({ ...adjustment(data, command, choices, result.text, gap), ...result })
    },
  })
  const { field, value, dates, busy, error, target, details, missing, changed,
    outsideCount, stale, blocked, changeValue, refresh, submit } = plan
  const version = data.versions.find(v => v.id === value)
  const moving = field === 'versionId'
  const showPreview = details.length > 1 || stale || outsideCount > 0
  const next = !batch && !single && canSkip
  const hint = !ids.length ? t('先在队列中勾选需求') : !target ? t('请选择目标 {0}', fields[field])
    : !changed ? (batch ? t('没有需要保存的变更') : t('当前已在此版本')) : batch ? t('将变更 {0} 条，{1} 条不变', changed, details.length - changed)
    : dates === 'clamp' && outsideCount ? t('{0} 条计划日调整至版本边界', outsideCount)
    : dates === 'clear' && outsideCount ? t('清空 {0} 条越界计划日', outsideCount) : t('保留原计划日')
  const planNode = !batch && moving && (
    <div className={cn(styles.planCard, companion && styles.companionPlan)}>
      <Timeline versions={data.versions} value={value} plans={details.map(d => d.req.plannedDate || '')}
        onChange={changeValue} disabled={busy}
        reset={!batch && !!single && <Button type="button" size="xs" variant={value === 0 ? 'secondary' : 'ghost'}
          disabled={busy} aria-pressed={value === 0} onClick={() => changeValue(value === 0 ? single : 0)}>
          {value === 0 ? t('保留原版本') : t('移出版本')}</Button>} />
      <PoolDatePolicy version={version} plan={plan} />
    </div>
  )
  const previewNode = !batch && showPreview && details.length > 0 && <PoolPreview plan={plan} />
  const footerNode = (
    <footer className={cn(styles.footer, (companion || batch) && styles.companionFoot)}>
      {readOnly ? <p role="alert" className="w-full text-danger">{t('无调整权限，请联系团队管理员。')}</p>
        : <PoolImpact plan={plan} data={data} />}
      {missing && <p role="alert" className="w-full text-danger">{t('选中项已被移除，请取消并重新选择。')}</p>}
      {stale && <p role="alert" className="w-full text-danger">{t('规划已更新，请核对当前值并重新预览。')}</p>}
      <ErrorLine message={error} />
      {outsideCount && !dates ? <ConflictLink /> : <span className="me-auto text-muted" role="status">{hint}</span>}
      {canSkip && <Button size="xs" type="button" variant="ghost" onClick={onCancel} disabled={busy}>
        {t('暂不安排')}</Button>}
      {(stale || error) && <Button size="xs" type="button" variant="outline" disabled={busy} onClick={refresh}>{t('重新预览')}</Button>}
      <Button size="xs" type="button" isPending={busy} disabled={blocked || busy || readOnly} onClick={submit}>
        {batch ? batchAction(plan) : value === 0 ? t('确认移出版本') : !version || !changed ? t('安排版本')
          : t('移入 {0}{1}', version.name.split(' ')[0], next ? t(' 并继续') : '')}{next && <ArrowRight aria-hidden />}
      </Button>
    </footer>
  )
  if (batch) return <BatchLayout {...{ data, ids, plan, visibleIds, paneToggle, onSelectionChange }} footer={footerNode} />
  return <section className={cn(styles.panel, styles.reviewPanel)} aria-label={t('需求审阅')} aria-busy={busy}>
    {header}
    {companion ? (
      <div className={styles.studioSplit}>
        <ScrollArea className={styles.studioMain} viewportProps={{ size: 0, className: `${styles.body} ${styles.plannerViewport}` }}>
          {children}
          {previewNode}
        </ScrollArea>
        <aside className={styles.studioCompanion} aria-label={t('规划与排期')}>
          <ScrollArea className={styles.companionScroll} viewportProps={{ size: 0, className: styles.companionInner }}>
            {planNode}
          </ScrollArea>
          {footerNode}
        </aside>
      </div>
    ) : (
      <>
        <ScrollArea className={styles.plannerBody} viewportProps={{ size: 0, className: `${styles.body} ${styles.plannerViewport}` }}>
          {children}
          {planNode}
          {previewNode}
        </ScrollArea>
        {footerNode}
      </>
    )}
  </section>
}
