'use client'

import { t } from '@/lib/i18n'
import { CheckCircle2, ChevronLeft, FolderGit2, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import type { Project, Requirement, Workspace } from '@/lib/mygo'
import { usePageArchetype } from '@/lib/page-archetype'
import type { GitRequest } from '@/lib/types'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { TabStage } from '@/components/ui/view-transition'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import board from '../dashboard/dashboard.module.scss'
import { EmptyPanel } from '../shared/empty-panel'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { ListDetailSplit, SeamlessPaneToggle, useListPane } from '../shared/list-detail-split'
import { ProjectDetail } from './project-detail'
import { ProjectDirectory, ProjectDirectoryHeader } from './project-directory'
import { ProjectGit } from './project-git'
import { ProjectIslandView } from './project-island-view'
import { ProjectMatrix } from './project-matrix'
import { matchesProject, projectFilters, type ProjectFilter } from './project-summary'
import { projectViews, type ProjectSession, type ProjectView } from './use-project-session'
import styles from './project-library.module.scss'

interface LibraryProps {
  data: Workspace
  session: ProjectSession
  onImport: (target?: Project) => void
  importing: boolean
  onEdit: (target: Project) => void
  onRequirement: (item: Requirement) => void
  onVersion: (id: number) => void
}

function ProjectTools({ data, session, onImport, importing, listToggle, hideTopFilters }: LibraryProps & {
  listToggle?: ReactNode
  hideTopFilters?: boolean
}) {
  const { state, patch, select, git, project, stats, choices } = session
  const { view, query, filter } = state
  const input = useRef<HTMLInputElement>(null)
  const hasHeader = useHasWorkspaceHeader()

  function changeView(key: string) {
    if (key === 'git') git()
    else patch({ view: key as ProjectView, reading: false })
  }

  const tabsNode = (
    <div className="flex min-w-0 items-center gap-2">
      <Tabs value={view} variant="secondary" className={board.views} onValueChange={changeView}>
        <TabsList aria-label={t('本地项目视图')} className={board.tabs}>
          {Object.entries(projectViews).map(([key, label]) => (
            <TabsTrigger key={key} value={key} className={board.tab} disabled={!project && key === 'git'}>
              <span className={board.tabLabel}>{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {listToggle}
    </div>
  )

  const filtersNode = view === 'git' && project ? (
    <Select aria-label={t('选择 Git 项目')} value={String(project.id)} onValueChange={id => select(+id, 'git')}>
      <SelectTrigger className={styles.gitPicker}>
        <FolderGit2 aria-hidden size={14} /><SelectValue />
      </SelectTrigger>
      <SelectContent className={board.options}>
        {choices.map(p => <SelectItem value={String(p.id)} key={p.id} textValue={p.name}>{p.name}</SelectItem>)}
      </SelectContent>
    </Select>
  ) : (
    <>
      <label className={styles.search}>
        <Search size={14} aria-hidden />
        <input aria-label={t('搜索项目')} ref={input} value={query} placeholder={t('搜索项目、路径或校验命令')}
          onChange={event => patch({ query: event.target.value, reading: false })} />
        {query && (
          <button type="button" aria-label={t('清空项目搜索')} onClick={() => {
            patch({ query: '', reading: false })
            input.current?.focus()
          }}><X size={14} aria-hidden /></button>
        )}
      </label>
      <Select aria-label={t('按项目状态筛选')} value={filter} onValueChange={key => patch({ filter: key as ProjectFilter, reading: false })}>
        <SelectTrigger className={styles.filterPill} data-active={filter !== 'all'}>
          <SlidersHorizontal size={13} aria-hidden /><SelectValue className={board.filterValue}>{projectFilters[filter]}</SelectValue>
        </SelectTrigger>
        <SelectContent className={board.options}>
          {Object.entries(projectFilters).map(([key, name]) => (
            <SelectItem key={key} value={key} textValue={name}>
              {name}<span className="ms-auto font-mono text-xs text-muted">{data.projects.filter(p =>
                matchesProject(p, stats, key as ProjectFilter, query)).length}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  )

  const actionsNode = (
    <Button size="xs" className={styles.primaryCta} disabled={importing} isPending={importing} onClick={() => onImport()}>
      <Plus aria-hidden />{importing ? t('导入中…') : isLocalGitAvailable() ? t('导入目录') : t('新建项目')}
    </Button>
  )

  if (hasHeader) {
    return (
      <WorkspaceHeaderSlot
        tabs={tabsNode}
        actions={<div className={styles.headerActions}>{!hideTopFilters && filtersNode}{actionsNode}</div>}
      />
    )
  }

  return (
    <header className={board.tools}>
      {tabsNode}
      <div className={styles.controls}>
        {filtersNode}
        {actionsNode}
      </div>
    </header>
  )
}

export function ProjectLibrary(props: LibraryProps) {
  const { data, session, onImport, importing, onEdit, onRequirement } = props
  const { state, choices, retained, project, directoryId, patch, select, git } = session
  const archetype = usePageArchetype('projects')
  const listPane = useListPane('projects', !!project)
  const { versions, requirements, projects } = data
  const onDirectory = (id: number) => patch({ directoryId: id, projectId: project?.id })
  const onGit = (request: GitRequest) => git(request.directoryId)
  const list = () => patch({ reading: false })
  const back = () => {
    list()
    requestAnimationFrame(() => document.getElementById(`project-link-${project?.id}`)?.closest<HTMLElement>('[role=option]')?.focus())
  }
  const expandToggle = project && state.view === 'directory' && archetype === 'studio' && listPane.collapsed
    ? <SeamlessPaneToggle pane={listPane} />
    : undefined

  const islandDirectory = state.view === 'directory' && archetype === 'island' && projects.length > 0

  return (
    <section className={`${board.workspace} ${styles.library} rm-enter`} aria-label={t('本地项目')}>
      <ProjectTools {...props} hideTopFilters={islandDirectory} />
      {retained && (
        <div className={styles.saved}>
          <CheckCircle2 aria-hidden size={15} className="shrink-0 text-success-soft-foreground" />
          <span role="status" className="min-w-0 wrap-anywhere">{retained.name} {t('已保存，当前项目不再符合筛选条件。')}</span>
          <Button size="xs" variant="ghost" className="shrink-0 rounded-full text-accent-soft-foreground"
            onClick={() => patch({ query: '', filter: 'all' })}>{t('清除筛选')}</Button>
        </div>
      )}
      <div className={styles.body}>
        {!project && !islandDirectory ? (
          <div className={styles.emptyWrap}>
            <EmptyPanel variant="page" icon={<FolderGit2 />}
              title={projects.length ? t('没有匹配的项目') : t('暂无本地项目')}
              body={projects.length ? t('试试其他项目名或清除筛选条件。') :
                isLocalGitAvailable() ? t('导入本地 Git 目录后，即可关联需求并查看分支。') : t('新建项目后，即可关联需求和版本。')}
              action={projects.length ? (
                <Button size="sm" variant="outline" className="rounded-full" onClick={() => patch({ query: '', filter: 'all' })}>
                  {t('清除筛选')}
                </Button>
              ) : (
                <Button size="sm" className="rounded-full" disabled={importing} isPending={importing} onClick={() => onImport()}>
                  <Plus aria-hidden />{t('添加第一个项目')}
                </Button>
              )}
            />
          </div>
        ) : (
          <TabStage tabKey={`${state.view}:${state.view === 'directory' ? archetype : ''}`} className="flex min-h-0 flex-1 flex-col">
            {state.view === 'matrix' && project ? (
              <ProjectMatrix
                projects={choices} project={project} versions={versions} requirements={requirements}
                onVersion={props.onVersion} versionId={state.versionId} directoryId={directoryId}
                onDirectory={onDirectory} onEdit={onEdit} onSelect={(id, v) => select(id, 'matrix', v)}
                onRequirement={onRequirement} onGit={onGit} onProject={id => select(id, 'directory', state.versionId)}
              />
            ) : state.view === 'git' && project ? (
              <div className={styles.gitWrap}>
                <ProjectGit
                  project={project} directoryId={directoryId} onDirectory={onDirectory}
                  onEdit={() => onEdit(project)} onRequirement={onRequirement}
                  onBind={() => patch({ view: 'directory', reading: true })} onClose={() => patch({ view: state.from })}
                />
              </div>
            ) : islandDirectory ? (
              <ProjectIslandView
                projects={choices} allProjects={projects} project={project} stats={session.stats}
                query={state.query} filter={state.filter} onPatch={patch}
                versions={versions} requirements={requirements}
                onSelect={id => select(id, 'directory', state.versionId)}
                onEdit={onEdit} onAddDirectory={target => onImport(target)}
                onRequirement={onRequirement} onGit={onGit}
                onMatrix={() => patch({ view: 'matrix', reading: false })} importing={importing}
              />
            ) : project ? (
              <ListDetailSplit
                pane={listPane}
                flush
                seamless
                className={styles.split}
                mobileDetail={state.reading}
                listHeader={<ProjectDirectoryHeader session={session} projects={projects} grouped={data.projectGrouping} />}
                list={(
                  <ScrollArea scrollbarSize="thin" className="h-full" viewportProps={{ size: 0 }}>
                    <ProjectDirectory hideHeading session={session} projects={projects} grouped={data.projectGrouping} />
                  </ScrollArea>
                )}
              >
                <ScrollArea scrollbarSize="thin" className="h-full" viewportProps={{ size: 0, className: styles.detail }}>
                  <Button size="xs" variant="ghost" className={`${styles.back} rounded-full`} onClick={back}>
                    <ChevronLeft aria-hidden />{t('返回项目列表')}
                  </Button>
                  <ProjectDetail
                    key={project.id} project={project} requirements={requirements} versions={versions}
                    backLabel={t('返回项目列表')} onBack={back} onRename={() => onEdit(project)}
                    onAddDirectory={() => onImport(project)} importing={importing}
                    onRequirement={onRequirement} onGit={onGit} listToggle={expandToggle}
                  />
                </ScrollArea>
              </ListDetailSplit>
            ) : null}
          </TabStage>
        )}
      </div>
    </section>
  )
}
