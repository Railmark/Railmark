'use client'

import { Activity, ChevronUp, ClipboardCheck, FileCheck2, History, ListChecks, MessagesSquare, Package } from 'lucide-react'
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { REQUIREMENT_STATES } from '@/lib/constants'
import { latest } from '@/lib/collab/documents'
import { openSession } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import type { Requirement, Version } from '@/lib/mygo'
import { readingDocument } from '@/lib/requirement-document'
import { displayDate } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import type { Thread } from '../discussion/use-discussion'
import { useActivityLogs } from './activity'
import { CollabLaunch, useRequirementSession } from './collab-launch'
import { handoffActions, handoffActor } from './handoff-history'
import { issueStage } from './issue-stage'
import styles from './requirement-stage.module.scss'
import emptyStyles from './requirement-detail-empty.module.scss'

export function useStageDisclosure() {
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLElement>(null)
  const button = <Button type="button" variant="ghost" size="icon-xs" title={t('变更记录')} aria-label={t('变更记录')}
    aria-controls={id} aria-expanded={open} onClick={() => {
      setOpen(!open)
      requestAnimationFrame(() => {
        root.current?.scrollIntoView({ block: 'nearest' })
        root.current?.focus({ preventScroll: true })
      })
    }}><History aria-hidden /></Button>
  return { open, setOpen, id, root, button }
}

type Props = {
  item: Requirement, thread: Thread, readOnly: boolean, version?: Version, childrenItems: Requirement[]
  disclosure: ReturnType<typeof useStageDisclosure>, plan?: ReactNode
  onLeave?: (navigate: () => void) => void, onDiscuss?: () => void
}

function Records({ item, childrenItems, thread, onDiscuss, onLeave = run => run(), checks }: Props & { checks?: string }) {
  const { result, loadError, retry } = useActivityLogs(item.id, item.updatedAt)
  const history = useWorkspace(s => s.data?.planning?.handoffs)
  const session = useRequirementSession(item.id)
  const report = session && latest(session, 'report')
  const facts = [
    ...thread.rows.filter(row => !row.replyTo).map(row => ({
      time: row.createdAt, title: [row.authorName, row.resolvedAt ? t('已解决') : t('未解决')].join(' · '), note: row.body,
    })),
    ...history?.filter(event => event.requirementId === item.id).map(event => ({
      time: event.createdAt, title: handoffActions[event.action] ?? t('更新记录'),
      note: [handoffActor(event), event.reason || event.summary].filter(Boolean).join(' · '),
    })) ?? [],
    ...result?.map(entry => ({
      time: entry.createdAt, title: entry.kind === 'bot' ? t('Bot 执行') : entry.kind === 'note' ? t('工作日志') : t('自动记录'),
      note: entry.text,
    })) ?? [],
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  const [limit, setLimit] = useState(5)
  const links = thread.rows.length > 0 || item.state === 'in_review'
  return <div className={styles.history}>
    {checks && <p>{checks}</p>}
    {!!childrenItems.length && <p>{t('子任务 · {0} / {1}', childrenItems.filter(c => c.state === 'done').length, childrenItems.length)}</p>}
    {item.projects.map((p, i) => <p key={i}>
      <strong>{p.projectName}</strong> · {p.state === 'merged' ? t('已合入') : REQUIREMENT_STATES.find(s => s.id === p.state)?.label ?? t('待核对')}{p.branch && ' · ' + p.branch}
    </p>)}
    {session && report && <Button size="xs" variant="secondary" onClick={() => onLeave(() => openSession(session.id, report.id))}>
      <FileCheck2 aria-hidden />{t('验收报告')} v{report.version}
    </Button>}
    {!!facts.length && <ol>{facts.slice(0, limit).map(({ time, title, note }, index) =>
      <li key={index}><strong><time dateTime={time}>{displayDate(time, 'time')}</time> · {title}</strong>
        <span>{note}</span>
      </li>)}</ol>}
    {facts.length > limit && <Button size="xs" variant="ghost" onClick={() => setLimit(limit + 10)}>{t('显示更多')}</Button>}
    {loadError ? <p role="alert">{t('日志读取失败：{0}', loadError)} <Button size="xs" variant="outline" onClick={retry}>{t('重试')}</Button></p> :
      !result ? <p role="status">{t('正在读取日志…')}</p> : !facts.length && <p>{t('暂无日志记录')}</p>}
    {links && <Button size="xs" variant="ghost" className="text-accent-soft-foreground" onClick={() => {
      onDiscuss?.()
      const comment = issueStage(item, thread.rows).comment
      requestAnimationFrame(() => thread.jump(comment?.id))
    }}><MessagesSquare aria-hidden />{t('前往讨论')}</Button>}
  </div>
}

export function RequirementStage(props: Props) {
  const { item, thread, disclosure, version, plan, readOnly, onLeave } = props
  const { id, open, setOpen, root } = disclosure
  const session = useRequirementSession(item.id)
  const { state } = item
  const checks = useMemo(() => {
    if (state !== 'testing' && state !== 'done') return
    const items = readingDocument(item).content?.filter(n => n.type === 'acceptance' && n.content?.length)
    return items?.length ? t('验收清单 · {0} / {1}', items.filter(n => n.attrs?.done).length, items.length) : undefined
  }, [state, item])
  const report = session && latest(session, 'report')
  const { title, note, action } = issueStage(item, thread.rows, version?.name, report, checks)
  const Icon = state === 'backlog' ? Package : state === 'todo' ? MessagesSquare : state === 'in_review' ? ClipboardCheck
    : state === 'testing' ? ListChecks : state === 'in_progress' ? Activity : History
  const canLaunch = !item.parentId && !readOnly && !session && state !== 'canceled' && state !== 'done'
  const launch = canLaunch && state === 'todo'
  if (state === 'backlog' && !open) {
    return (
      <section className={emptyStyles.backlogPill} aria-label={t('需求阶段')} tabIndex={-1} ref={root}>
        <Package size={14} aria-hidden="true" className="shrink-0 text-muted" />
        <strong>{title}</strong>
        {note && <span className="truncate">{note}</span>}
        <div className="ms-auto flex items-center gap-1.5">
          {plan}
          <Button type="button" size="xs" variant="ghost" className="rounded-full" aria-expanded={open}
            aria-controls={id} onClick={() => setOpen(true)}>
            <History aria-hidden="true" className="size-3.5" />{action}
          </Button>
        </div>
      </section>
    )
  }
  return <section className={styles.stage} aria-label={t('需求阶段')} tabIndex={-1} ref={root}>
    <div className={styles.row}>
      <Icon size={18} aria-hidden />
      <div className={styles.summary}><strong>{title}</strong>{note && <OverflowTip>{note}</OverflowTip>}</div>
      {!open && state === 'backlog' && plan ? plan :
       !open && launch ? <CollabLaunch requirement={item} onLeave={onLeave} stage /> :
       <Button type="button" size="xs" variant={open ? 'ghost' : 'default'} aria-expanded={open}
          aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? <ChevronUp aria-hidden /> : <Icon aria-hidden />}{open ? t('收起') : action}
       </Button>}
    </div>
    <div id={id} hidden={!open} className={styles.expanded}>
      {open && <Records {...props} checks={checks} />}
      {open && canLaunch && !launch && <CollabLaunch requirement={item} onLeave={onLeave} secondary />}
    </div>
  </section>
}
