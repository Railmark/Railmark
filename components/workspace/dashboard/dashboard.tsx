import { Description } from '@heroui/react/description'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { ArrowRight, CircleDot, FolderGit2, Layers, Plus } from 'lucide-react'
import type { Workspace } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { dashboardVersions } from '../../../lib/version-order'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { EmptyPanel } from '../shared/empty-panel'
import { SectionHeader } from '../shared/section-header'
import styles from './dashboard.module.scss'
import { DashboardVersions } from './dashboard-versions'

interface DashboardProps {
  data: Workspace
  onCreate: () => void
  onVersion: (id: number) => void
  onProjects: () => void
  onProject: (id: number) => void
}

export function Dashboard({ data, onCreate, onVersion, onProjects, onProject }: DashboardProps) {
  const { versions, requirements, projects } = data
  const active = new Set(versions.filter(version => version.state === 'open').map(version => version.id))
  const pending = requirements.filter(requirement => active.has(requirement.versionId) && requirement.state !== 'done').length
  const metrics = [
    { label: '进行中的版本', value: active.size, Icon: Layers },
    { label: '未完成的需求', value: pending, Icon: CircleDot },
    { label: '本地项目', value: projects.length, Icon: FolderGit2 },
  ]

  return (
    <section className="@container rm-enter grid min-w-0 gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">版本工作台</h1>
        <Button type="button" size="sm" variant={versions.length === 0 ? 'outline' : 'default'} onClick={onCreate}>
          <Plus aria-hidden="true" />新建版本
        </Button>
      </header>

      <Card variant="secondary" className="overflow-hidden p-0 shadow-none">
        <dl aria-label="工作区概况" className="grid divide-y divide-border/60 @min-[25rem]:grid-cols-3 @min-[25rem]:divide-x @min-[25rem]:divide-y-0">
          {metrics.map(({ label, value, Icon }) => (
            <div key={label} className={styles.metricCell}>
              <dt className="flex items-center gap-1.5 text-xs text-muted">
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{label}</span>
              </dt>
              <dd className={cn(styles.metricValue, 'text-2xl font-semibold tracking-tight')}>{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="grid items-stretch gap-4 @min-[54rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <DashboardVersions
          versions={dashboardVersions(versions)}
          requirements={requirements}
          onVersion={onVersion}
          onCreate={onCreate}
        />
        <section aria-labelledby="dashboard-projects" className="flex min-w-0 flex-col">
          <SectionHeader
            id="dashboard-projects"
            title="项目库"
            className="mb-2.5 min-h-8"
            meta={projects.length > 0 ? (
              <span className="text-xs font-normal tabular-nums text-muted">{projects.length}</span>
            ) : undefined}
            actions={
              <Button type="button" variant="ghost" size="xs" className="text-muted hover:text-foreground" onClick={onProjects}>
                <span>{projects.length ? '查看全部' : '去导入'}</span>
                <ArrowRight aria-hidden="true" className="size-3" />
              </Button>
            }
          />
          {projects.length ? (
            <Card variant="secondary" className="flex-1 p-1.5 shadow-none">
              <ListBox aria-labelledby="dashboard-projects" selectionMode="none" className="workspace-list bg-transparent p-0">
                {projects.slice(0, 4).map(project => (
                  <ListBox.Item key={project.id} id={project.id} textValue={project.name}
                    onAction={() => onProject(project.id)}>
                    <div className="min-w-0 flex-1" title={project.name}>
                      <Label className="block max-w-full truncate font-medium">{project.name}</Label>
                    </div>
                    <Description className="shrink-0 whitespace-nowrap text-xs tabular-nums">
                      {project.directories.length} 个目录
                    </Description>
                  </ListBox.Item>
                ))}
              </ListBox>
            </Card>
          ) : (
            <EmptyPanel
              variant="inline"
              className="flex-1"
              icon={<FolderGit2 aria-hidden="true" className="size-4" />}
              title="暂无本地项目"
              body="导入目录后，即可在新建需求时直接关联。"
              action={
                <Button type="button" size="sm" variant="outline" onClick={onProjects}>
                  去项目库导入
                </Button>
              }
            />
          )}
        </section>
      </div>
    </section>
  )
}
