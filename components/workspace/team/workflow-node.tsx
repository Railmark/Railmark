'use client'

import { t } from '@/lib/i18n'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Play, ShieldCheck } from 'lucide-react'
import { createContext, useContext } from 'react'
import { getBotSkillNames } from '@/lib/cloud/bot-templates'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { requirementStateLabel } from '@/lib/constants'
import type { TeamActor, WorkflowNode } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { OverflowTip } from '@/components/ui/tip'
import { BotCharacterAvatar } from './bot-character-avatar'
import styles from './workflow-canvas.module.scss'

export interface WorkflowNodeContextValue {
  orderById: Map<string, number>
  botById: Map<number, TeamActor>
}

export const WorkflowNodeContext = createContext<WorkflowNodeContextValue>({
  orderById: new Map(),
  botById: new Map(),
})

export function WorkflowStageNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const { orderById, botById } = useContext(WorkflowNodeContext)
  const isTrigger = data.kind === 'trigger'
  const isReview = data.kind === 'review'
  const isBot = data.kind === 'bot'
  const stageNum = orderById.get(id) ?? 1
  const bot = data.botActorId !== undefined ? botById.get(data.botActorId) : undefined
  const firstSkill = bot ? getBotSkillNames(bot.botConfig)[0] : undefined
  const engineLabel = data.botEngine ? BOT_ENGINE_LABELS[data.botEngine] : undefined
  const rawSubtitle = data.subtitle?.trim() ?? ''
  const promptFirstLine = bot?.botPrompt?.trim().split(/\r?\n/)[0]?.trim() ?? ''
  const displaySubtitle = rawSubtitle
    ? (promptFirstLine.length > rawSubtitle.length && promptFirstLine.startsWith(rawSubtitle)
      ? promptFirstLine
      : rawSubtitle.replace(/[，、：]+$/, '…'))
    : ''
  const roleLabel = isTrigger
    ? t('触发入口')
    : isReview
      ? t('人工验收')
      : data.botRole
        ? BOT_ROLE_PRESETS[data.botRole].label
        : t('Bot 阶段')

  return (
    <div className={cn(styles.nodeCard, selected && styles.nodeSelected)}>
      {!isTrigger && <Handle type="target" position={Position.Left} className={styles.handle} />}
      {!isTrigger && <Handle id="loop-target" type="target" position={Position.Bottom} className={styles.loopHandle} />}

      <span className={styles.nodeIndex} aria-hidden="true">
        #{String(stageNum).padStart(2, '0')}
      </span>

      <div className={styles.nodeHeader}>
        {isBot ? (
          <BotCharacterAvatar
            avatar={bot?.botConfig?.avatar}
            seed={{ id: bot?.id, name: bot?.displayName ?? data.title, role: data.botRole ?? bot?.botRole, slotKey: bot?.botConfig?.slotKey }}
            mode="static"
            size={32}
            disabled={bot ? !bot.enabled : false}
          />
        ) : isTrigger ? (
          <span className={styles.triggerBadge} aria-hidden="true">
            <Play className="size-3.5 fill-current" />
          </span>
        ) : (
          <span className={styles.reviewBadge} aria-hidden="true">
            <ShieldCheck className="size-4" />
          </span>
        )}

        <div className={styles.nodeTitleBlock}>
          <p className={styles.nodeTitle}>{data.title}</p>
          <p className={styles.nodeRole}>{roleLabel}</p>
        </div>
      </div>

      {displaySubtitle && (
        <OverflowTip as="p" className={styles.nodeDesc}>{displaySubtitle}</OverflowTip>
      )}

      {(engineLabel || data.onPassState || data.triggerState) && (
        <div className={styles.nodePills}>
          {engineLabel && (
            <span className={styles.nodeMetaPill}>
              <span className="truncate font-mono">{engineLabel}{firstSkill ? ` · ✦ ${firstSkill}` : ''}</span>
            </span>
          )}
          {data.triggerState && (
            <span className={styles.nodeFlowPill}>
              {t('入口 ·')} {requirementStateLabel(data.triggerState)}
            </span>
          )}
          {data.onPassState && (
            <span className={cn(styles.nodeFlowPill, isReview && styles.nodeReviewPill)}>
              {t('通过 →')} {requirementStateLabel(data.onPassState)}
            </span>
          )}
        </div>
      )}

      {!isReview && <Handle type="source" position={Position.Right} className={styles.handle} />}
      {!isTrigger && <Handle id="loop-source" type="source" position={Position.Bottom} className={styles.loopHandle} />}
    </div>
  )
}
