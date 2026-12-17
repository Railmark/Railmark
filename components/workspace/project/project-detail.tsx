import { Chip } from '@heroui/react/chip'
import { Description } from '@heroui/react/description'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { ChevronRight, FolderGit2, FolderMinus, FolderPlus, GitBranch, Globe, Layers, SlidersHorizontal, Tag, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useGitChecks } from '../../../lib/git-checks'
import { isDesktopRuntime } from '../../../lib/cloud/runtime'
import { requirementStateLabel } from '../../../lib/constants'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { hasBoundLocalGit, isCloudWorkspaceActive, isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../../ui/item'
import { Separator } from '../../ui/separator'
import { EmptyPanel } from '../shared/empty-panel'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { ProjectIconAction } from '../shared/project-icon-action'
import { SectionHeader } from '../shared/section-header'
import { Status } from '../shared/status'
import { CloudLocalBindCard } from './cloud-local-bind-card'
import { ProjectConventionsCard } from './project-conventions-card'
import { RemoveProjectDialog } from './remove-project-dialog'
import type { RemoveTarget } from './remove-project-dialog'

interface ProjectDetailProps {
  project: Project
  requirements: Requirement[]
  versions: Version[]
  onBack: () => void
  backLabel: string
  activeDirectoryId?: number
  onRename: () => void
  onAddDirectory: () => void
  onRequirement: (req: Requirement) => void
  onGit: (request: GitRequest) => void
  importing: boolean
}

export function ProjectDetail(props: ProjectDetailProps) {
  const { project, requirements, versions, activeDirectoryId, onRename, onAddDirectory, onRequirement, onGit, importing } = props
  const associations = Map.groupBy(requirements.filter(req => req.projects.some(item => item.projectId === project.id)),
    req => req.versionId)
  const totalLinked = [...associations.values()].reduce((sum, list) => sum + list.length, 0)
  const localGit = isLocalGitAvailable()
  const activeBranch=useGitChecks(s=>s.checks[project.directories[0]?.id]?.status.branch)
  const cloudBridgeAvailable = isDesktopRuntime() && isCloudWorkspaceActive()
  const [removing, setRemoving] = useState<RemoveTarget>()
  const opener = useRef<HTMLElement | null>(null)

  function askRemove(target: RemoveTarget, trigger: HTMLElement): void {
    opener.current = trigger
    setRemoving(target)
  }

  return (
    <article className="@container rm-enter space-y-5">
      <header className="pb-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 data-detail-heading tabIndex={-1}
            className="min-w-0 flex-1 text-lg font-semibold tracking-tight wrap-anywhere outline-none">
            {project.name}
          </h1>
          <div role="group" aria-label="项目操作" className="flex shrink-0 items-center gap-1">
            <Button type="button" size="sm" variant="ghost" className="text-muted hover:text-foreground" onClick={onRename}>
              <SlidersHorizontal aria-hidden="true" />项目设置
            </Button>
            <Separator orientation="vertical" isDecorative className="mx-0.5 h-4 self-center" />
            <ProjectIconAction label="移除项目" tooltipSide="bottom" className="text-muted hover:text-danger"
              onClick={event => askRemove({ project }, event.currentTarget)}>
              <Trash2 aria-hidden="true" />
            </ProjectIconAction>
          </div>
        </div>
      </header>

      <ProjectConventionsCard project={project} onEdit={onRename} />

      <div className="grid grid-cols-1 items-start gap-5 @min-[76rem]:grid-cols-[minmax(22rem,0.95fr)_minmax(0,1.45fr)]">
        <section aria-labelledby="project-directories" className="min-w-0 space-y-2">
        <SectionHeader
          id="project-directories"
          title={localGit ? '本地目录' : '仓库绑定'}
          meta={localGit && <span className="text-xs font-normal tabular-nums text-muted">{project.directories.length}</span>}
          actions={localGit ? (
            <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground"
              onClick={onAddDirectory} disabled={importing} isPending={importing}>
              <FolderPlus aria-hidden="true" className="size-3.5" />
              {importing ? '添加中…' : '添加目录'}
            </Button>
          ) : undefined}
        />
        {(!cloudBridgeAvailable || !!project.gitBinding?.match) && <Card variant="default" className="gap-0 overflow-hidden rounded-xl border border-border p-0 shadow-none">
          <ItemGroup className="gap-0 divide-y divide-border">
            {project.directories.map(dir => {
              const active = activeDirectoryId === dir.id
              const canInspect = hasBoundLocalGit([dir])
              return (
                <div role="listitem" key={dir.id || dir.path}>
                  <Item size="sm" className="flex-nowrap items-center gap-3 rounded-none border-0 px-3.5 py-3">
                    <ItemMedia className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-default/60 text-muted">
                      <FolderGit2 aria-hidden="true" className="size-4" />
                    </ItemMedia>
                    <ItemContent className="min-w-0 gap-0.5">
                      <ItemTitle className="block select-text font-medium text-foreground [overflow-wrap:anywhere]">
                        {dir.path}
                      </ItemTitle>
                      {cloudBridgeAvailable && project.gitBinding?.match &&
                        <ItemDescription className="text-xs text-muted wrap-anywhere">当前分支 · {(activeBranch??project.gitBinding.match.branch)||'未检出'}</ItemDescription>}
                      {dir.remote && dir.path!==dir.remote && !cloudBridgeAvailable && (
                        <ItemDescription className="flex items-start gap-1.5 select-text font-mono text-xs leading-5 text-muted [overflow-wrap:anywhere]">
                          <Globe aria-hidden="true" className="mt-1 size-3 shrink-0" />
                          <span className="min-w-0">{dir.remote}</span>
                        </ItemDescription>
                      )}
                    </ItemContent>
                    <ItemActions className="shrink-0 items-center gap-1.5">
                      {canInspect ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={active ? 'default' : 'secondary'}
                          aria-expanded={active}
                          aria-controls={active ? 'git-panel' : undefined}
                          onClick={event => {
                            if (active) {
                              document.getElementById('git-panel-title')?.focus({ preventScroll: true })
                            } else {
                              event.currentTarget.focus({ preventScroll: true })
                              onGit({ projectId:project.id, directoryId: dir.id, name: project.name, path: dir.path })
                            }
                          }}>
                          <GitBranch aria-hidden="true" />
                          {active ? 'Git 面板' : '查看 Git'}
                        </Button>
                      ) : (
                        <Chip size="sm" variant="secondary"><Chip.Label>未连接本机</Chip.Label></Chip>
                      )}
                      {localGit && project.directories.length > 1 && (
                        <ProjectIconAction label="移除目录" tooltipSide="left" className="text-muted hover:text-danger"
                          onClick={event => askRemove({ project, directory: dir }, event.currentTarget)}>
                          <FolderMinus aria-hidden="true" />
                        </ProjectIconAction>
                      )}
                    </ItemActions>
                  </Item>
                </div>
              )
            })}
          </ItemGroup>
        </Card>}
        {cloudBridgeAvailable && <CloudLocalBindCard project={project} />}
      </section>

        <section aria-labelledby="project-requirements" className="min-w-0 space-y-2.5">
        <SectionHeader
          id="project-requirements"
          title="关联版本与需求"
          meta={totalLinked > 0 ? <span className="text-xs font-normal tabular-nums text-muted">{totalLinked}</span> : undefined}
        />
        {associations.size ? (
          <div className="space-y-3">
            {versions.filter(version => associations.has(version.id)).map(version => {
              const list = associations.get(version.id) ?? []
              return (
                <section key={version.id} className="space-y-1.5">
                  <div className="flex items-center gap-2 ps-0.5">
                    <h3 id={`project-version-${version.id}`} className="flex items-center gap-1.5 font-mono text-xs font-medium text-muted">
                      <Tag aria-hidden="true" className="size-3.5 shrink-0" />
                      <span className="min-w-0 wrap-anywhere">{version.name}</span>
                    </h3>
                    <Chip size="sm" variant="secondary">
                      <Chip.Label className="tabular-nums">{list.length}</Chip.Label>
                    </Chip>
                  </div>
                  <Card variant="default" className="gap-0 overflow-hidden rounded-xl border border-border p-0 shadow-none">
                    <ListBox aria-labelledby={`project-version-${version.id}`} selectionMode="none" className="divide-y divide-border/70 bg-transparent p-0">
                      {list.map(req => {
                        const links = req.projects.filter(link => link.projectId === project.id)
                        const branches = [...new Set(links.map(link => link.branch || '分支待绑定'))].join(' · ')
                        return (
                          <ListBox.Item key={req.id} id={req.id} textValue={req.title} className="rounded-none px-3.5 py-2.5" onAction={() => onRequirement(req)}>
                            <div id={`project-requirement-${req.id}`} className="min-w-0 flex-1">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <IssueKeyBadge issueKey={req.key} />
                                <Label className="min-w-0 flex-1 wrap-anywhere font-medium">{req.title}</Label>
                              </div>
                              <Description className="block font-mono wrap-anywhere" title={branches}>
                                <span className="sr-only">{requirementStateLabel(req.state)}，</span>
                                需求分支 · {branches}
                              </Description>
                            </div>
                            <span aria-hidden="true" className="flex shrink-0 items-center gap-1.5">
                              <Status state={req.state} />
                              <ChevronRight aria-hidden="true" className="size-3 text-muted" />
                            </span>
                          </ListBox.Item>
                        )
                      })}
                    </ListBox>
                  </Card>
                </section>
              )
            })}
          </div>
        ) : (
          <EmptyPanel
            variant="inline"
            surface="outline"
            icon={<Layers aria-hidden="true" className="size-4" />}
            title="还没有关联的需求"
            body="在版本中新建或编辑需求并关联此项目后，即可在此查看进度与分支。"
          />
        )}
      </section>
      </div>

      {removing && <RemoveProjectDialog target={removing} onClose={() => setRemoving(undefined)}
        restoreFocus={() => {
          if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
          else document.querySelector<HTMLElement>('[data-detail-heading]')?.focus({ preventScroll: true })
        }} />}
    </article>
  )
}
