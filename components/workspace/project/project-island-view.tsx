'use client'

import { FolderGit2, GitBranch, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { SortDescriptor } from 'react-aria-components'
import { t } from '@/lib/i18n'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { beginGitCheck, publishGitChecks, useGitChecks } from '@/lib/git-checks'
import type { Project, Requirement, Version } from '@/lib/mygo'
import { GitOps } from '@/lib/mygo-git'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'
import {
  SortableColumnHeader, Table, TableBody, TableCell, TableColumn,
  TableHeader, TableRow, TableScrollContainer,
} from '@/components/ui/table'
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { ProjectIslandInspector } from './project-island-inspector'
import { projectGroup } from './project-summary'
import styles from './project-island.module.scss'

interface ProjectIslandViewProps {
  projects: Project[]
  project: Project
  versions: Version[]
  requirements: Requirement[]
  onSelect: (id: number) => void
  onEdit: (project: Project) => void
  onAddDirectory: (project: Project) => void
  onRequirement: (req: Requirement) => void
  onGit: (request: GitRequest) => void
  onMatrix: () => void
  importing: boolean
}

function useInspectProjects(projects: Project[]) {
  const local = isLocalGitAvailable()
  const scope = gitScope()
  const ids = projects.map(p => `${p.id}:${p.directories[0]?.id ?? 0}`).join(',')
  useEffect(() => {
    if (!local || !projects.length) return
    let live = true
    const order = beginGitCheck()
    const targets = projects.flatMap(p => {
      const dir = p.directories[0]
      return dir && dir.id > 0 && dir.path && hasBoundLocalGit([dir]) ? [{ projectId: p.id, dir }] : []
    })
    void Promise.allSettled(targets.map(item =>
      GitOps.inspectGit(scope, item.projectId, item.dir.id, item.dir.path),
    )).then(results => {
      if (!live || scope !== gitScope()) return
      const ok = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
      if (ok.length) publishGitChecks(order, ok)
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, scope, ids])
}

export function ProjectIslandView({
  projects, project, versions, requirements,
  onSelect, onEdit, onAddDirectory, onRequirement, onGit, onMatrix, importing,
}: ProjectIslandViewProps) {
  useInspectProjects(projects)
  const checks = useGitChecks(s => s.checks)
  const [sort, setSort] = useState<SortDescriptor>({ column: 'name', direction: 'ascending' })

  const openVersionIds = useMemo(() => new Set(versions.filter(v => v.state === 'open').map(v => v.id)), [versions])
  const rows = useMemo(() => {
    const items = projects.map(item => {
      const firstDir = item.directories[0]
      const check = firstDir ? checks[firstDir.id]?.status : undefined
      const branch = check?.branch ?? item.gitBinding?.match?.branch ?? ''
      const dirty = check ? check.staged + check.unstaged + check.untracked + check.conflicted : 0
      const linked = requirements.filter(r => !r.parentId && openVersionIds.has(r.versionId) && r.projects.some(l => l.projectId === item.id))
      const done = linked.filter(r => r.state === 'done').length
      const total = linked.length
      const missingBranch = linked.filter(r => r.state !== 'done' && r.state !== 'canceled' &&
        r.projects.some(l => l.projectId === item.id && !l.branch.trim())).length
      const versionCount = new Set(linked.map(r => r.versionId)).size
      const pendingCount = linked.filter(r => r.state !== 'done' && r.state !== 'canceled').length
      const statusTone = check?.issue || item.gitBinding?.state === 'stale' ? 'danger'
        : missingBranch > 0 ? 'warning'
        : dirty > 0 ? 'warning'
        : check ? 'success' : 'default'
      const statusLabel = check?.issue || item.gitBinding?.state === 'stale' ? t('目录离线')
        : missingBranch > 0 ? t('待绑分支')
        : dirty > 0 ? t('{0} 项变更', dirty)
        : check ? t('干净')
        : hasBoundLocalGit(item.directories) ? t('未连接本机') : t('未绑定目录')
      return {
        item, firstDir, branch, dirty, done, total, missingBranch, versionCount, pendingCount,
        verifyReady: item.verifyCommand.trim() ? 1 : 0,
        statusTone, statusLabel,
      }
    })
    const dir = sort.direction === 'descending' ? -1 : 1
    items.sort((a, b) => {
      switch (sort.column) {
        case 'branch': return a.branch.localeCompare(b.branch) * dir
        case 'verify': return (a.verifyReady - b.verifyReady) * dir || a.item.name.localeCompare(b.item.name)
        case 'versions': return (a.pendingCount - b.pendingCount || a.total - b.total) * dir || a.item.name.localeCompare(b.item.name)
        default: return a.item.name.localeCompare(b.item.name) * dir
      }
    })
    return items
  }, [projects, checks, requirements, openVersionIds, sort])

  return (
    <FloatingIslandSplit
      inspectorWidth={368}
      className={styles.split}
      table={(
        <Table variant="primary" className={styles.tableTray}>
          <TableScrollContainer className={styles.tableScroll}>
            <Table.Content
              aria-label={t('本地项目列表')}
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[String(project.id)]}
              sortDescriptor={sort}
              onSortChange={setSort}
              onSelectionChange={keys => {
                if (keys === 'all') return
                const id = Number(keys.values().next().value)
                if (id > 0) onSelect(id)
              }}
            >
              <TableHeader>
                <TableColumn id="name" isRowHeader allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('项目')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="branch" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('分支与状态')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="verify" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('校验')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="versions" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('版本')}</SortableColumnHeader>}
                </TableColumn>
              </TableHeader>
              <TableBody>
                {rows.map(({ item, firstDir, branch, done, total, missingBranch, versionCount, verifyReady, statusTone, statusLabel }) => {
                  const pct = total > 0 ? Math.round((done / total) * 100) : 0
                  const displayPath = firstDir?.path
                    ? firstDir.path.replace(/^\/(?:Users|home)\/[^/]+\//, '~/')
                    : t('未绑定目录')
                  return (
                    <TableRow key={item.id} id={String(item.id)}>
                      <TableCell>
                        <div id={`project-link-${item.id}`} className={styles.nameCell}>
                          <div className={styles.nameRow}>
                            <span className={styles.repoIcon}><FolderGit2 size={13} aria-hidden /></span>
                            <span className={styles.repoName} title={item.name}>{item.name}</span>
                            <span className={styles.pill}>{projectGroup(item.defaultGroup)}</span>
                          </div>
                          <span className={styles.pathLine} title={firstDir?.path}>{displayPath}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className={styles.branchStack}>
                          <span className={styles.branchLine} title={branch || t('未检出')}>
                            {missingBranch > 0
                              ? <TriangleAlert size={12} aria-hidden className="text-warning-soft-foreground shrink-0" />
                              : <GitBranch size={12} aria-hidden className="text-muted shrink-0" />}
                            <span className="truncate">{branch || t('未检出')}</span>
                          </span>
                          <span className={styles.pill} data-tone={statusTone}>{statusLabel}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className={styles.pill} data-tone={verifyReady ? 'success' : 'warning'}
                          title={item.verifyCommand.trim() || t('未配置校验命令')}>
                          {verifyReady ? t('已配置') : t('待配置')}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className={styles.progStack}
                          title={versionCount ? `${t('{0} 个进行中版本', versionCount)} · ${done}/${total}` : t('暂无进行中版本')}>
                          <div className={styles.progRow}>
                            <span className="truncate font-mono">
                              {versionCount ? t('{0} 版 · {1}', versionCount, `${done}/${total}`) : t('暂无进行中版本')}
                            </span>
                          </div>
                          {total > 0 && (
                            <div className={styles.progBar} aria-hidden>
                              <span className={styles.progFill} data-complete={done === total} style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table.Content>
          </TableScrollContainer>
        </Table>
      )}
      inspector={(
        <ProjectIslandInspector
          project={project}
          requirements={requirements}
          versions={versions}
          onEdit={onEdit}
          onAddDirectory={onAddDirectory}
          onRequirement={onRequirement}
          onGit={onGit}
          onMatrix={onMatrix}
          importing={importing}
        />
      )}
    />
  )
}
