import { ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronUp, Copy, Package } from 'lucide-react'
import { useState } from 'react'
import { requirementCategoryLabel } from '@/lib/constants'
import { Desk, type Requirement, type Workspace } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { directionOf } from '../dashboard/dashboard-data'
import { Direction, IssueState, Person } from '../dashboard/dashboard-parts'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { RequirementListDate } from '../requirement/requirement-list-date'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import type { Result } from './pool-result'
import { PoolPlanner } from './pool-planner'
import { views, type View } from './pool-toolbar'
import styles from './pool.module.scss'

export function PoolReader({ data, rows, item, childrenItems, source, onBack, onRead, onOpen, onSaved }: {
  data: Workspace, rows: Requirement[], item: Requirement, childrenItems: Requirement[], source?: View,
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
    {source && <Button size="xs" variant="ghost" onClick={onBack}><ArrowLeft aria-hidden />{t('返回')}{views[source]}</Button>}
    <span className="font-mono text-accent-soft-foreground">{item.key}</span>
    <Button size="icon-xs" variant="ghost" title={t('复制需求编号')} onClick={() => void copy()}>
      {copied === t('已复制') ? <Check aria-hidden /> : <Copy aria-hidden />}</Button>
    <span role="status">{copied}</span>
    <div className="ms-auto flex items-center gap-1">
      <Button size="icon-xs" variant="ghost" title={t('上一条')} disabled={index < 1} onClick={() => onRead(rows[index - 1])}><ChevronUp aria-hidden /></Button>
      <span className="font-mono">{index + 1} / {rows.length}</span>
      <Button size="icon-xs" variant="ghost" title={t('下一条')} disabled={!next} onClick={() => onRead(next)}><ChevronDown aria-hidden /></Button>
      <span className={styles.divider} />
      <Button size="xs" variant="ghost" onClick={() => onOpen(item)}>{t('打开详情')}<ArrowUpRight aria-hidden /></Button>
    </div>
  </header>
  const notes = item.acceptance.trim().split(/\n+|(?<=。)/).map(s => s.trim()).filter(Boolean)
  const body = <>
    <h2 className={styles.title}>{item.title}</h2>
    <div className={styles.tags}>
      {readOnly ? <IssueState item={item} /> : <RequirementStatusPicker requirement={item} className="h-7 px-0" />}
      <span className={styles.divider} />
      <button type="button" onClick={() => store.openDirection(directionOf(item))}><Direction name={directionOf(item)} /></button>
      <span className={styles.divider} />{requirementCategoryLabel(item.category)}
      {item.labels.map(label => <span key={label}>#{label}</span>)}
    </div>
    <div className={styles.facts}>
      <div><span>{t('经办人')}</span><Person name={item.assignee} /></div>
      <div><span>{t('优先级')}</span>{readOnly ? <PriorityLabel priority={item.priority} /> :
        <PriorityPicker requirement={item} className="-ms-1 px-1" />}</div>
      <div><span>{t('计划日')}</span>{readOnly ? <span>{item.plannedDate || t('未定日期')}</span> : <RequirementListDate item={item} />}</div>
      <div><span>{t('所属版本')}</span>{version ?
        <button type="button" title={version.name} onClick={() => store.openVersion(version.id)}>
          <Package size={13} aria-hidden /><span className="truncate">{version.name}</span></button> : <span>{t('待排期')}</span>}</div>
    </div>
    <div className={styles.notes}>
      <div><h3>{t('需求背景')}</h3><p>{item.background || <span className="text-muted">{t('暂无背景说明')}</span>}</p></div>
      <div><h3>{t('验收标准')}</h3>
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
    <ScrollViewport className={`${styles.body} rm-enter`}>{body}<p className="py-4 text-muted">{t('所属版本已发布或不可用，需求只读。')}</p></ScrollViewport>
  </section>
  return <PoolPlanner data={data} ids={[item.id]} single={item.versionId} header={header}
    onCancel={() => { if (skip) onRead(skip) }} canSkip={!!skip && !item.versionId} onSaved={onSaved}>{body}</PoolPlanner>
}
