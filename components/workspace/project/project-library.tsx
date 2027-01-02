'use client'

import { t } from '@/lib/i18n'
import { CheckCircle2, ChevronLeft, FolderGit2, Plus } from 'lucide-react'
import type { Project, Requirement, Workspace } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { TabStage } from '@/components/ui/view-transition'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import board from '../dashboard/dashboard.module.scss'
import { usePageArchetype } from '@/lib/page-archetype'
import { EmptyPanel } from '../shared/empty-panel'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { ListDetailSplit, SeamlessPaneToggle, useListPane } from '../shared/list-detail-split'
import { ProjectDetail } from './project-detail'
import { ProjectDirectory, ProjectDirectoryHeader } from './project-directory'
import { ProjectGit } from './project-git'
import { ProjectRepoRail } from './project-repo-rail'
import { useInspectProjects } from './use-inspect-projects'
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

function ProjectTools({ session, onImport, importing }: LibraryProps) {
  const { state, patch, git, project } = session
  const { view } = state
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
    </div>
  )

  const actionsNode = view === 'git' ? null : (
    <Button size="xs" className={styles.primaryCta} disabled={importing} isPending={importing} onClick={() => onImport()}>
      <Plus aria-hidden />{importing ? t('导入中…') : isLocalGitAvailable() ? t('导入目录') : t('新建项目')}
    </Button>
  )

  if (hasHeader) {
    return (
      <WorkspaceHeaderSlot
        tabs={tabsNode}
        actions={actionsNode ? <div className={styles.headerActions}>{actionsNode}</div> : undefined}
      />
    )
  }

  return (
    <header className={board.tools}>
      {tabsNode}
      {actionsNode && <div className={styles.controls}>{actionsNode}</div>}
    </header>
  )
}

export function ProjectLibrary(props: LibraryProps) {
  const { data, session, onImport, importing, onEdit, onRequirement, onVersion } = props
  const { state, choices, retained, project, directoryId, patch, select, git } = session
  const isIsland = usePageArchetype('projects') === 'island'
  const listPane = useListPane('projects', !!project)
  const { versions, requirements, projects } = data
  useInspectProjects(projects)
  const onDirectory = (id: number) => patch({ directoryId: id, projectId: project?.id })
  const onGit = (request: GitRequest) => git(request.directoryId)
  const list = () => patch({ reading: false })
  const back = () => {
    list()
    requestAnimationFrame(() => document.getElementById(`project-link-${project?.id}`)?.closest<HTMLElement>('[role=option]')?.focus())
  }
  const expandToggle = project && state.view === 'directory' && listPane.collapsed
    ? <SeamlessPaneToggle pane={listPane} />
    : undefined

  const directory = state.view === 'directory' && projects.length > 0
  const empty = !project && (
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
  )

  return (
    <section className={`${board.workspace} ${styles.library} rm-enter`} aria-label={t('本地项目')}>
      <ProjectTools {...props} />
      {retained && (
        <div className={styles.saved}>
          <CheckCircle2 aria-hidden size={15} className="shrink-0 text-success-soft-foreground" />
          <span role="status" className="min-w-0 wrap-anywhere">{retained.name} {t('已保存，当前项目不再符合筛选条件。')}</span>
          <Button size="xs" variant="ghost" className="shrink-0 rounded-full text-accent-soft-foreground"
            onClick={() => patch({ query: '', filter: 'all' })}>{t('清除筛选')}</Button>
        </div>
      )}
      <div className={styles.body}>
        {!project && !directory ? empty : isIsland ? (
          <div className={styles.islandStage}>
            {projects.length > 0 && (
              <ProjectRepoRail
                projects={projects}
                selectedId={project?.id}
                onSelect={id => select(id, state.view)}
              />
            )}
            <TabStage tabKey={state.view} className="flex min-h-0 flex-1 flex-col">
              {state.view === 'git' && project ? (
                <div className={styles.islandGitWrap}>
                  <ProjectGit
                    island
                    project={project} projects={choices} onSelectProject={id => select(id, 'git')}
                    directoryId={directoryId} onDirectory={onDirectory}
                    onEdit={() => onEdit(project)} onRequirement={onRequirement}
                    onBind={() => patch({ view: 'directory', reading: true })} onClose={() => patch({ view: 'directory' })}
                  />
                </div>
              ) : project ? (
                <div className={styles.islandTray}>
                  <ProjectDetail
                    key={project.id} project={project} requirements={requirements} versions={versions}
                    backLabel={t('返回项目列表')} onBack={back} onRename={() => onEdit(project)}
                    onAddDirectory={() => onImport(project)} importing={importing}
                    onRequirement={onRequirement} onGit={onGit}
                    onSaved={id => session.retainSaved(id)}
                    onVersion={id => { patch({ reading: true }); onVersion(id) }}
                    selectedVersionId={state.versionId} onSelectVersion={versionId => patch({ versionId })}
                    onOpenGitTab={() => git()}
                  />
                </div>
              ) : empty}
            </TabStage>
          </div>
        ) : (
          <TabStage tabKey={state.view} className="flex min-h-0 flex-1 flex-col">
            {state.view === 'git' && project ? (
              <div className={styles.gitWrap}>
                <ProjectGit
                  project={project} projects={choices} onSelectProject={id => select(id, 'git')}
                  directoryId={directoryId} onDirectory={onDirectory}
                  onEdit={() => onEdit(project)} onRequirement={onRequirement}
                  onBind={() => patch({ view: 'directory', reading: true })} onClose={() => patch({ view: 'directory' })}
                />
              </div>
            ) : (
              <div className={styles.splitStage}>
                <ListDetailSplit
                  pane={listPane}
                  flush
                  seamless
                  className={cn(styles.split, !project && styles.emptySplit)}
                  mobileDetail={!!project && state.reading}
                  listHeader={<ProjectDirectoryHeader session={session} projects={projects} grouped={data.projectGrouping} />}
                  list={(
                    <ScrollArea scrollbarSize="thin" className="h-full" viewportProps={{ size: 0 }}>
                      {project ? <ProjectDirectory session={session} projects={projects} grouped={data.projectGrouping} />
                        : !listPane.desktop && empty}
                    </ScrollArea>
                  )}
                >
                  {project ? (
                    <div className={styles.detailShell}>
                      <Button size="xs" variant="ghost" className={`${styles.back} rounded-full`} onClick={back}>
                        <ChevronLeft aria-hidden />{t('返回项目列表')}
                      </Button>
                      <ProjectDetail
                        key={project.id} project={project} requirements={requirements} versions={versions}
                        backLabel={t('返回项目列表')} onBack={back} onRename={() => onEdit(project)}
                        onAddDirectory={() => onImport(project)} importing={importing}
                        onRequirement={onRequirement} onGit={onGit}
                        onSaved={id => session.retainSaved(id)}
                        onVersion={id => { patch({ reading: true }); onVersion(id) }}
                        selectedVersionId={state.versionId} onSelectVersion={versionId => patch({ versionId })}
                        onOpenGitTab={() => git()} listToggle={expandToggle}
                      />
                    </div>
                  ) : listPane.desktop && (
                    <div className={styles.detailShell}>{empty}</div>
                  )}
                </ListDetailSplit>
              </div>
            )}
          </TabStage>
        )}
      </div>
    </section>
  )
}
