'use client'

import { t } from '@/lib/i18n'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { ArrowLeft, CalendarDays, FileText, Layers, MessagesSquare, Pencil, SlidersHorizontal, History, UserRound } from 'lucide-react'
import type { DetailRails } from './detail-layout'
import type { Requirement, Version } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { Status, VersionStatus } from '../shared/status'
import { CollabLaunch } from './collab-launch'
import { RequirementDeleteButton } from './requirement-delete-button'
import styles from './requirement-detail.module.scss'
import type { RequirementEditTarget } from './requirement-inline-form'

export function RequirementDetailHeader({
  navigation, rails, jump, island, version, count, stageHistory,
  requirement,
  parent,
  released,
  readOnly,
  editing,
  busy,
  backLabel,
  onBack,
  onBeginEdit,
  onOpenRequirement,
  onSummarize,
  onLeave,
}: {
  stageHistory?: ReactNode
  navigation: ReactNode
  rails: DetailRails
  island: boolean
  version?: Version
  count: number
  jump?: ReactNode
  requirement: Requirement
  parent?: Requirement
  released: boolean
  readOnly: boolean
  editing?: RequirementEditTarget
  busy: boolean
  backLabel: string
  onBack: () => void
  onBeginEdit: (target: RequirementEditTarget) => void
  onOpenRequirement: (requirement: Requirement) => void
  onSummarize: () => void
  onLeave?: (navigate: () => void) => void
}) {
  const commands = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = commands.current!
    const measure = () => bar.parentElement?.style.setProperty('--detail-bar-height', bar.offsetHeight + 'px')
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    measure()
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <div ref={commands} className={styles.detailTopBar}>
        {rails.queue && <div className={styles.leftRailAction}>{rails.queue}</div>}
        <div className={styles.detailCommands}>
          <div className={styles.detailIdentity}>
            <Button variant="ghost" className={styles.back} title={backLabel} aria-label={backLabel} size="xs" onClick={onBack} disabled={busy}>
              <ArrowLeft aria-hidden="true" />
              <span>{backLabel}</span>
            </Button>
            {parent && (
              <>
                <button type="button" className="inline-flex min-w-0 items-center gap-1 hover:text-foreground hover:underline"
                  onClick={() => onOpenRequirement(parent)}>
                  <span className="shrink-0 font-mono">{parent.key}</span>
                  <span className="max-w-48 truncate" title={parent.title}>{parent.title}</span>
                </button>
                <span aria-hidden="true">/</span>
              </>
            )}
            <IssueKeyBadge issueKey={requirement.key} />
            {editing && !island && <Status state={requirement.state} />}
            {released && <VersionStatus state="released" />}
          </div>
          {navigation}
          {stageHistory}
          {!editing && !readOnly && (
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {isLocalGitAvailable() && requirement.projects.length > 0 && <>
                <Button type="button" size="xs" variant="outline" className={styles.summary} aria-label={t('提测/MR 摘要')} onClick={onSummarize}>
                  <FileText aria-hidden="true" /><span>{t('提测/MR 摘要')}</span>
                </Button>
                <Separator orientation="vertical" isDecorative className="mx-0.5 h-4 self-center" />
              </>}
              {!stageHistory && !parent && requirement.state !== 'canceled' && <CollabLaunch key={requirement.id} requirement={requirement} onLeave={onLeave} />}
              <RequirementDeleteButton requirement={requirement} />
            </div>
          )}
        </div>
        {rails.properties && <div className={styles.rightRailAction}>{rails.properties}</div>}
      </div>
      <div className={styles.titleRow}>
      <h1 id="requirement-detail-title" data-detail-heading tabIndex={-1}
        className="w-fit max-w-full leading-snug font-semibold tracking-tight wrap-anywhere outline-none">
        {editing || readOnly ? requirement.title : (
          <button id="edit-request-title" type="button"
            className={`${styles.titleTrigger} inline-flex max-w-full items-center gap-2 rounded-md text-start outline-none hover:text-foreground/85 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-0`}
            aria-label={t('编辑需求标题「{0}」', requirement.title)} title={t('编辑需求标题')} onClick={() => onBeginEdit('request-title')}>
            <span className="min-w-0 wrap-anywhere">{requirement.title}</span>
            <Pencil aria-hidden="true" className={`${styles.editIcon} size-3.5 shrink-0 text-muted`} />
          </button>
        )}
      </h1>
      {jump}</div>
      {island && <div className={styles.meta}>
        <Status state={requirement.state} />
        <span><UserRound />{requirement.assignee || t('未分配')}</span>
        <span><CalendarDays />{requirement.plannedDate || t('未定日期')}</span>
        <span><Layers />{version?.name || t('未入版')}</span>
        <div className={styles.metaActions}>
        <Button size="xs" variant="ghost" onClick={() => rails.show('properties')}><SlidersHorizontal />{t('属性')}</Button>
        {rails.narrow && <>
          {rails.hasHandoff && <Button size="xs" variant="ghost" onClick={() => rails.show('handoff')}><History />{t('交接')}</Button>}
          <Button size="xs" variant="ghost" onClick={() => rails.show('discussion')}><MessagesSquare />{t('讨论')} {count}</Button>
        </>}
        </div>
      </div>}
    </>
  )
}
