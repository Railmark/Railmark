import { GitBranch, GitCommitHorizontal, Pencil, Tag, Terminal } from 'lucide-react'
import { cn } from '../../../lib/utils'
import type { Project } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { SectionHeader } from '../shared/section-header'

const groupLabels: Record<string, string> = {
  frontend: '前端',
  backend: '后端',
}

export function ProjectConventionsCard({ project, onEdit }: {
  project: Project
  onEdit: () => void
}) {
  const cells = [
    {
      label: '归属分组',
      value: project.defaultGroup ? (groupLabels[project.defaultGroup] ?? project.defaultGroup) : '不指定',
      set: Boolean(project.defaultGroup),
      mono: false,
      Icon: Tag,
    },
    {
      label: '基准分支',
      value: project.defaultBaseBranch || '未设置',
      set: Boolean(project.defaultBaseBranch),
      mono: true,
      Icon: GitBranch,
    },
    {
      label: '分支前缀',
      value: project.branchPrefix || '未设置',
      set: Boolean(project.branchPrefix),
      mono: true,
      Icon: GitCommitHorizontal,
    },
    {
      label: '校验命令',
      value: project.verifyCommand || '未设置',
      set: Boolean(project.verifyCommand),
      mono: true,
      Icon: Terminal,
    },
  ]

  return (
    <section aria-labelledby="project-conventions" className="space-y-2">
      <SectionHeader
        id="project-conventions"
        title="默认交付约定"
        actions={
          <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground" onClick={onEdit}>
            <Pencil aria-hidden="true" className="size-3" />
            编辑约定
          </Button>
        }
      />
      <Card variant="secondary" className="overflow-hidden p-0 shadow-none">
        <dl aria-label="默认交付约定详情"
          className="grid grid-cols-2 divide-y divide-border @min-[42rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] @min-[42rem]:divide-x @min-[42rem]:divide-y-0">
          {cells.map(({ label, value, set, mono, Icon }) => (
            <div key={label} className="flex min-w-0 flex-col gap-1.5 px-4 py-3.5 @max-[42rem]:odd:border-r @max-[42rem]:odd:border-border">
              <dt className="flex items-center gap-1.5 text-xs leading-4 text-muted">
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </dt>
              <dd title={set ? value : undefined}
                className={cn('truncate text-sm leading-5 font-medium', mono && set && 'font-mono', !set && 'font-normal text-muted')}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
    </section>
  )
}
