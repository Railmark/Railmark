'use client'

import { Chip } from '@heroui/react/chip'
import { Description } from '@heroui/react/description'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { ArrowRight, Bot, FolderGit2, GitFork } from 'lucide-react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import type { TeamView } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import styles from './dashboard.module.scss'

interface DashboardContextRailProps {
  projects: Project[]
  versions: Version[]
  requirements: Requirement[]
  onProjects: () => void
  onProject: (id: number) => void
  onPickProject?: () => void
  onTeamSection?: (section: TeamView) => void
}

export function DashboardContextRail({
  projects, versions, requirements, onProjects, onProject, onPickProject, onTeamSection,
}: DashboardContextRailProps) {
  const { squads, actors, workflows } = useTeamStore()
  const bots = actors.filter(actor => actor.kind === 'bot')
  const enabledBots = bots.filter(bot => bot.enabled)
  const displayBots = (enabledBots.length > 0 ? enabledBots : bots).slice(0, 4)
  const defaultWorkflow = workflows[0]

  const openVersionById = new Map(versions.filter(v => v.state === 'open').map(v => [v.id, v.name] as const))
  const projectActiveVersion = new Map<number, string>()
  for (const item of topLevelRequirements(requirements)) {
    const versionName = openVersionById.get(item.versionId)
    if (!versionName) continue
    for (const delivery of item.projects) {
      if (!projectActiveVersion.has(delivery.projectId)) {
        projectActiveVersion.set(delivery.projectId, versionName)
      }
    }
  }

  return (
    <aside aria-label="项目与协作上下文" className={styles.contextRail}>
      <section aria-labelledby="dashboard-projects" className="@container grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 id="dashboard-projects" className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-foreground">
            <FolderGit2 aria-hidden="true" className="size-3.5 text-muted" />
            <span>本地项目</span>
            <span className="font-normal tabular-nums text-muted">{projects.length}</span>
          </h2>
          {projects.length > 0 && (
            <Button type="button" variant="ghost" size="xs" className={cn('text-muted hover:text-foreground', styles.railTrigger)} onClick={onProjects}>
              <span>查看全部</span>
              <ArrowRight aria-hidden="true" className={cn('size-3', styles.railArrow)} />
            </Button>
          )}
        </div>

        {projects.length > 0 ? (
          <ListBox aria-labelledby="dashboard-projects" selectionMode="none" className="workspace-list w-full min-w-0 bg-transparent p-0">
            {projects.slice(0, 5).map(project => {
              const linkedVersion = projectActiveVersion.get(project.id)
              return (
                <ListBox.Item key={project.id} id={project.id} textValue={project.name} className="min-w-0" onAction={() => onProject(project.id)}>
                  <div className="min-w-0 flex-1" title={linkedVersion ? `${project.name} · ${linkedVersion}` : project.name}>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Label className="min-w-0 shrink-0 max-w-[55%] truncate font-medium @min-[18rem]:max-w-none">{project.name}</Label>
                      {linkedVersion && (
                        <Chip size="sm" variant="soft" className="min-w-0 max-w-[7.5rem] shrink @min-[18rem]:max-w-[11rem] @min-[22rem]:max-w-[14rem] @min-[28rem]:max-w-[18rem]">
                          <Chip.Label className="truncate text-[10.5px]">{linkedVersion}</Chip.Label>
                        </Chip>
                      )}
                    </div>
                  </div>
                  <Description className="shrink-0 whitespace-nowrap text-xs tabular-nums">
                    {project.directories.length} 个目录
                  </Description>
                </ListBox.Item>
              )
            })}
          </ListBox>
        ) : (
          <div className={styles.railEmptyBox}>
            <p className="text-xs font-medium text-foreground">暂无本地项目</p>
            <p className="mt-0.5 text-xs text-muted">
              {versions.length === 0
                ? '导入本地 Git 目录后，将在此展示活跃仓库与关联版本。'
                : '导入目录后，即可在新建需求时直接关联。'}
            </p>
            {versions.length > 0 && (
              <Button type="button" size="xs" variant="outline" className="mt-2.5" onClick={onPickProject ?? onProjects}>
                去项目库导入
              </Button>
            )}
          </div>
        )}
      </section>

      {(bots.length > 0 || workflows.length > 0) && (
        <section aria-labelledby="dashboard-ai-rail" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2.5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 id="dashboard-ai-rail" className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-foreground">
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

            <p className="text-xs tabular-nums text-muted">
              {squads.length} 个小团队<span aria-hidden="true" className="mx-1 opacity-60">·</span>{enabledBots.length} 个可用 Bot<span aria-hidden="true" className="mx-1 opacity-60">·</span>{workflows.length} 条编排流
            </p>

            {displayBots.length > 0 && (
              <ul role="list" className="grid gap-1">
                {displayBots.map(bot => {
                  const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : 'Codex CLI'
                  return (
                    <li key={bot.id} className={styles.railBotRow}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', bot.enabled ? 'bg-success' : 'bg-muted')} />
                        <BotEngineIcon engine={bot.botEngine} className="size-3.5 shrink-0" />
                        <span className="truncate text-xs font-medium text-foreground">{bot.displayName}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-muted">{engineLabel}</span>
                    </li>
                  )
                })}
              </ul>
            )}

            {defaultWorkflow && onTeamSection && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={cn('mt-0.5 w-full min-w-0 max-w-full justify-between gap-2 text-xs text-muted hover:text-foreground', styles.railTrigger)}
                onClick={() => onTeamSection('team-workflow')}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <GitFork aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">{defaultWorkflow.name}</span>
                </span>
                <ArrowRight aria-hidden="true" className={cn('size-3 shrink-0', styles.railArrow)} />
              </Button>
            )}
          </section>
      )}
    </aside>
  )
}
