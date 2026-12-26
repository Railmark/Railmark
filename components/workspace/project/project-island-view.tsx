'use client'

import { FolderGit2, GitBranch, Search, SlidersHorizontal, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SortDescriptor } from 'react-aria-components'
import { t } from '@/lib/i18n'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { beginGitCheck, publishGitChecks, useGitChecks } from '@/lib/git-checks'
import type { Project, Requirement, Version } from '@/lib/mygo'
import { GitOps } from '@/lib/mygo-git'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  SortableColumnHeader, Table, TableBody, TableCell, TableColumn,
  TableHeader, TableRow, TableScrollContainer,
} from '@/components/ui/table'
import { EmptyPanel } from '../shared/empty-panel'
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { ProjectIslandInspector } from './project-island-inspector'
import { matchesProject, projectFilters, projectGroup, type ProjectFilter } from './project-summary'
import type { ProjectSession } from './use-project-session'
import styles from './project-island.module.scss'

interface ProjectIslandViewProps {
  projects: Project[]
  allProjects?: Project[]
  project?: Project
  stats?: ProjectSession['stats']
  query?: string
  filter?: ProjectFilter
  onPatch?: ProjectSession['patch']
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
  projects, allProjects = projects, project, stats, query = '', filter = 'all', onPatch, versions, requirements,
  onSelect, onEdit, onAddDirectory, onRequirement, onGit, onMatrix, importing,
}: ProjectIslandViewProps) {
  useInspectProjects(projects)
  const checks = useGitChecks(s => s.checks)
  const [sort, setSort] = useState<SortDescriptor>({ column: 'name', direction: 'ascending' })
  const searchRef = useRef<HTMLInputElement>(null)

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

  const toolbar = onPatch ? (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <label className={styles.searchCapsule}>
          <Search size={13} aria-hidden />
          <input
            ref={searchRef}
            aria-label={t('搜索项目')}
            value={query}
            placeholder={t('搜索项目、路径或校验命令')}
            onChange={event => onPatch({ query: event.target.value, reading: false })}
          />
          {query && (
            <button type="button" className={styles.clearBtn} aria-label={t('清空项目搜索')} onClick={() => {
              onPatch({ query: '', reading: false })
              searchRef.current?.focus()
            }}><X size={13} aria-hidden /></button>
          )}
        </label>
        <Select aria-label={t('按项目状态筛选')} className={styles.filterPill} value={filter}
          onValueChange={key => onPatch({ filter: key as ProjectFilter, reading: false })}>
          <SelectTrigger data-active={filter !== 'all'}>
            <SlidersHorizontal size={12} aria-hidden /><SelectValue>{projectFilters[filter]}</SelectValue>
          </SelectTrigger>
          <SelectContent className="min-w-40">
            {Object.entries(projectFilters).map(([key, name]) => (
              <SelectItem key={key} value={key} textValue={name}>
                {name}
                {stats && (
                  <span className="ms-auto font-mono text-xs text-muted">
                    {allProjects.filter(p => matchesProject(p, stats, key as ProjectFilter, query)).length}
                  </span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={styles.toolbarRight}>
        <span className="shrink-0 text-xs tabular-nums text-muted">
          {projects.length === allProjects.length ? t('{0} 个项目', allProjects.length) : `${projects.length} / ${allProjects.length}`}
        </span>
      </div>
    </div>
  ) : undefined

  return (
    <FloatingIslandSplit
      inspectorWidth={368}
      className={styles.split}
      toolbar={toolbar}
      table={(
        <Table variant="primary" className={styles.tableTray}>
          <TableScrollContainer className={styles.tableScroll}>
            {rows.length === 0 ? (
              <div className={styles.emptySurface}>
                <EmptyPanel variant="inline" icon={<FolderGit2 />}
                  title={t('没有匹配的项目')}
                  body={t('试试其他项目名或清除筛选条件。')}
                  action={onPatch ? (
                    <Button size="sm" variant="outline" className="rounded-full"
                      onClick={() => onPatch({ query: '', filter: 'all' })}>
                      {t('清除筛选')}
                    </Button>
                  ) : undefined}
                />
              </div>
            ) : (
            <Table.Content
              aria-label={t('本地项目列表')}
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={project ? [String(project.id)] : []}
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
            )}
          </TableScrollContainer>
        </Table>
      )}
      inspector={project ? (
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
      ) : undefined}
    />
  )
}
