'use client'

import { Disclosure } from '@heroui/react/disclosure'
import { ArrowRight, Check, ChevronDown, FolderGit2, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { normalizeDirectionName } from '../../../lib/business-lines'
import type { Project, Requirement } from '../../../lib/mygo'
import { groupProjectsByParent, parentDirectory } from '../../../lib/project-directory-groups'
import { readableError } from '../../../lib/utils'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { matchesQuery } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible'
import { ErrorLine } from '../../ui/form-parts'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { Toggle } from '../../ui/toggle'
import { EmptyPanel } from '../shared/empty-panel'
import { ProjectRow, ProjectTableHeader, directoryName, type ProjectActiveStat } from './project-library-row'
import { ProjectSortableList } from './project-sortable-list'

type ProjectFilterMode = 'all' | 'active' | 'unverified'

export function ProjectLibrary({ projects, requirements, onOpen, onImport, importing }: {
  projects: Project[]
  requirements: Requirement[]
  onOpen: (id: number) => void
  onImport: () => void
  importing: boolean
}) {
  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState<ProjectFilterMode>('all')
  const [savingGrouping, setSavingGrouping] = useState(false)
  const [groupingError, setGroupingError] = useState('')
  const groupByDirectory = useWorkspace(state => state.data?.projectGrouping ?? false)
  const versions = useWorkspace(state => state.data?.versions ?? [])
  const lastVersionId = useWorkspace(state => state.data?.lastVersionId ?? 0)
  const setGroupByDirectory = useWorkspace(state => state.setProjectGrouping)
  const openVersion = useWorkspace(state => state.openVersion)
  const localGit = isLocalGitAvailable()
  const directoryGroups = groupProjectsByParent(projects)

  const openVersions = versions.filter(v => v.state === 'open')
  const openVersionById = new Map(openVersions.map(v => [v.id, v.name] as const))
  const primaryOpenVersion = openVersions[0]
  const targetVersionId = primaryOpenVersion?.id ?? lastVersionId
  const counts = new Map<number, number>()
  const activeVersionStats = new Map<number, ProjectActiveStat>()
  const projectDirs = new Map<number, Map<string, number>>()

  for (const requirement of requirements) {
    if (requirement.parentId) continue
    const openVerName = openVersionById.get(requirement.versionId)
    const cleanDir = normalizeDirectionName(requirement.direction)
    for (const id of new Set(requirement.projects.map(project => project.projectId))) {
      counts.set(id, (counts.get(id) ?? 0) + 1)
      if (cleanDir) {
        const dirMap = projectDirs.get(id) ?? new Map<string, number>()
        dirMap.set(cleanDir, (dirMap.get(cleanDir) ?? 0) + 1)
        projectDirs.set(id, dirMap)
      }
    }
    if (openVerName) {
      const countedForTotal = new Set<number>()
      for (const delivery of requirement.projects) {
        const prev: ProjectActiveStat = activeVersionStats.get(delivery.projectId) ?? {
          versionName: openVerName,
          done: 0,
          total: 0,
          pendingBranches: 0,
        }
        if (prev.versionName === openVerName) {
          if (!countedForTotal.has(delivery.projectId)) {
            countedForTotal.add(delivery.projectId)
            prev.total += 1
            if (requirement.state === 'done') prev.done += 1
          }
          if (!delivery.branch || (delivery.state !== 'done' && delivery.state !== 'merged')) prev.pendingBranches += 1
          activeVersionStats.set(delivery.projectId, prev)
        }
      }
    }
  }
  const directionsForProject = (projectId: number) =>
    [...(projectDirs.get(projectId)?.entries() ?? [])]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))

  const verifiedCount = projects.filter(p => Boolean(p.verifyCommand)).length
  const unverifiedCount = projects.length - verifiedCount
  const filtered = projects.filter(project => {
    if (filterMode === 'active' && !activeVersionStats.has(project.id)) return false
    if (filterMode === 'unverified' && project.verifyCommand) return false
    return matchesQuery(query, project.name, project.verifyCommand, ...project.directories.flatMap(dir => [dir.path, dir.remote]))
  })
  const visibleIds = new Set(filtered.map(project => project.id))
  const folders = groupByDirectory
    ? Array.from(directoryGroups, ([parent, siblings]) => ({
      parent,
      projects: siblings.filter(project => visibleIds.has(project.id)),
    })).filter(folder => folder.projects.length)
    : []
  const groupedIds = new Set(folders.flatMap(folder => folder.projects.map(project => project.id)))
  const ungrouped = filtered.filter(project => !groupedIds.has(project.id))
  const sharedParent = !groupByDirectory
    ? [...directoryGroups].find(([, siblings]) => siblings.length === projects.length)?.[0]
    : undefined
  const canDrag = !query.trim() && filterMode === 'all'

  async function changeGrouping(enabled: boolean): Promise<void> {
    if (savingGrouping) return
    setSavingGrouping(true)
    setGroupingError('')
    try {
      await setGroupByDirectory(enabled)
    } catch (error) {
      setGroupingError(`无法保存目录分组设置。 ${readableError(error)}`)
    } finally {
      setSavingGrouping(false)
    }
  }

  return (
    <section className="rm-enter grid min-w-0 grid-cols-1 gap-3" aria-labelledby="project-library-title">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-separator pb-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
          <h1 id="project-library-title" tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
            本地项目
          </h1>
          {projects.length > 0 && (
            <span className="text-xs tabular-nums text-muted">
              {projects.length} 个仓库 · {verifiedCount} 个已配置校验命令
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {targetVersionId > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={() => openVersion(targetVersionId)}>
              <span>查看版本看板</span>
              <ArrowRight aria-hidden="true" className="size-3" />
            </Button>
          )}
          {projects.length > 0 && (
            <Button type="button" size="sm" variant="default"
              onClick={onImport} disabled={importing} isPending={importing}>
              <Plus aria-hidden="true" className="size-3.5" />
              {importing ? '导入中…' : localGit ? '导入目录' : '新建项目'}
            </Button>
          )}
        </div>
      </header>

      {projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-border/80 bg-[var(--surface-lane)] p-0.5">
            <Toggle size="sm"
              className="h-6.5 rounded-full px-2.5 text-xs data-[selected=true]:bg-segment data-[selected=true]:text-segment-foreground data-[selected=true]:shadow-xs"
              pressed={filterMode === 'all'}
              onPressedChange={() => setFilterMode('all')}>
              全部项目 <span className="font-mono tabular-nums text-muted">({projects.length})</span>
            </Toggle>
            {primaryOpenVersion && (
              <Toggle size="sm"
                className="h-6.5 rounded-full px-2.5 text-xs data-[selected=true]:bg-segment data-[selected=true]:text-segment-foreground data-[selected=true]:shadow-xs"
                pressed={filterMode === 'active'}
                onPressedChange={on => setFilterMode(on ? 'active' : 'all')}>
                参与活跃版本 <span className="font-mono tabular-nums text-muted">({activeVersionStats.size})</span>
              </Toggle>
            )}
            <Toggle size="sm"
              className="h-6.5 rounded-full px-2.5 text-xs data-[selected=true]:bg-segment data-[selected=true]:text-segment-foreground data-[selected=true]:shadow-xs"
              pressed={filterMode === 'unverified'}
              onPressedChange={on => setFilterMode(on ? 'unverified' : 'all')}>
              待配置校验 <span className="font-mono tabular-nums text-muted">({unverifiedCount})</span>
            </Toggle>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {directoryGroups.size > 0 && (
              <Toggle size="sm" pressed={groupByDirectory} aria-disabled={savingGrouping} aria-busy={savingGrouping}
                className="h-8 shrink-0 gap-1 rounded-full px-2.5 text-xs data-[selected=true]:border-accent/35 data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent-soft-foreground"
                onPressedChange={enabled => void changeGrouping(enabled)}>
                {groupByDirectory && <Check aria-hidden="true" className="size-3" />}
                按目录分组
              </Toggle>
            )}
            <InputGroup variant="secondary" className="h-8! min-h-8! w-56 sm:w-64">
              <InputGroupAddon><Search aria-hidden="true" className="size-3.5 text-muted" /></InputGroupAddon>
              <InputGroupInput aria-label="搜索项目" className="h-8! min-w-0 py-0! text-xs" placeholder="搜索项目名、目录或校验命令"
                value={query} onChange={event => setQuery(event.target.value)} />
              {query && (
                <InputGroupAddon align="inline-end">
                  <Button type="button" size="icon-xs" variant="ghost" aria-label="清空项目搜索" onClick={() => setQuery('')}>
                    <X aria-hidden="true" className="size-3" />
                  </Button>
                </InputGroupAddon>
              )}
            </InputGroup>
          </div>
        </div>
      )}

      <ErrorLine message={groupingError} />

      {filtered.length ? (
        <div className="@container max-w-[96rem] space-y-3">
          {folders.map(folder => (
            <ProjectFolder key={folder.parent} parent={folder.parent} query={query.trim().toLowerCase()} count={folder.projects.length}>
              <div className="overflow-hidden rounded-xl border border-border bg-surface">
                <ProjectTableHeader />
                <ProjectSortableList label={folder.parent} projects={projects} groupProjects={folder.projects} canDrag={canDrag} onOpen={onOpen}>
                  {project => (
                    <ProjectRow project={project} count={counts.get(project.id) ?? 0}
                      activeStat={activeVersionStats.get(project.id)} directions={directionsForProject(project.id)} parentShown />
                  )}
                </ProjectSortableList>
              </div>
            </ProjectFolder>
          ))}
          {ungrouped.length > 0 && (
            <div className="space-y-1">
              {sharedParent && <p className="truncate px-1 text-xs text-muted" title={sharedParent}>{sharedParent}</p>}
              <div className="overflow-hidden rounded-xl border border-border bg-surface">
                <ProjectTableHeader />
                <ProjectSortableList label="项目列表" projects={projects} groupProjects={ungrouped} canDrag={canDrag} onOpen={onOpen}>
                  {project => (
                    <ProjectRow project={project} count={counts.get(project.id) ?? 0}
                      activeStat={activeVersionStats.get(project.id)} directions={directionsForProject(project.id)} parentShown={!!sharedParent} />
                  )}
                </ProjectSortableList>
              </div>
            </div>
          )}
        </div>
      ) : (
        <EmptyPanel
          variant="page"
          icon={<FolderGit2 aria-hidden="true" className="size-4.5" />}
          title={projects.length ? '没有匹配的项目' : '暂无本地项目'}
          body={projects.length ? '试试切换筛选或清空搜索关键词。' : '导入本地 Git 目录后，创建需求时可直接关联仓库与追踪分支状态。'}
          action={projects.length ? (
            <Button type="button" size="sm" variant="outline" onClick={() => { setQuery(''); setFilterMode('all') }}>
              清除筛选
            </Button>
          ) : (
            <Button type="button" size="sm" onClick={onImport} disabled={importing} isPending={importing}>
              <Plus aria-hidden="true" />{importing ? '导入中…' : localGit ? '导入目录' : '新建项目'}
            </Button>
          )}
        />
      )}
    </section>
  )
}

function ProjectFolder({ parent, query, count, children }: {
  parent: string
  query: string
  count: number
  children: ReactNode
}) {
  const name = directoryName(parent)
  return (
    <Collapsible key={query} defaultOpen>
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="w-full justify-start" aria-label={parent}>
          <Disclosure.Indicator><ChevronDown aria-hidden="true" /></Disclosure.Indicator>
          <span className="min-w-0 truncate text-start">{name}</span>
          <span className="min-w-0 flex-1 truncate text-start text-xs text-muted" title={parent}>{parentDirectory(parent)}</span>
          <span className="shrink-0 text-xs text-muted tabular-nums">{count} 个项目</span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="ps-6">{children}</CollapsibleContent>
    </Collapsible>
  )
}
