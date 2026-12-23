'use client'

import { ArrowUpRight, CheckCircle2, CornerUpLeft, GitFork, Plus, TriangleAlert } from 'lucide-react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { BotCharacterAvatar } from './bot-character-avatar'
import { matchNodeBot, workflowCoverage } from './squad-workflow-rail'
import styles from './squad-views-stage.module.scss'

export function SquadStageView({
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
      <aside className={styles.dotStage} aria-label={t('默认编排流')}>
        <div className={styles.stageHead}>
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
    <aside className={styles.dotStage} aria-label={workflow.name}>
      <div className={styles.stageHead}>
        <div className={styles.stageTitleGroup}>
          <span className={styles.stageTitle} title={workflow.name}>
            <GitFork size={13} aria-hidden className="shrink-0 text-accent-soft-foreground" />
            <span className="truncate">{workflow.name}</span>
          </span>
          <span className={styles.statusPill} data-enabled={workflow.enabled}>
            {workflow.enabled ? t('已启用') : t('已停用')}
          </span>
          {missingBotIds.length === 0 ? (
            <span className={styles.readyOk}>
              <CheckCircle2 size={12} aria-hidden className="shrink-0" />
              <span>{t('节点 Bot 已就绪 ({0}/{1})', coveredCount, requiredBotIds.length)}</span>
            </span>
          ) : (
            <span className={styles.readyWarn}>
              <TriangleAlert size={12} aria-hidden className="shrink-0" />
              <span>{t('缺 {0} 台节点 Bot', missingBotIds.length)}</span>
              {isAdmin && onAssignActor && (
                <Button type="button" size="xs" variant="outline" className="h-5 rounded-full px-2 text-[10.5px]"
                  onClick={() => missingBotIds.forEach(botId => onAssignActor(squad.id, botId))}>
                  <Plus aria-hidden className="size-3 shrink-0" />
                  <span>{t('一键补入')}</span>
                </Button>
              )}
            </span>
          )}
        </div>

        <Button id={`squad-${squad.id}-workflow`} type="button" size="xs" variant="ghost"
          className={styles.canvasBtn} aria-label={workflow.name}
          onClick={event => onOpenWorkflow(workflow.id, event.currentTarget.id)}>
          <span>{t('编排画布')}</span>
          <ArrowUpRight aria-hidden className="size-3 shrink-0" />
        </Button>
      </div>

      <div className={styles.nodeGrid}>
        {workflow.nodes.map((node, index) => {
          const bot = matchNodeBot(node, actors)
          const step = String(index + 1).padStart(2, '0')
          const transition = node.data.triggerState || (node.data.onPassState ? `→ ${node.data.onPassState}` : '')
          const rollbackEdge = workflow.edges.find(edge => {
            if (edge.source !== node.id) return false
            const targetIdx = indexById.get(edge.target)
            return targetIdx !== undefined && targetIdx < index
          })
          const highlighted = activeNodeId === node.id || (activeBotId !== undefined && bot?.id === activeBotId)
          return (
            <button
              key={node.id}
              type="button"
              className={styles.nodeChip}
              data-highlighted={highlighted || undefined}
              onMouseEnter={() => onHoverNode?.(node.id)}
              onMouseLeave={() => onHoverNode?.(undefined)}
              onClick={() => onSelectNode?.(node.id)}
            >
              <div className={styles.nodeTop}>
                <span className={styles.nodeMeta}>
                  #{step}{transition ? ` ${transition}` : ''}
                </span>
                {bot && (
                  <BotCharacterAvatar
                    avatar={bot.botConfig?.avatar}
                    seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                    size={16}
                    disabled={!bot.enabled}
                  />
                )}
              </div>
              <div className={styles.nodeTitle} title={node.data.title}>{node.data.title}</div>
              {rollbackEdge ? (
                <div className={styles.nodeRollback}>
                  <CornerUpLeft size={10} aria-hidden className="shrink-0" />
                  <span className="truncate">{String(rollbackEdge.label || t('退回'))}</span>
                </div>
              ) : node.data.kind === 'review' ? (
                <div className={styles.nodeSub}>{t('{0} 位成员可签收', humans.length)}</div>
              ) : null}
            </button>
          )
        })}
      </div>
    </aside>
  )
}
