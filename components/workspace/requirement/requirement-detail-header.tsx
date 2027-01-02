'use client'

import { t } from '@/lib/i18n'
import type { ReactNode } from 'react'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { requirementType, requirementTypeLabel } from '@/lib/requirement-type'
import { ArrowLeft, FileText, Pencil } from 'lucide-react'
import type { DetailRails } from './detail-layout'
import type { Requirement } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { directionOf, directionTitle } from '../dashboard/dashboard-data'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { Status, VersionStatus } from '../shared/status'
import { CollabLaunch } from './collab-launch'
import { RequirementDeleteButton } from './requirement-delete-button'
import styles from './requirement-detail.module.scss'
import type { RequirementEditTarget } from './requirement-inline-form'

export function RequirementDetailHeader({
  rails, island, stageHistory, requirement, parent, released, readOnly, editing, busy,
  backLabel, onBack, onOpenRequirement, onSummarize, onLeave,
}: {
  stageHistory?: ReactNode
  rails: DetailRails
  island: boolean
  requirement: Requirement
  parent?: Requirement
  released: boolean
  readOnly: boolean
  editing?: RequirementEditTarget
  busy: boolean
  backLabel: string
  onBack: () => void
  onOpenRequirement: (requirement: Requirement) => void
  onSummarize: () => void
  onLeave?: (navigate: () => void) => void
}) {
  const categoryText = `${directionTitle(directionOf(requirement))} · ${requirementTypeLabel(requirementType(requirement))}`
  return (
    <header className={styles.detailTopBar}>
      {rails.queue && <div className={styles.leftRailAction}>{rails.queue}</div>}
      <div className={styles.detailCommands}>
        <div className={styles.detailIdentity}>
          <Tip content={backLabel}>
            <Button variant="ghost" className={styles.back} aria-label={backLabel} size="xs" onClick={onBack} disabled={busy}>
              <ArrowLeft aria-hidden="true" />
              <span>{backLabel}</span>
            </Button>
          </Tip>
          {parent && (
            <>
              <button type="button" className="inline-flex min-w-0 items-center gap-1 hover:text-foreground hover:underline"
                onClick={() => onOpenRequirement(parent)}>
                <span className="shrink-0 font-mono">{parent.key}</span>
                <OverflowTip className="max-w-44 truncate">{parent.title}</OverflowTip>
              </button>
              <span aria-hidden="true">/</span>
            </>
          )}
          <IssueKeyBadge issueKey={requirement.key} />
          <span className={styles.detailDesc}>{categoryText}</span>
          {editing && !island && <Status state={requirement.state} />}
          {released && <VersionStatus state="released" />}
        </div>
        <div className={styles.detailTools}>
          {stageHistory}
          {!editing && !readOnly && isLocalGitAvailable() && requirement.projects.length > 0 && (
            <Button type="button" size="xs" variant="outline" className={styles.summary} aria-label={t('提测/MR 摘要')} onClick={onSummarize}>
              <FileText aria-hidden="true" /><span>{t('提测/MR 摘要')}</span>
            </Button>
          )}
          {!editing && !readOnly && !stageHistory && !parent && requirement.state !== 'canceled' && (
            <CollabLaunch key={requirement.id} requirement={requirement} onLeave={onLeave} />
          )}
          {rails.properties && <div className={styles.rightRailAction}>{rails.properties}</div>}
          {!editing && !readOnly && <RequirementDeleteButton requirement={requirement} />}
        </div>
      </div>
    </header>
  )
}

export function RequirementDetailTitle({ requirement, editing, readOnly, onBeginEdit }: {
  requirement: Requirement
  editing?: RequirementEditTarget
  readOnly: boolean
  onBeginEdit: (target: RequirementEditTarget) => void
}) {
  return (
    <div className={styles.titleRow}>
      <h1 id="requirement-detail-title" data-detail-heading tabIndex={-1}
        className="w-fit max-w-full leading-snug font-semibold tracking-tight wrap-anywhere outline-none">
        {editing || readOnly ? requirement.title : (
          <Tip content={t('编辑需求标题')}>
            <button id="edit-request-title" type="button"
              className={`${styles.titleTrigger} inline-flex max-w-full items-center gap-2 rounded-md text-start outline-none hover:text-foreground/85 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-0`}
              aria-label={t('编辑需求标题「{0}」', requirement.title)} onClick={() => onBeginEdit('request-title')}>
              <span className="min-w-0 wrap-anywhere">{requirement.title}</span>
              <Pencil aria-hidden="true" className={`${styles.editIcon} size-3.5 shrink-0 text-muted`} />
            </button>
          </Tip>
        )}
      </h1>
    </div>
  )
}
