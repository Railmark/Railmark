'use client'

import { t } from '@/lib/i18n'
import { CalendarDays, GitBranch, Kanban, List } from 'lucide-react'
import { VERSION_HEALTHS } from '@/lib/constants'
import type { Version } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { OverflowTip } from '@/components/ui/tip'
import { Toggle } from '@/components/ui/toggle'
import { VersionStatus } from '../shared/status'
import { VersionHealthPicker } from './version-health-picker'
import type { VersionViewMode } from './version-list-state'
import styles from './version.module.scss'

export function VersionViewTabs({ value, hasHeader, onChange }: {
  value: VersionViewMode
  hasHeader: boolean
  onChange: (value: VersionViewMode) => void
}) {
  return (
    <Tabs value={value} onValueChange={v => onChange(v as VersionViewMode)}>
      <TabsList aria-label={t('视图切换')} className={hasHeader ? undefined : 'p-0.5! [&_.tabs__tab]:h-7'}>
        <TabsTrigger value="list" aria-label={t('列表视图')} className="gap-1">
          {!hasHeader && <List aria-hidden="true" className="size-3.5" />}
          <span>{t('列表')}</span>
        </TabsTrigger>
        <TabsTrigger value="board" aria-label={t('看板视图')} className="gap-1">
          {!hasHeader && <Kanban aria-hidden="true" className="size-3.5" />}
          <span>{t('看板')}</span>
        </TabsTrigger>
        <TabsTrigger value="calendar" aria-label={t('日历视图')} className="gap-1">
          {!hasHeader && <CalendarDays aria-hidden="true" className="size-3.5" />}
          <span>{t('日历')}</span>
        </TabsTrigger>
        <TabsTrigger value="scope">{t('范围')}</TabsTrigger>
        <TabsTrigger value="staffing">{t('人员')}</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}

interface VersionSummaryStripProps {
  version: Version
  canManage: boolean
  readOnly: boolean
  doneCount: number
  validCount: number
  subDoneCount: number
  subTotal: number
  dates?: string
  dirtyProjects?: number
  unmerged?: number
  failuresCount?: number
  gitIssueCount: number
  attentionCount: number
  hasGitErrors: boolean
  showIssues: boolean
  onToggleIssues: (value: boolean) => void
}

export function VersionSummaryStrip({
  version,
  canManage,
  readOnly,
  doneCount,
  validCount,
  subDoneCount,
  subTotal,
  dates,
  dirtyProjects,
  unmerged,
  failuresCount,
  gitIssueCount,
  attentionCount,
  hasGitErrors,
  showIssues,
  onToggleIssues,
}: VersionSummaryStripProps) {
  const open = version.state === 'open'
  const pct = validCount > 0 ? Math.round((doneCount / validCount) * 100) : 0
  const showGitToggle = attentionCount > 0 || showIssues || gitIssueCount > 0
  return (
    <div className={styles.summaryStrip}>
      <div className={styles.summaryMeta}>
        <span className={styles.stateBadge} data-open={open}>
          <i className={styles.stateDot} aria-hidden="true" />
          {open ? t('进行中') : t('已发布')}
        </span>
        {canManage && !readOnly
          ? <VersionHealthPicker version={version} />
          : <span className="text-xs text-muted">{VERSION_HEALTHS.find(h => h.id === version.health)?.label}</span>}
        {validCount > 0 ? (
          <span className={styles.progressWrap} aria-label={t('版本完成进度')}>
            <span className={styles.progressTrack} aria-hidden="true">
              <span className={styles.progressFill} style={{ width: `${pct}%` }} />
            </span>
            <span className="font-mono text-xs tabular-nums text-foreground">{doneCount}/{validCount}</span>
          </span>
        ) : (
          <span className="font-mono text-xs text-muted">{t('暂无有效需求')}</span>
        )}
        {subTotal > 0 && (
          <span className="font-mono text-xs tabular-nums text-muted">{t('· 子任务')} {subDoneCount}/{subTotal}</span>
        )}
        {dates && (
          <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-muted">
            <CalendarDays aria-hidden="true" className="size-3 shrink-0 opacity-75" />
            {dates}
          </span>
        )}
        {version.description && (
          <OverflowTip as="p" className={styles.description} text={version.description} />
        )}
      </div>

      <div className={styles.summaryAlerts}>
        {!!dirtyProjects && <span className="text-xs text-warning-soft-foreground">{t('{0} 个项目有未提交改动', dirtyProjects)}</span>}
        {!!unmerged && <span className="text-xs text-muted">{t('{0} 个项目未合入', unmerged)}</span>}
        {!!failuresCount && <span className="text-xs text-danger">{t('{0} 项检查失败', failuresCount)}</span>}
        {showGitToggle && (
          <Toggle
            size="sm"
            pressed={showIssues}
            onPressedChange={onToggleIssues}
            aria-label={hasGitErrors ? t('仅看 Git 异常') : t('仅看未合入分支')}
            className={cn(styles.gitAlertToggle, (hasGitErrors || gitIssueCount > 0) && styles.gitAlertDanger)}
          >
            <GitBranch aria-hidden="true" className="size-3 shrink-0" />
            <span>{gitIssueCount > 0 ? t('{0} 个异常项目', gitIssueCount) : hasGitErrors ? t('仅看 Git 异常') : t('仅看未合入分支')}</span>
            {attentionCount > 0 && <span className="font-mono tabular-nums opacity-80">({attentionCount})</span>}
          </Toggle>
        )}
      </div>
    </div>
  )
}

export function VersionHeaderFallback({
  version,
  canManage,
  readOnly,
  topCount,
  doneCount,
  validCount,
  subDoneCount,
  subTotal,
  dates,
  actions,
}: {
  version?: Version
  canManage: boolean
  readOnly: boolean
  topCount: number
  doneCount: number
  validCount: number
  subDoneCount: number
  subTotal: number
  dates?: string
  actions: ReactNode
}) {
  return (
    <header className="space-y-1 border-b border-separator pb-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h1 tabIndex={-1} className="min-w-0 text-[length:var(--text-heading-page)] font-semibold break-words tracking-tight outline-none">
            {version?.name ?? t('需求池')}
          </h1>
          {version && <VersionStatus state={version.state} />}
          {version && (canManage && !readOnly
            ? <VersionHealthPicker version={version} />
            : <span className="text-xs text-muted">{VERSION_HEALTHS.find(h => h.id === version.health)?.label}</span>)}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">{actions}</div>
      </div>
      {(topCount > 0 || subTotal > 0 || dates || version?.description) && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
          {topCount > 0 && (
            <span className="font-mono tabular-nums">{validCount ? t('{0} / {1} 已完成', doneCount, validCount) : t('暂无有效需求')}</span>
          )}
          {subTotal > 0 && (
            <span className="font-mono tabular-nums">{t('· 子任务')} {subDoneCount} / {subTotal}</span>
          )}
          {dates && (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <CalendarDays aria-hidden="true" className="size-3 shrink-0 opacity-80" />
              {dates}
            </span>
          )}
          {version?.description && (
            <OverflowTip as="p" className={`${styles.description} min-w-0 flex-1 basis-full sm:basis-auto`} text={version.description} />
          )}
        </div>
      )}
    </header>
  )
}
