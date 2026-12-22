'use client'

import { t } from '@/lib/i18n'
import { Avatar } from '@heroui/react/avatar'
import { Chip } from '@heroui/react/chip'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Play, ShieldCheck } from 'lucide-react'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { requirementStateLabel } from '@/lib/constants'
import type { WorkflowNode } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { BotEngineAvatar } from './bot-engine-avatar'
import styles from './workflow-canvas.module.scss'

export function WorkflowStageNode({ data, selected }: NodeProps<WorkflowNode>) {
  const isTrigger = data.kind === 'trigger'
  const isReview = data.kind === 'review'
  const isBot = data.kind === 'bot'
  const Icon = isTrigger ? Play : ShieldCheck

  return (
    <div className={cn(styles.nodeCard, selected && styles.nodeSelected)}>
      {!isTrigger && <Handle type="target" position={Position.Left} className={styles.handle} />}
      {!isTrigger && <Handle id="loop-target" type="target" position={Position.Bottom} className={styles.loopHandle} />}
      <div className="flex w-full items-start gap-2.5">
        {isBot ? (
          <BotEngineAvatar engine={data.botEngine} />
        ) : (
          <Avatar size="sm" variant="soft" color={isReview ? 'success' : 'default'}>
            <Avatar.Fallback><Icon aria-hidden="true" className="size-3.5" /></Avatar.Fallback>
          </Avatar>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-xs font-semibold">{data.title}</p>
          {data.subtitle && <p className="line-clamp-2 overflow-hidden text-ellipsis text-[11.5px] leading-[1.4] text-muted" title={data.subtitle}>{data.subtitle}</p>}
          {(data.botEngine || data.onPassState || data.triggerState) && (
            <div className="flex flex-nowrap items-center gap-1 overflow-hidden pt-0.5">
              {data.botEngine && (
                <Chip size="sm" variant="secondary" className="min-w-0">
                  <Chip.Label className="truncate font-mono text-[10px]">{BOT_ENGINE_LABELS[data.botEngine]}</Chip.Label>
                </Chip>
              )}
              {data.triggerState && (
                <Chip size="sm" variant="secondary" className="shrink-0">
                  <Chip.Label className="text-[10px] font-medium">{t('入口 ·')} {requirementStateLabel(data.triggerState)}</Chip.Label>
                </Chip>
              )}
              {data.onPassState && (
                <Chip size="sm" variant="soft" color="accent" className="shrink-0">
                  <Chip.Label className="text-[10px] font-medium">{t('通过 →')} {requirementStateLabel(data.onPassState)}</Chip.Label>
                </Chip>
              )}
            </div>
          )}
        </div>
      </div>
      {!isReview && <Handle type="source" position={Position.Right} className={styles.handle} />}
      {!isTrigger && <Handle id="loop-source" type="source" position={Position.Bottom} className={styles.loopHandle} />}
    </div>
  )
}
