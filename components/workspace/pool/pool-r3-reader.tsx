'use client'

import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronUp, Copy } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { requirementCategoryLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import { Desk, type Requirement, type Workspace } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { directionOf } from '../dashboard/dashboard-data'
import { Direction, IssueState, Person } from '../dashboard/dashboard-parts'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { RequirementListDate } from '../requirement/requirement-list-date'
import { ActorPicker } from '../shared/actor-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import { StateLabel } from '../shared/status'
import { useBatchPlan } from '../version/batch-planning'
import { adjustment, type Result } from './pool-result'
import { views, type View } from './pool-toolbar'
import { ConflictLink, DateConflict, Timeline } from './timeline'
import styles from './pool-r3.module.scss'

export function PoolR3Reader({
  data,
  rows,
  item,
  childrenItems,
  source,
  expandToggle,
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
  expandToggle?: ReactNode
  onBack: () => void
  onRead: (item: Requirement) => void
  onOpen: (item: Requirement) => void
  onSaved: (result: Result) => void
}) {
  const [copied, setCopied] = useState('')
  const version = data.versions.find(v => v.id === item.versionId)
  const readOnly = !!item.versionId && version?.state !== 'open'
  const index = rows.indexOf(item)
  const next = rows[index + 1]
  const skip = rows.slice(index + 1).find(r => !r.versionId) ?? rows.find(r => !r.versionId && r.id !== item.id)
  const store = useWorkspace.getState()
  const plan = useBatchPlan({
    data,
    ids: [item.id],
    autoSyncWhenClean: true,
    initialVersionId: item.versionId || data.versions.find(v => v.state === 'open')?.id,
    onClose: (gap, command) => onSaved(adjustment(data, command, (item.key || t('需求')) + t(' 的版本安排已更新'), gap)),
  })
  const targetVersion = data.versions.find(v => v.id === plan.value)
  const canSkip = !item.versionId && !!skip
  const notes = item.acceptance.trim().split(/\n+|(?<=。)/).map(s => s.trim()).filter(Boolean)

  async function copy() {
    try {
      try { await Desk.copyText(item.key) } catch { await navigator.clipboard.writeText(item.key) }
      setCopied(t('已复制'))
    } catch { setCopied(t('复制失败')) }
    setTimeout(() => setCopied(''), 1800)
  }

  return (
    <section className={styles.r3Tray} aria-label={t('需求审阅')} aria-busy={plan.busy}>
      <div className={styles.r3Card}>
        <div className={styles.r3Main}>
          <header className={styles.r3DocBar}>
            {expandToggle}
            {source && <Button size="xs" variant="ghost" onClick={onBack}><ArrowLeft aria-hidden />{t('返回')}{views[source]}</Button>}
            <span className="font-mono text-xs font-semibold text-accent-soft-foreground">{item.key}</span>
            <Button size="icon-xs" variant="ghost" className="rounded-full" title={t('复制需求编号')} onClick={() => void copy()}>
              {copied === t('已复制') ? <Check aria-hidden /> : <Copy aria-hidden />}
            </Button>
            {copied && <span role="status" className="text-[11px] text-muted">{copied}</span>}
            <div className="ms-auto flex items-center gap-1.5">
              <div className="inline-flex h-6.5 items-center gap-0.5 rounded-full border border-border/70 bg-surface px-1 text-[11px] text-muted">
                <Button size="icon-xs" variant="ghost" className="size-5 rounded-full" title={t('上一条')} disabled={index < 1} onClick={() => onRead(rows[index - 1])}><ChevronUp aria-hidden /></Button>
                <span className="font-mono tabular-nums px-1">{index + 1} / {rows.length}</span>
                <Button size="icon-xs" variant="ghost" className="size-5 rounded-full" title={t('下一条')} disabled={!next} onClick={() => onRead(next)}><ChevronDown aria-hidden /></Button>
              </div>
              <Button size="xs" variant="ghost" className="rounded-full" onClick={() => onOpen(item)}>{t('打开详情')}<ArrowUpRight aria-hidden /></Button>
            </div>
          </header>

          <ScrollArea className={styles.r3DocScroll} viewportProps={{ size: 0, className: styles.r3DocBody }}>
            <h2 className={styles.r3DocTitle}>{item.title}</h2>
            <div className={styles.r3Section}>
              <h3>{t('需求背景')}</h3>
              <p>{item.background || <span className="text-muted">{t('暂无背景说明')}</span>}</p>
            </div>
            <div className={styles.r3Section}>
              <h3>{t('验收标准')}</h3>
              {notes.length ? <ol>{notes.map((n, i) => <li key={i}>{n}</li>)}</ol> : <p className="text-muted">{t('暂未填写验收标准')}</p>}
            </div>
            {childrenItems.length > 0 && (
              <div className={styles.r3Section}>
                <h3>{t('子任务')} · {childrenItems.length}</h3>
                <div className="flex flex-col gap-1">
                  {childrenItems.map(child => (
                    <div key={child.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--table-row-hover)]">
                      <Button size="xs" variant="ghost" className="me-auto max-w-full" onClick={() => onOpen(child)}>
                        <span className="font-mono text-muted">{child.key}</span><span className="truncate">{child.title}</span>
                      </Button>
                      {readOnly ? <IssueState item={child} /> : <><RequirementStatusPicker requirement={child} compact /><PriorityPicker requirement={child} compact /></>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {item.projects.length > 0 && (
              <div className={styles.r3Section}>
                <h3>{t('关联项目 ·')} {item.projects.length}</h3>
                <DeliveryGroups scope="version" requirementId={item.id} requirementRevision={item.revision} editable={!readOnly}
                  deliveries={item.projects} onProject={store.openProject} onGit={store.setGit} />
              </div>
            )}
          </ScrollArea>
        </div>

        <aside className={styles.r3Rail} aria-label={t('属性与排期')}>
          <ScrollArea className={styles.r3RailScroll} viewportProps={{ size: 0, className: styles.r3RailBody }}>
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
              <div className={styles.r3Kv}><span>{t('类型')}</span><span className="text-foreground">{requirementCategoryLabel(item.category)}</span></div>
            </div>

            {!readOnly ? (
              <>
                <span className={`${styles.r3RailTitle} mt-1`}>{t('入版排期')}</span>
                <Timeline versions={data.versions} value={plan.value} plans={plan.details.map(d => d.req.plannedDate || '')}
                  onChange={plan.changeValue} disabled={plan.busy}
                  reset={!!item.versionId && (
                    <Button type="button" size="xs" variant={plan.value === 0 ? 'secondary' : 'ghost'} disabled={plan.busy}
                      aria-pressed={plan.value === 0} onClick={() => plan.changeValue(plan.value === 0 ? item.versionId : 0)}>
                      {plan.value === 0 ? t('保留原版本') : t('退回待排期')}
                    </Button>
                  )} />
                <DateConflict version={targetVersion} items={plan.details.map(d => d.req)} method={plan.dates} choose={plan.setDates} disabled={plan.busy} />
              </>
            ) : (
              <p className="text-xs text-muted">{t('所属版本已发布或不可用，需求只读。')}</p>
            )}
          </ScrollArea>

          {!readOnly && (
            <div className={styles.r3RailFoot}>
              {plan.stale && <p role="alert" className="text-xs text-danger">{t('规划已更新，请核对当前值并重新预览。')}</p>}
              <ErrorLine message={plan.error} />
              {plan.outsideCount && !plan.dates ? <ConflictLink /> : null}
              <Button size="sm" className="w-full rounded-full" isPending={plan.busy} disabled={plan.blocked || plan.busy} onClick={plan.submit}>
                {plan.value === 0 ? t('确认退回待排期')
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
