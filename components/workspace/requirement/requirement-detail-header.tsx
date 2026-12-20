'use client'

import { t } from '../../../lib/i18n'
import type { ReactNode } from 'react'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { ArrowLeft, FileText, Pencil, Terminal } from 'lucide-react'
import type { Requirement } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { Separator } from '../../ui/separator'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { ProjectIconAction } from '../shared/project-icon-action'
import { Status, VersionStatus } from '../shared/status'
import { RequirementDeleteButton } from './requirement-delete-button'
import styles from './requirement-detail.module.scss'
import type { RequirementEditTarget } from './requirement-inline-form'

export function RequirementDetailHeader({
  navigation, jump,
  requirement,
  parent,
  released,
  editing,
  busy,
  backLabel,
  onBack,
  onBeginEdit,
  onOpenRequirement,
  onSummarize,
  onAutomate,
}: {
  navigation: ReactNode
  jump?: ReactNode
  requirement: Requirement
  parent?: Requirement
  released: boolean
  editing?: RequirementEditTarget
  busy: boolean
  backLabel: string
  onBack: () => void
  onBeginEdit: (target: RequirementEditTarget) => void
  onOpenRequirement: (requirement: Requirement) => void
  onSummarize: () => void
  onAutomate: () => void
}) {
  return (
    <header className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
        <ProjectIconAction label={backLabel} size="icon-xs" className="-ms-1" onClick={onBack} disabled={busy}>
          <ArrowLeft aria-hidden="true" />
        </ProjectIconAction>
        {parent && (
          <>
            <button type="button" className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
              onClick={() => onOpenRequirement(parent)}>
              <span className="font-mono">{parent.key}</span>
              <span className="max-w-48 truncate">{parent.title}</span>
            </button>
            <span aria-hidden="true">/</span>
          </>
        )}
        <IssueKeyBadge issueKey={requirement.key} />
        {editing && <Status state={requirement.state} />}
        {released && <VersionStatus state="released" />}
        {navigation}
        {!editing && !released && (
          <div className="flex flex-wrap items-center gap-1">
            {isLocalGitAvailable() && requirement.projects.length > 0 && <>
            <Button type="button" size="xs" variant="outline" onClick={onSummarize}>
              <FileText aria-hidden="true" />{t('提测/MR 摘要')}
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={onAutomate}>
              <Terminal aria-hidden="true" />{t('CLI 自动化')}
            </Button>
            <Separator orientation="vertical" isDecorative className="mx-0.5 h-4 self-center" />
            </>}
            <RequirementDeleteButton requirement={requirement} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 id="requirement-detail-title" data-detail-heading tabIndex={-1}
        className="w-fit max-w-full text-xl @min-[30rem]:text-2xl leading-snug font-semibold tracking-tight wrap-anywhere outline-none">
        {editing || released ? requirement.title : (
          <button id="edit-request-title" type="button"
            className={`${styles.titleTrigger} inline-flex max-w-full items-center gap-2 rounded-md text-start outline-none hover:text-foreground/85 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-0`}
            aria-label={t('编辑需求标题「{0}」', requirement.title)} title={t('编辑需求标题')} onClick={() => onBeginEdit('request-title')}>
            <span className="min-w-0 wrap-anywhere">{requirement.title}</span>
            <Pencil aria-hidden="true" className={`${styles.editIcon} size-3.5 shrink-0 text-muted`} />
          </button>
        )}
      </h1>
      {jump}</div>
    </header>
  )
}
