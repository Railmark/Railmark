'use client'

import { Avatar } from '@heroui/react/avatar'
import { ArrowUpRight, CheckCircle2, CornerUpLeft, GitFork, Plus, TriangleAlert } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { TeamActor, TeamSquad, TeamWorkflow, WorkflowNode } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { BotCharacterAvatar } from './bot-character-avatar'
import { actorInitials } from './squad-actor-picker'
import styles from './squad-views-stage.module.scss'

export function matchNodeBot(node: WorkflowNode, actors: TeamActor[]): TeamActor | undefined {
  if (node.data.kind !== 'bot') return undefined
  if (node.data.botActorId !== undefined) {
    const exact = actors.find(actor => actor.id === node.data.botActorId && actor.kind === 'bot')
    if (exact) return exact
  }
  if (node.data.botRole) {
    return actors.find(actor => actor.kind === 'bot' && actor.botRole === node.data.botRole)
  }
  return undefined
}

export function workflowCoverage(workflow: TeamWorkflow, squad: TeamSquad, actors: TeamActor[]) {
  const indexById = new Map(workflow.nodes.map((node, index) => [node.id, index]))
  const requiredBotIds: number[] = []
  const seen = new Set<number>()
  for (const node of workflow.nodes) {
    const botId = node.data.kind === 'bot' ? node.data.botActorId : undefined
    if (botId !== undefined && !seen.has(botId) && actors.some(a => a.id === botId && a.kind === 'bot')) {
      seen.add(botId)
      requiredBotIds.push(botId)
    }
  }
  const assigned = new Set(squad.actorIds)
  const missingBotIds = requiredBotIds.filter(id => !assigned.has(id))
  return { indexById, requiredBotIds, missingBotIds, coveredCount: requiredBotIds.length - missingBotIds.length }
}

export function SquadWorkflowRail({
  squad,
  workflow,
  humans,
  actors,
  isAdmin,
  activeNodeId,
  activeBotId,
  onHoverNode,
  onSelectNode,
  onOpenWorkflow,
  onAssignActor,
}: {
  squad: TeamSquad
  workflow?: TeamWorkflow
  humans: TeamActor[]
  actors: TeamActor[]
  isAdmin: boolean
  activeNodeId?: string
  activeBotId?: number
  onHoverNode?: (nodeId?: string) => void
  onSelectNode?: (nodeId: string) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onAssignActor?: (squadId: number, botActorId: number) => void
}) {
  if (!workflow) {
    return (
      <aside className={styles.sideIsland} aria-label={t('默认编排流')}>
        <div className={styles.sideHead}>
          <span className={styles.stageTitle}>
            <GitFork size={13} aria-hidden className="shrink-0 text-muted" />
            <span>{t('未绑默认流')}</span>
          </span>
        </div>
        <p className={styles.stageEmpty}>
          {t('可在左侧底栏为该小团队指派默认编排流，用于展示节点 Bot 与签收链路。')}
        </p>
      </aside>
    )
  }

  const { indexById, requiredBotIds, missingBotIds, coveredCount } = workflowCoverage(workflow, squad, actors)

  return (
    <aside className={styles.sideIsland} aria-label={workflow.name}>
      <div className={styles.sideHead}>
        <span className={styles.stageTitle} title={workflow.name}>
          <GitFork size={13} aria-hidden className="shrink-0 text-accent-soft-foreground" />
          <span className="truncate">{workflow.name}</span>
        </span>
        <span className={styles.statusPill} data-enabled={workflow.enabled}>
          {workflow.enabled ? t('已启用') : t('已停用')}
        </span>
      </div>

      <div className={styles.sideSubRow}>
        <span className={styles.nodeMeta}>{t('{0} 个节点', workflow.nodes.length)}</span>
        <Button id={`squad-${squad.id}-workflow`} type="button" size="xs" variant="ghost"
          className={styles.canvasBtn} aria-label={workflow.name}
          onClick={event => onOpenWorkflow(workflow.id, event.currentTarget.id)}>
          <span>{t('编排画布')}</span>
          <ArrowUpRight aria-hidden className="size-3 shrink-0" />
        </Button>
      </div>

      <ol className={styles.sideList}>
        {workflow.nodes.map((node, index) => {
          const bot = matchNodeBot(node, actors)
          const step = String(index + 1).padStart(2, '0')
          const badge = node.data.triggerState || (node.data.onPassState ? `→ ${node.data.onPassState}` : '')
          const rollbackEdge = workflow.edges.find(edge => {
            if (edge.source !== node.id) return false
            const targetIdx = indexById.get(edge.target)
            return targetIdx !== undefined && targetIdx < index
          })
          const highlighted = activeNodeId === node.id || (activeBotId !== undefined && bot?.id === activeBotId)
          return (
            <li key={node.id}>
              <button
                type="button"
                className={styles.sideNode}
                data-highlighted={highlighted || undefined}
                onMouseEnter={() => onHoverNode?.(node.id)}
                onMouseLeave={() => onHoverNode?.(undefined)}
                onClick={() => onSelectNode?.(node.id)}
              >
                <div className={styles.sideNodeTop}>
                  <span className={styles.sideStep}>{step}</span>
                  {bot && (
                    <BotCharacterAvatar
                      avatar={bot.botConfig?.avatar}
                      seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                      size={16}
                      disabled={!bot.enabled}
                    />
                  )}
                  <span className={styles.nodeTitle} title={node.data.title}>{node.data.title}</span>
                  {badge && <span className={styles.nodeMeta}>{badge}</span>}
                </div>
                {node.data.kind === 'review' && (
                  <div className={styles.sideReview}>
                    <span className={styles.avatarStack} aria-hidden>
                      {humans.slice(0, 4).map(member => (
                        <Avatar key={member.id} size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className={styles.stackAva}>
                          <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
                        </Avatar>
                      ))}
                    </span>
                    <span className={styles.nodeSub}>{t('{0} 位成员可签收', humans.length)}</span>
                  </div>
                )}
                {rollbackEdge && (
                  <div className={styles.nodeRollback}>
                    <CornerUpLeft size={10} aria-hidden className="shrink-0" />
                    <span className="truncate">{String(rollbackEdge.label || t('退回'))}</span>
                  </div>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      <div className={styles.sideFoot}>
        {missingBotIds.length === 0 ? (
          <span className={styles.readyOk}>
            <CheckCircle2 size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{t('节点 Bot 已就绪 ({0}/{1})', coveredCount, requiredBotIds.length)}</span>
          </span>
        ) : (
          <>
            <span className={styles.readyWarn}>
              <TriangleAlert size={12} aria-hidden className="shrink-0" />
              <span className="truncate">{t('缺 {0} 台节点 Bot', missingBotIds.length)}</span>
            </span>
            {isAdmin && onAssignActor && (
              <Button type="button" size="xs" variant="outline" className="h-5 shrink-0 rounded-full px-2 text-[10.5px]"
                onClick={() => missingBotIds.forEach(botId => onAssignActor(squad.id, botId))}>
                <Plus aria-hidden className="size-3 shrink-0" />
                <span>{t('一键补入')}</span>
              </Button>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
