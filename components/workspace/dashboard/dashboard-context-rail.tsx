'use client'

import { Chip } from '@heroui/react/chip'
import { Description } from '@heroui/react/description'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { AlertTriangle, ArrowRight, Bot, ChevronRight, FolderGit2, GitFork } from 'lucide-react'
import { normalizeDirectionName, UNASSIGNED_DIRECTION } from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import { VERSION_HEALTHS } from '../../../lib/constants'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import type { TeamView } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { DirectionDots } from '../shared/direction-badge'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import styles from './dashboard.module.scss'

interface DashboardContextRailProps {
  projects: Project[]
  versions: Version[]
  summaryVersions?: Version[]
  requirements: Requirement[]
  activeDirection?: string
  onProjects: () => void
  onProject: (id: number) => void
  onVersion: (id: number) => void
  onPickProject?: () => void
  onTeamSection?: (section: TeamView) => void
}

export function DashboardContextRail({
  projects, versions, summaryVersions, requirements, activeDirection = 'all',
  onProjects, onProject, onVersion, onPickProject, onTeamSection,
}: DashboardContextRailProps) {
  const { squads, actors, workflows } = useTeamStore()
  const bots = actors.filter(actor => actor.kind === 'bot')
  const enabledBots = bots.filter(bot => bot.enabled)
  const displayBots = (enabledBots.length > 0 ? enabledBots : bots).slice(0, 3)
  const defaultWorkflow = workflows[0]

  const openVersionById = new Map(versions.filter(v => v.state === 'open').map(v => [v.id, v.name] as const))
  const projectActiveVersion = new Map<number, string>()
  const projectDirs = new Map<number, Map<string, number>>()
  const projectHasUnassigned = new Set<number>()

  for (const item of topLevelRequirements(requirements)) {
    const versionName = openVersionById.get(item.versionId)
    const dirName = normalizeDirectionName(item.direction)
    for (const delivery of item.projects) {
      if (versionName && !projectActiveVersion.has(delivery.projectId)) {
        projectActiveVersion.set(delivery.projectId, versionName)
      }
      if (!dirName) projectHasUnassigned.add(delivery.projectId)
      else {
        const counts = projectDirs.get(delivery.projectId) ?? new Map<string, number>()
        counts.set(dirName, (counts.get(dirName) ?? 0) + 1)
        projectDirs.set(delivery.projectId, counts)
      }
    }
  }

  const projectMatches = (id: number) => {
    if (activeDirection === 'all') return true
    if (activeDirection === UNASSIGNED_DIRECTION) return projectHasUnassigned.has(id)
    return projectDirs.get(id)?.has(activeDirection) ?? false
  }

  const orderedProjects = activeDirection === 'all'
    ? projects
    : [...projects].sort((a, b) => Number(projectMatches(b.id)) - Number(projectMatches(a.id)))
  const visibleProjects = orderedProjects.slice(0, 5)

  const scopedSummaryVersions = summaryVersions ?? versions
  const attentionVersions = scopedSummaryVersions
    .filter(v => v.state === 'open' && (v.health === 'at_risk' || v.health === 'off_track'))
    .slice(0, 2)
  const releasedList = scopedSummaryVersions.filter(v => v.state === 'released')
  const releasedVersions = releasedList.slice(0, 2)

  return (
    <aside aria-label="项目与协作上下文" className={cn(styles.colStack, styles.rightRail)}>
      <Card variant="default" className="gap-2.5 border border-border p-3.5 shadow-[var(--surface-shadow)]">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 id="dashboard-projects" className="flex items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-foreground">
            <FolderGit2 aria-hidden="true" className="size-3.5 text-muted" />
            <span>本地项目</span>
            <span className="font-mono font-normal tabular-nums text-muted">{projects.length}</span>
          </h2>
          {projects.length > 0 && (
            <Button type="button" variant="ghost" size="xs" className={cn('text-muted hover:text-foreground', styles.railTrigger)} onClick={onProjects}>
              <span>{projects.length > 5 ? `全部 (${projects.length})` : '查看全部'}</span>
              <ArrowRight aria-hidden="true" className={cn('size-3', styles.railArrow)} />
            </Button>
          )}
        </div>

        {visibleProjects.length > 0 ? (
          <ListBox aria-labelledby="dashboard-projects" selectionMode="none" className="workspace-list w-full min-w-0 bg-transparent p-0">
            {visibleProjects.map(project => {
              const linkedVersion = projectActiveVersion.get(project.id)
              const matched = projectMatches(project.id)
              const dirs = [...(projectDirs.get(project.id)?.entries() ?? [])].map(([name, count]) => ({ name, count }))
              return (
                <ListBox.Item
                  key={project.id}
                  id={project.id}
                  textValue={project.name}
                  className={cn(
                    'min-w-0 rounded-lg',
                    activeDirection !== 'all' && (matched ? styles.projMatched : styles.projDimmed),
                  )}
                  onAction={() => onProject(project.id)}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5" title={linkedVersion ? `${project.name} · ${linkedVersion}` : project.name}>
                    <span className="grid size-7 shrink-0 place-items-center rounded-md border border-border bg-[var(--surface-lane)] text-muted">
                      <FolderGit2 aria-hidden="true" className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Label className="min-w-0 truncate text-[12.5px] font-medium">{project.name}</Label>
                        <DirectionDots directions={dirs} max={3} />
                      </div>
                      {linkedVersion && (
                        <Chip size="sm" variant="soft" color="accent" className="max-w-full">
                          <Chip.Label className="truncate text-[11px]">{linkedVersion}</Chip.Label>
                        </Chip>
                      )}
                    </div>
                  </div>
                  <Description className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] tabular-nums">
                    <span>{project.directories.length} 目录</span>
                    <ChevronRight aria-hidden="true" className="size-3 opacity-70" />
                  </Description>
                </ListBox.Item>
              )
            })}
          </ListBox>
        ) : (
          <div className="rounded-lg border border-dashed border-border bg-[var(--surface-lane)] p-3 text-start">
            <p className="text-xs font-medium text-foreground">暂无本地项目</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
              导入本地 Git 目录后，可在此查看活跃仓库与业务归属。
            </p>
            <Button type="button" size="xs" variant="outline" className="mt-2.5" onClick={onPickProject ?? onProjects}>
              导入项目目录
            </Button>
          </div>
        )}
      </Card>

      <Card variant="default" className="gap-2.5 border border-border p-3.5 shadow-[var(--surface-shadow)]">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h2 id="dashboard-ai-rail" className="flex items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-foreground">
            <Bot aria-hidden="true" className="size-3.5 text-accent" />
            <span>AI 协作编排</span>
          </h2>
          {onTeamSection && (
            <div className="flex items-center gap-0.5">
              <Button type="button" size="xs" variant="ghost" className={cn('text-muted hover:text-foreground', styles.railTrigger)} onClick={() => onTeamSection('team-squads')}>
                <span>小团队</span>
                <ArrowRight aria-hidden="true" className={cn('size-3', styles.railArrow)} />
              </Button>
              <Button type="button" size="xs" variant="ghost" className={cn('text-muted hover:text-foreground', styles.railTrigger)} onClick={() => onTeamSection('team-bots')}>
                <span>Bot 机器</span>
                <ArrowRight aria-hidden="true" className={cn('size-3', styles.railArrow)} />
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button type="button" className={styles.statTile} onClick={() => onTeamSection?.('team-squads')}>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{squads.length}</span>
            <span className="text-[11px] text-muted">小团队</span>
          </button>
          <button type="button" className={styles.statTile} onClick={() => onTeamSection?.('team-bots')}>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{enabledBots.length}</span>
            <span className="text-[11px] text-muted">可用 Bot</span>
          </button>
          <button type="button" className={styles.statTile} onClick={() => onTeamSection?.('team-workflow')}>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{workflows.length}</span>
            <span className="text-[11px] text-muted">编排流</span>
          </button>
        </div>

        {displayBots.length > 0 ? (
          <ListBox aria-label="可用 Bot 列表" selectionMode="none" className="workspace-list w-full min-w-0 gap-1 bg-transparent p-0">
            {displayBots.map(bot => {
              const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : 'Codex CLI'
              return (
                <ListBox.Item
                  key={bot.id}
                  id={bot.id}
                  textValue={bot.displayName}
                  className="min-h-8 justify-between rounded-lg border border-border-subtle bg-[var(--surface-lane)] px-2.5 py-1.5"
                  onAction={() => onTeamSection?.('team-bots')}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', bot.enabled ? 'bg-success' : 'bg-muted')} />
                    <BotEngineIcon engine={bot.botEngine} className="size-3.5 shrink-0" />
                    <Label className="truncate text-xs font-medium text-foreground">{bot.displayName}</Label>
                  </span>
                  <Chip size="sm" variant="secondary" className="shrink-0">
                    <Chip.Label className="text-[11px]">{engineLabel}</Chip.Label>
                  </Chip>
                </ListBox.Item>
              )
            })}
          </ListBox>
        ) : (
          <p className="rounded-lg border border-dashed border-border bg-[var(--surface-lane)] px-3 py-2 text-[11px] text-muted">
            暂未启用协作 Bot，可进入 Bot 机器配置多引擎分工。
          </p>
        )}

        {onTeamSection && (
          <Button
            type="button"
            size={defaultWorkflow ? 'sm' : 'xs'}
            variant="outline"
            className={cn('w-full min-w-0 justify-between gap-2 text-xs text-muted hover:text-foreground', styles.railTrigger)}
            onClick={() => onTeamSection(defaultWorkflow ? 'team-workflow' : 'team-bots')}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {defaultWorkflow && <GitFork aria-hidden="true" className="size-3.5 shrink-0" />}
              <span className="truncate">{defaultWorkflow ? defaultWorkflow.name : '配置团队与协作编排流'}</span>
            </span>
            <ArrowRight aria-hidden="true" className={cn('size-3 shrink-0', styles.railArrow)} />
          </Button>
        )}
      </Card>

      <Card variant="default" className="gap-2 border border-border p-3.5 shadow-[var(--surface-shadow)]">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="text-[12.5px] font-semibold tracking-tight text-foreground">近期发布与风险摘要</h2>
          <Chip size="sm" variant="soft" color={releasedList.length > 0 ? 'success' : attentionVersions.length > 0 ? 'warning' : 'default'} className="shrink-0">
            <Chip.Label className="text-[11px]">
              {releasedList.length > 0 ? `已发布 ${releasedList.length}` : attentionVersions.length > 0 ? '需留意风险' : '运行平稳'}
            </Chip.Label>
          </Chip>
        </div>

        {attentionVersions.length === 0 && releasedVersions.length === 0 ? (
          <p className="text-[11.5px] text-muted">当前无风险预警或历史归档版本。</p>
        ) : (
          <ListBox aria-label="近期发布与风险版本" selectionMode="none" className="workspace-list w-full min-w-0 gap-0.5 bg-transparent p-0">
            {attentionVersions.map(version => {
              const healthText = VERSION_HEALTHS.find(item => item.id === version.health)?.label ?? '需关注'
              return (
                <ListBox.Item key={`risk-${version.id}`} id={`risk-${version.id}`} textValue={version.name}
                  className="min-h-8 justify-between rounded-md px-2 py-1 text-[11.5px]" onAction={() => onVersion(version.id)}>
                  <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                    <AlertTriangle aria-hidden="true" className="size-3 shrink-0 text-warning" />
                    <Label className="truncate text-[11.5px]">{version.name}</Label>
                  </span>
                  <Chip size="sm" variant="soft" color={version.health === 'off_track' ? 'danger' : 'warning'} className="shrink-0">
                    <Chip.Label className="text-[11px]">{healthText}</Chip.Label>
                  </Chip>
                </ListBox.Item>
              )
            })}
            {releasedVersions.map(version => (
              <ListBox.Item key={`rel-${version.id}`} id={`rel-${version.id}`} textValue={version.name}
                className="min-h-8 justify-between rounded-md px-2 py-1 text-[11.5px] text-muted" onAction={() => onVersion(version.id)}>
                <Label className="min-w-0 truncate text-[11.5px] text-muted">{version.name}</Label>
                <Description className="shrink-0 font-mono text-[11px] tabular-nums">{version.releaseDate || '已归档'}</Description>
              </ListBox.Item>
            ))}
          </ListBox>
        )}
      </Card>
    </aside>
  )
}
