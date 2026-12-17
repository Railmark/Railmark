'use client'

import { Chip } from '@heroui/react/chip'
import { Description } from '@heroui/react/description'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { CheckCircle2, Folder, GitBranch } from 'lucide-react'
import type { Project } from '../../../lib/mygo'
import { Progress } from '../../ui/progress'
import { DirectionDots } from '../shared/direction-badge'

export interface ProjectActiveStat {
  versionName: string
  done: number
  total: number
  pendingBranches: number
}

const GROUP_LABEL: Record<string, string> = { frontend: '前端', backend: '后端', docs: '文档' }
const ROW_GRID = '@min-[44rem]:grid @min-[44rem]:grid-cols-[minmax(12rem,1.4fr)_minmax(11rem,1.2fr)_minmax(11rem,1.2fr)_8.5rem] @min-[44rem]:items-center @min-[44rem]:gap-3'

export function ProjectTableHeader() {
  return (
    <div
      aria-hidden="true"
      className={`hidden border-b border-separator bg-[var(--surface-lane)] px-3.5 py-2 text-[11px] font-semibold text-muted ${ROW_GRID}`}
    >
      <span>仓库名称与分组</span>
      <span>分支约定与校验命令</span>
      <span>活跃版本推进</span>
      <span className="text-end">交付状态</span>
    </div>
  )
}

export function ProjectRow({ project, count, activeStat, directions = [], parentShown = false }: {
  project: Project
  count: number
  activeStat?: ProjectActiveStat
  directions?: Array<{ name: string, count: number }>
  parentShown?: boolean
  onOpen?: (id: number) => void
}) {
  const detail = projectDirectoryLabel(project, parentShown)
  const singlePath = project.directories.length === 1 ? project.directories[0].path : undefined
  const groupLabel = project.defaultGroup ? (GROUP_LABEL[project.defaultGroup] ?? project.defaultGroup) : ''

  return (
    <ListBox.Item
      id={project.id}
      textValue={project.name}
      className={`min-w-0 rounded-none border-b border-separator/70 px-3.5 py-2.5 last:border-b-0 ${ROW_GRID}`}
    >
      <div className="flex min-w-0 items-center gap-2.5" title={singlePath}>
        <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-separator bg-[var(--surface-lane)] text-foreground">
          <Folder aria-hidden="true" className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Label className="max-w-full truncate font-medium">{project.name}</Label>
            {groupLabel && <Chip size="sm" variant="soft"><Chip.Label className="text-[11px]">{groupLabel}</Chip.Label></Chip>}
            {directions.length > 0 && <DirectionDots directions={directions} />}
          </div>
          {detail && <Description className="block truncate font-mono text-xs">{detail}</Description>}
        </div>
      </div>

      <div className="hidden min-w-0 flex-wrap items-center gap-1.5 @min-[44rem]:flex">
        {project.defaultBaseBranch && (
          <Chip size="sm" variant="secondary" className="shrink-0 gap-1">
            <GitBranch aria-hidden="true" className="size-3 text-muted" />
            <Chip.Label className="font-mono text-[11px]">{project.defaultBaseBranch}</Chip.Label>
          </Chip>
        )}
        {project.verifyCommand ? (
          <Chip size="sm" variant="soft" color="success" className="max-w-full gap-1">
            <CheckCircle2 aria-hidden="true" className="size-3 shrink-0" />
            <Chip.Label className="truncate font-mono text-[11px]">{project.verifyCommand}</Chip.Label>
          </Chip>
        ) : (
          <span className="inline-flex items-center rounded-full border border-dashed border-warning/45 bg-warning-soft/45 px-2 py-0.5 text-[11px] font-medium text-warning-soft-foreground">
            未设校验命令
          </span>
        )}
      </div>

      <div className="hidden min-w-0 items-center gap-2 @min-[44rem]:flex">
        {activeStat ? (
          <>
            <Chip size="sm" variant="soft" color="accent" className="min-w-0 max-w-44 xl:max-w-64">
              <Chip.Label className="truncate text-[11px]">{activeStat.versionName}</Chip.Label>
            </Chip>
            <Progress
              size="sm"
              className="w-14 shrink-0 gap-0"
              aria-label={`${project.name} 版本需求进度`}
              value={activeStat.done}
              maxValue={Math.max(1, activeStat.total)}
            />
            <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{activeStat.done} / {activeStat.total}</span>
          </>
        ) : (
          <span className="text-xs text-muted">暂无活跃版本需求</span>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end">
        {activeStat && activeStat.pendingBranches > 0 ? (
          <Chip size="sm" variant="soft" color="warning">
            <Chip.Label className="font-mono text-[11px] tabular-nums">{activeStat.pendingBranches} 分支推进中</Chip.Label>
          </Chip>
        ) : count > 0 ? (
          <Chip size="sm" variant="soft" color="success">
            <Chip.Label className="text-[11px]">交付已就绪</Chip.Label>
          </Chip>
        ) : (
          <span className="text-xs tabular-nums text-muted">0 条需求</span>
        )}
      </div>
    </ListBox.Item>
  )
}

export function directoryName(path: string): string {
  const normalized = path.replace(/\/+$/, '')
  return normalized.slice(normalized.lastIndexOf('/') + 1) || path
}

function projectDirectoryLabel(project: Project, parentShown: boolean): string | undefined {
  const { directories, name } = project
  if (directories.length > 1) return `${directories.length} 个目录`
  const path = directories[0]?.path
  if (!path) return
  const folder = directoryName(path)
  if (parentShown) return folder === name ? undefined : folder
  return path.replace(/^\/(?:Users|home)\/[^/]+/, '~')
}
