import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowLeft, ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronUp, Copy, Package } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { requirementCategoryLabel } from '@/lib/constants'
import { Desk, type Requirement, type Workspace } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { directionOf } from '../dashboard/dashboard-data'
import { Direction, IssueState, Person } from '../dashboard/dashboard-parts'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { RequirementListDate } from '../requirement/requirement-list-date'
import { ActorPicker } from '../shared/actor-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import { StateLabel } from '../shared/status'
import type { Result } from './pool-result'
import { PoolPlanner } from './pool-planner'
import { views, type View } from './pool-toolbar'
import styles from './pool.module.scss'

export function PoolReader({ data, rows, item, childrenItems, source, paneToggle, onBack, onRead, onOpen, onSaved }: {
  data: Workspace, rows: Requirement[], item: Requirement, childrenItems: Requirement[], source?: View, paneToggle?: ReactNode,
  onBack: () => void, onRead: (item: Requirement) => void, onOpen: (item: Requirement) => void,
  onSaved: (result: Result) => void
}) {
  const [copied, setCopied] = useState('')
  const version = data.versions.find(v => v.id === item.versionId)
  const readOnly = !!item.versionId && version?.state !== 'open'
  const index = rows.indexOf(item)
  const next = rows[index + 1]
  const skip = rows.slice(index + 1).find(r => !r.versionId) ?? rows.find(r => !r.versionId && r.id !== item.id)
  const store = useWorkspace.getState()
  async function copy() {
    try {
      try { await Desk.copyText(item.key) } catch { await navigator.clipboard.writeText(item.key) }
      setCopied(t('已复制'))
    } catch { setCopied(t('复制失败')) }
    setTimeout(() => setCopied(''), 1800)
  }

  const header = <header className={styles.bar}>
    {paneToggle}
    {source && <Button size="xs" variant="ghost" onClick={onBack}><ArrowLeft aria-hidden />{t('返回')}{views[source]}</Button>}
    <span className="font-mono text-xs font-semibold text-accent-soft-foreground">{item.key}</span>
    <Button size="icon-xs" variant="ghost" title={t('复制需求编号')} onClick={() => void copy()}>
      {copied === t('已复制') ? <Check aria-hidden /> : <Copy aria-hidden />}</Button>
    {copied && <span role="status" className="text-[11px] text-muted">{copied}</span>}
    <div className="ms-auto flex items-center gap-1.5">
      <div className={styles.stepper}>
        <Button size="icon-xs" variant="ghost" title={t('上一条')} disabled={index < 1} onClick={() => onRead(rows[index - 1])}><ChevronUp aria-hidden /></Button>
        <span className="font-mono tabular-nums">{index + 1} / {rows.length}</span>
        <Button size="icon-xs" variant="ghost" title={t('下一条')} disabled={!next} onClick={() => onRead(next)}><ChevronDown aria-hidden /></Button>
      </div>
      <span className={styles.divider} aria-hidden="true" />
      <Button size="xs" variant="ghost" onClick={() => onOpen(item)}>{t('打开详情')}<ArrowUpRight aria-hidden /></Button>
    </div>
  </header>

  const notes = item.acceptance.trim().split(/\n+|(?<=。)/).map(s => s.trim()).filter(Boolean)
  const body = <>
    <h2 className={styles.title}>{item.title}</h2>
    <div className={styles.propsBar}>
      {readOnly ? <span className={styles.propChip}><StateLabel state={item.state} plain /></span>
        : <RequirementStatusPicker requirement={item} plain className={styles.propAction} />}
      {readOnly ? (
        <span className={cn(styles.propChip, styles.propPerson)}>
          <Person name={item.assignee} />
        </span>
      ) : (
        <span className={styles.propActorWrap}>
          <ActorPicker actorId={item.assigneeActorId} value={item.assignee ?? ''} squadId={item.squadId ?? 0}
            onChange={(assignee, assigneeActorId) => void store.saveRequirementEdit(item.id, { assignee, assigneeActorId, revision: item.revision })} />
        </span>
      )}
      {readOnly ? <span className={styles.propChip}><PriorityLabel priority={item.priority} /></span>
        : <PriorityPicker requirement={item} className={styles.propAction} />}
      {readOnly ? (
        <span className={styles.propChip}>
          <span className={styles.propLabel}>{t('计划日')}</span>
          <CalendarDays aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className={item.plannedDate ? 'tabular-nums' : 'text-muted'}>{item.plannedDate || t('未定日期')}</span>
        </span>
      ) : (
        <RequirementListDate item={item} prefix={<span className={styles.propLabel}>{t('计划日')}</span>} className={styles.propAction} />
      )}
      {version ? (
        <Button type="button" variant="ghost" size="xs" aria-label={`${t('所属版本')} ${version.name}`} tooltip={version.name}
          onClick={() => store.openVersion(version.id)} className={cn(styles.propAction, styles.verBtn)}>
          <span className={styles.propLabel}>{t('所属版本')}</span>
          <Package aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className={cn('truncate', styles.verValue)}>{version.name}</span>
        </Button>
      ) : (
        <span className={styles.propChip} data-accent="true">
          <span className={styles.propLabel}>{t('所属版本')}</span>
          <span>{t('待排期')}</span>
        </span>
      )}
      <span className={styles.propMeta}>
        <button type="button" className={styles.metaLink} onClick={() => store.openDirection(directionOf(item))}><Direction name={directionOf(item)} /></button>
        <span className={styles.metaDot} aria-hidden="true">·</span>
        <span>{requirementCategoryLabel(item.category)}</span>
        {item.labels.map(label => <span key={label} className={styles.metaTag}>#{label}</span>)}
      </span>
    </div>
    <div className={styles.notes}>
      <div className={styles.noteCard}>
        <h3>{t('需求背景')}</h3>
        <p>{item.background || <span className="text-muted">{t('暂无背景说明')}</span>}</p>
      </div>
      <div className={styles.noteCard}>
        <h3>{t('验收标准')}</h3>
        {notes.length ? <ol>{notes.map((note, i) => <li key={i}>{note}</li>)}</ol> : <p className="text-muted">{t('暂未填写验收标准')}</p>}
      </div>
    </div>
    {childrenItems.map(child => <div key={child.id} className={styles.line}>
      <Button size="xs" variant="ghost" className="me-auto max-w-full" onClick={() => onOpen(child)}>
        <span className="font-mono text-muted">{child.key}</span><span className="truncate">{child.title}</span></Button>
      {readOnly ? <IssueState item={child} /> : <><RequirementStatusPicker requirement={child} compact />
        <PriorityPicker requirement={child} compact /><RequirementListDate item={child} /></>}
    </div>)}
    {!!item.projects.length && <details className={styles.more}>
      <summary>{t('关联项目 ·')} {item.projects.length}</summary>
      <DeliveryGroups scope="version" requirementId={item.id} requirementRevision={item.revision} editable={!readOnly} deliveries={item.projects}
        onProject={store.openProject} onGit={store.setGit} />
    </details>}
  </>
  if (readOnly) return <section className={styles.panel} aria-label={t('需求审阅')}>{header}
    <ScrollArea className={styles.plannerBody} viewportProps={{ size: 4, className: `${styles.body} ${styles.plannerViewport}` }}>
      {body}<p className="py-4 text-muted">{t('所属版本已发布或不可用，需求只读。')}</p>
    </ScrollArea>
  </section>
  return <PoolPlanner data={data} ids={[item.id]} single={item.versionId} header={header} companion
    onCancel={() => { if (skip) onRead(skip) }} canSkip={!!skip && !item.versionId} onSaved={onSaved}>{body}</PoolPlanner>
}
