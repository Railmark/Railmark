import { t } from '@/lib/i18n'
import { ChevronDown, ChevronRight, GitBranch, Layers } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useGitChecks } from '@/lib/git-checks'
import type { Directory, Requirement, Version } from '@/lib/mygo'
import { dashboardVersions, isVersionSortMode } from '@/lib/version-order'
import { localBranchName, topLevelRequirements } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Toggle } from '@/components/ui/toggle'
import { OverflowTip } from '@/components/ui/tip'
import { Fold, IssueState, Meter, Person } from '../dashboard/dashboard-parts'
import { EmptyPanel } from '../shared/empty-panel'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { matrixSchedule } from './project-matrix-data'
import { ProjectVersionStrip, type ProjectVersionSummary } from './project-version-strip'
import styles from './project-detail.module.scss'

interface Props {
  projectId: number
  directories?: Directory[]
  requirements: Requirement[]
  versions: Version[]
  onRequirement: (requirement: Requirement) => void
  onVersion?: (id: number) => void
  selectedVersionId?: number
  onSelectVersion?: (id?: number) => void
}

function isPending(item: Requirement) {
  return item.state !== 'done' && item.state !== 'canceled'
}

function projectRequirements({ projectId, requirements, versions }: Props, sort: string) {
  const linked = requirements.filter(item => item.projects.some(delivery => delivery.projectId === projectId))
  const byVersion = Map.groupBy(linked, item => item.versionId || 0)
  const ordered = dashboardVersions(versions, isVersionSortMode(sort) ? sort : 'custom')
  const groups = new Map(ordered.filter(v => byVersion.has(v.id)).map(v => [v.id, v] as const))
  const ids = [...groups.keys(), ...Array.from(byVersion.keys()).filter(id => !groups.has(id))]
  return {
    total: linked.length,
    children: linked.filter(r => r.parentId).length,
    pending: linked.filter(isPending).length,
    groups: ids.map(id => {
      const items = byVersion.get(id)!
      const primary = topLevelRequirements(items)
      const pendingItems = items.filter(isPending)
      const missing = pendingItems.filter(item =>
        !item.parentId && item.projects.some(link => link.projectId === projectId && !link.branch.trim())).length
      return {
        id, version: groups.get(id), items, pending: pendingItems, missing,
        total: primary.length, done: primary.filter(item => item.state === 'done').length,
      }
    }),
  }
}

type Group = ReturnType<typeof projectRequirements>['groups'][number]

function RequirementRow({ projectId, item, activeBranches, onRequirement, variant = 'parent', parentRef }:
  Pick<Props, 'projectId' | 'onRequirement'> & {
    item: Requirement
    activeBranches: ReadonlySet<string>
    variant?: 'parent' | 'child' | 'orphan'
    parentRef?: string
  }) {
  const branches = new Set(item.projects.filter(link => link.projectId === projectId).map(link => link.branch.trim()))
  const rowClass = variant === 'child' ? ` ${styles.childRow}` : variant === 'orphan' ? ` ${styles.orphanRow}` : ''
  return (
    <button type="button" id={`project-requirement-${item.id}`} className={`${styles.issue}${rowClass} rm-interactive-row`}
      onClick={() => onRequirement(item)}>
      <span className={styles.issueTitle}>
        <IssueKeyBadge issueKey={item.key || '#' + item.id} className="min-w-0 font-normal wrap-anywhere" />
        <OverflowTip className={styles.titleText} text={item.title}>
          {!!item.parentId && <span className="sr-only">{t('子需求')} </span>}
          {parentRef ? <><span className={styles.parentCrumb}>↳ {parentRef}</span><span>{item.title}</span></> : item.title}
        </OverflowTip>
      </span>
      <span className={styles.branches}>
        {Array.from(branches, branch => {
          const isCurrent = !!branch && activeBranches.has(localBranchName(branch))
          return (
            <span key={branch} className={branch ? 'font-mono' : 'text-warning-soft-foreground'}>
              <GitBranch aria-hidden size={13} />
              <span className="sr-only">{t('交付分支')} </span>
              <OverflowTip className={`truncate ${styles.branchName}`} text={branch || undefined}>{branch || t('待绑定分支')}</OverflowTip>
              {isCurrent && <span className={styles.currentBranchPill}>{t('当前分支')}</span>}
            </span>
          )
        })}
      </span>
      <span className={styles.assignee}><Person name={item.assignee} /></span>
      <span className={styles.state}><IssueState item={item} /></span>
      <ChevronRight aria-hidden size={13} className={styles.arrow} />
    </button>
  )
}

function VersionGroup({ group, items, allRequirementsById, projectId, activeBranches, onRequirement }:
  Pick<Props, 'projectId' | 'onRequirement'> & {
    group: Group
    items: Requirement[]
    allRequirementsById: ReadonlyMap<number, Requirement>
    activeBranches: ReadonlySet<string>
  }) {
  const { id, version, done, total } = group
  const name = version?.name || (id ? t('版本 #') + id : t('待排期'))
  const [open, setOpen] = useState(true)
  const controls = `project-version-${id}`
  const schedule = version && (version.state === 'released' ? t('已发布') : matrixSchedule(version))
  const parents = items.filter(item => !item.parentId)
  const parentIds = new Set(parents.map(p => p.id))
  const childrenByParent = Map.groupBy(items.filter(item => item.parentId > 0 && parentIds.has(item.parentId)), item => item.parentId)
  const orphans = items.filter(item => item.parentId > 0 && !parentIds.has(item.parentId))
  return (
    <section className={styles.group}>
      <h3>
        <button type="button" className={`${styles.version} rm-interactive-row`}
          aria-expanded={open} aria-controls={controls} onClick={() => setOpen(!open)}>
          <ChevronDown aria-hidden size={13} className={open ? 'rm-chevron' : 'rm-chevron -rotate-90'} />
          <span className={styles.versionName}>
            <strong>{name}</strong>
            {schedule && <span className={version.state === 'open' && version.health === 'off_track'
              ? 'text-danger-soft-foreground' : 'text-muted'}>{schedule}</span>}
          </span>
          {total > 0 ? <span className={styles.progress}>
            <span>{total < group.items.length ? t('主需求已完成') : t('已完成')}</span>
            <span aria-hidden><Meter done={done} total={total} /></span>
            <span className="font-mono">{done} / {total}</span>
          </span> : <span className="shrink-0 text-muted">{t('仅子需求')}</span>}
        </button>
      </h3>
      <Fold open={open} id={controls}>
        {parents.map(parent => {
          const children = childrenByParent.get(parent.id)
          return (
            <Fragment key={parent.id}>
              <RequirementRow item={parent} projectId={projectId} activeBranches={activeBranches} onRequirement={onRequirement} />
              {!!children?.length && (
                <div className={styles.childGroup} role="group" aria-label={parent.title}>
                  {children.map(child => (
                    <RequirementRow key={child.id} item={child} variant="child" projectId={projectId}
                      activeBranches={activeBranches} onRequirement={onRequirement} />
                  ))}
                </div>
              )}
            </Fragment>
          )
        })}
        {orphans.map(item => {
          const parentReq = allRequirementsById.get(item.parentId)
          return (
            <RequirementRow key={item.id} item={item} variant="orphan" parentRef={parentReq?.key || ('#' + item.parentId)}
              projectId={projectId} activeBranches={activeBranches} onRequirement={onRequirement} />
          )
        })}
      </Fold>
    </section>
  )
}

export function ProjectDetailRequirements(props: Props) {
  const sort = useWorkspace(s => s.data?.versionSortMode ?? 'custom')
  const checks = useGitChecks(s => s.checks)
  const { total, children, pending, groups } = projectRequirements(props, sort)
  const [pendingOnly, setPendingOnly] = useState(pending > 0)
  const [localVersionId, setLocalVersionId] = useState<number>()
  const selectedVersionId = props.onSelectVersion ? props.selectedVersionId : localVersionId
  const onSelectVersion = props.onSelectVersion ?? setLocalVersionId

  const allRequirementsById = new Map(props.requirements.map(r => [r.id, r] as const))
  const activeBranches = new Set(
    (props.directories ?? []).map(dir => checks[dir.id]?.status?.branch).filter((b): b is string => !!b).map(localBranchName),
  )
  const activeVersions: ProjectVersionSummary[] = groups.flatMap(g =>
    g.version?.state === 'open' ? [{ version: g.version, done: g.done, total: g.total, missing: g.missing }] : [],
  )
  const activeFilterId = selectedVersionId && activeVersions.some(v => v.version.id === selectedVersionId) ? selectedVersionId : undefined
  const visibleGroups = activeFilterId ? groups.filter(g => g.id === activeFilterId) : groups
  const shownCount = visibleGroups.reduce((sum, g) => sum + (pendingOnly ? g.pending.length : g.items.length), 0)

  return (
    <section aria-labelledby="project-requirements">
      <ProjectVersionStrip
        versions={activeVersions}
        selectedVersionId={activeFilterId}
        onSelectVersion={onSelectVersion}
        onVersion={props.onVersion}
      />
      <div className={styles.sectionHeading}>
        <h2 id="project-requirements">{t('关联需求')}<span>{total}{children > 0 && t(' · 含 {0} 条子需求', children)}</span></h2>
        {total > 0 && <div className={styles.filter} role="group" aria-label={t('筛选关联需求')}>
          <Toggle size="sm" pressed={pendingOnly} onPressedChange={() => setPendingOnly(true)}>{t('未完成')} {pending}</Toggle>
          <Toggle size="sm" pressed={!pendingOnly} onPressedChange={() => setPendingOnly(false)}>{t('全部')}</Toggle>
        </div>}
      </div>
      {visibleGroups.map(group => {
        const items = pendingOnly ? group.pending : group.items
        return !!items.length && (
          <VersionGroup key={group.id} group={group} items={items} allRequirementsById={allRequirementsById}
            projectId={props.projectId} activeBranches={activeBranches} onRequirement={props.onRequirement} />
        )
      })}
      {!total ? <EmptyPanel variant="inline" surface="outline" icon={<Layers aria-hidden size={16} />}
        title={t('还没有关联的需求')} body={t('在需求中关联此项目后，就能在这里查看进度和交付分支。')} />
        : pendingOnly && !shownCount && (
          <p role="status" className="py-4 text-center text-muted">
            {activeFilterId ? t('该版本暂无未完成需求') : t('暂无未完成需求')}
          </p>
        )}
    </section>
  )
}
