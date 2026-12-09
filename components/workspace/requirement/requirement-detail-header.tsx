'use client'

import { ArrowLeft, FileText, Pencil, Tag, Terminal } from 'lucide-react'
import type { Requirement } from '../../../lib/mygo'
import { displayDate } from '../../../lib/workspace-data'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { RequirementStatusPicker } from '../shared/inline-status'
import { ProjectIconAction } from '../shared/project-icon-action'
import { RequirementCategory, Status, VersionStatus } from '../shared/status'
import { RequirementDeleteButton } from './requirement-delete-button'
import styles from './requirement-detail.module.scss'
import type { RequirementEditTarget } from './requirement-inline-form'

export function RequirementDetailHeader({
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
    <header className="mb-4 flex items-start gap-2">
      <ProjectIconAction label={backLabel} className="mt-0.5 shrink-0 text-muted"
        onClick={onBack} disabled={busy}>
        <ArrowLeft aria-hidden="true" />
      </ProjectIconAction>
      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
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
          </div>
          <h1 id="requirement-detail-title" data-detail-heading tabIndex={-1}
            className="w-fit max-w-full text-[length:var(--text-heading-page)] leading-snug font-semibold tracking-tight wrap-anywhere outline-none">
            {editing ? requirement.title : (
              <button id="edit-request-title" type="button"
                className={`${styles.titleTrigger} inline-flex max-w-full items-center gap-2 rounded-md text-start outline-none hover:text-foreground/85 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-0`}
                aria-label={`编辑需求标题「${requirement.title}」`} title="编辑需求标题" onClick={() => onBeginEdit('request-title')}>
                <span className="min-w-0 wrap-anywhere">{requirement.title}</span>
                <Pencil aria-hidden="true" className={`${styles.editIcon} size-3.5 shrink-0 text-muted`} />
              </button>
            )}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {editing ? <Status state={requirement.state} /> : <RequirementStatusPicker requirement={requirement} className="h-auto px-0 py-0" />}
            {released && <VersionStatus state="released" />}
            <RequirementCategory category={requirement.category} />
            {requirement.direction && (
              <Badge variant="outline" className="max-w-full justify-start">
                <Tag aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 wrap-anywhere whitespace-normal">
                  <span className="sr-only">方向：</span>{requirement.direction}
                </span>
              </Badge>
            )}
            <time dateTime={requirement.updatedAt} className="tabular-nums">{displayDate(requirement.updatedAt, 'time')} 更新</time>
          </div>
        </div>
        {!editing && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={onSummarize}>
              <FileText aria-hidden="true" />提测/MR 摘要
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={onAutomate}>
              <Terminal aria-hidden="true" />CLI 自动化
            </Button>
            <RequirementDeleteButton requirement={requirement} />
          </div>
        )}
      </div>
    </header>
  )
}
