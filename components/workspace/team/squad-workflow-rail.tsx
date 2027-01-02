'use client'

import { ArrowUpRight, CheckCircle2, CornerUpLeft, GitFork, Plus, TriangleAlert } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow, WorkflowNode } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { OptionSelect } from '@/components/ui/option-select'
import { BotCharacterAvatar } from './bot-character-avatar'
import { actorInitials } from './squad-actor-picker'
import styles from './squad-views-stage.module.scss'

export function matchNodeBot(node: WorkflowNode, actors: TeamActor[]): TeamActor | undefined {
  if (node.data.kind !== 'bot') return undefined
  if (node.data.botActorId !== undefined) {
    const exact = actors.find(actor => actor.id === node.data.botActorId && actor.kind === 'bot')
    if (exact) return exact
  }
  return node.data.botRole ? actors.find(actor => actor.kind === 'bot' && actor.botRole === node.data.botRole) : undefined
}

export function workflowCoverage(workflow: TeamWorkflow, squad: TeamSquad, actors: TeamActor[]) {
  const indexById = new Map(workflow.nodes.map((node, index) => [node.id, index]))
  const requiredBotIds: number[] = []
  const seen = new Set<number>()
  for (const node of workflow.nodes) {
    const botId = node.data.kind === 'bot' ? node.data.botActorId : undefined
    if (botId !== undefined && !seen.has(botId) && actors.some(a => a.id === botId && a.kind === 'bot')) {
      seen.add(botId); requiredBotIds.push(botId)
    }
  }
  const assigned = new Set(squad.actorIds)
  const missingBotIds = requiredBotIds.filter(id => !assigned.has(id))
  return { indexById, requiredBotIds, missingBotIds, coveredCount: requiredBotIds.length - missingBotIds.length }
}

interface MeasuredArc { key: string; source: string; target: string; d: string }

export function SquadWorkflowRail({
  squad, workflow, workflows = [], humans, actors, isAdmin,
  activeNodeId, activeBotId, onHoverNode, onSelectNode, onOpenWorkflow, onSwitchWorkflow, onAssignActor,
}: {
  squad: TeamSquad
  workflow?: TeamWorkflow
  workflows?: TeamWorkflow[]
  humans: TeamActor[]
  actors: TeamActor[]
  isAdmin: boolean
  activeNodeId?: string
  activeBotId?: number
  onHoverNode?: (nodeId?: string) => void
  onSelectNode?: (nodeId: string) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onSwitchWorkflow?: (squad: TeamSquad, workflowId?: number) => void
  onAssignActor?: (squadId: number, botActorId: number) => void
}) {
  const arrowId = useId()
  const canvasRef = useRef<HTMLDivElement>(null)
  const nodeEls = useRef<Map<string, HTMLButtonElement>>(new Map())
  const [svgBox, setSvgBox] = useState<{ w: number; h: number; arcs: MeasuredArc[] }>({ w: 0, h: 0, arcs: [] })

  const coverage = useMemo(() => (workflow ? workflowCoverage(workflow, squad, actors) : null), [workflow, squad, actors])
  const rollbackEdges = useMemo(() => {
    if (!workflow || !coverage) return []
    return workflow.edges.filter(edge => {
      const srcIdx = coverage.indexById.get(edge.source)
      const tgtIdx = coverage.indexById.get(edge.target)
      return srcIdx !== undefined && tgtIdx !== undefined && tgtIdx < srcIdx
    })
  }, [workflow, coverage])

  const activeSourceIds = useMemo(() => {
    const ids = new Set<string>()
    if (!workflow) return ids
    if (activeNodeId) ids.add(activeNodeId)
    if (activeBotId !== undefined) {
      for (const node of workflow.nodes) if (matchNodeBot(node, actors)?.id === activeBotId) ids.add(node.id)
    }
    return ids
  }, [workflow, activeNodeId, activeBotId, actors])

  const activeLoopTargetIds = useMemo(() => {
    const targets = new Set<string>()
    for (const edge of rollbackEdges) if (activeSourceIds.has(edge.source)) targets.add(edge.target)
    return targets
  }, [rollbackEdges, activeSourceIds])

  useLayoutEffect(() => {
    const container = canvasRef.current
    if (!container || !rollbackEdges.length) { setSvgBox({ w: 0, h: 0, arcs: [] }); return }
    const measure = () => {
      const box = container.getBoundingClientRect()
      if (box.width <= 0 || box.height <= 0) return
      const arcs: MeasuredArc[] = []
      rollbackEdges.forEach((edge, idx) => {
        const srcEl = nodeEls.current.get(edge.source)
        const tgtEl = nodeEls.current.get(edge.target)
        if (!srcEl || !tgtEl) return
        const sr = srcEl.getBoundingClientRect()
        const tr = tgtEl.getBoundingClientRect()
        const x1 = sr.right - box.left
        const y1 = sr.top + sr.height / 2 - box.top
        const x2 = tr.right - box.left + 3
        const y2 = tr.top + tr.height / 2 - box.top
        const laneX = Math.min(box.width - 4, Math.max(x1, x2) + 18 + (idx % 3) * 6)
        const radius = Math.min(8, (y1 - y2) / 2)
        arcs.push({
          key: `${edge.source}->${edge.target}`, source: edge.source, target: edge.target,
          d: `M ${x1} ${y1} H ${laneX - radius} Q ${laneX} ${y1} ${laneX} ${y1 - radius} V ${y2 + radius} Q ${laneX} ${y2} ${laneX - radius} ${y2} H ${x2}`,
        })
      })
      setSvgBox({ w: box.width, h: box.height, arcs })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    nodeEls.current.forEach(node => observer.observe(node))
    return () => observer.disconnect()
  }, [rollbackEdges, workflow?.id, workflow?.nodes.length])

  const workflowOptions = [{ value: '__none__', label: t('未绑默认流') }, ...workflows.map(wf => ({ value: String(wf.id), label: wf.name }))]
  const trayHeader = (
    <div className={styles.wfTrayHead}>
      {isAdmin && onSwitchWorkflow && workflows.length > 0 ? (
        <OptionSelect aria-label={t('切换默认流')} className={styles.wfSelect} options={workflowOptions}
          value={squad.defaultWorkflowId ? String(squad.defaultWorkflowId) : '__none__'}
          onChange={val => onSwitchWorkflow(squad, val === '__none__' ? undefined : Number(val))} />
      ) : (
        <OverflowTip className={styles.stageTitle} text={workflow?.name ?? t('未绑默认流')}>
          <GitFork size={12.5} aria-hidden className="shrink-0 text-accent-soft-foreground" />
          <span className="truncate">{workflow?.name ?? t('未绑默认流')}</span>
        </OverflowTip>
      )}
      {workflow && (
        <Button id={`squad-${squad.id}-workflow`} type="button" size="xs" variant="ghost"
          className={styles.canvasBtn} aria-label={workflow.name}
          onClick={event => onOpenWorkflow(workflow.id, event.currentTarget.id)}>
          <span>{t('编排画布')}</span>
          <ArrowUpRight aria-hidden className="size-3 shrink-0" />
        </Button>
      )}
    </div>
  )

  if (!workflow || !coverage) {
    return (
      <aside className={styles.wfTray} aria-label={t('默认编排流')}>
        {trayHeader}
        <div className={styles.wfMiniCanvas}>
          <p className={styles.stageEmpty}>{t('为该小团队指派默认编排流后，可在此预览节点 Bot 与人工签收链路。')}</p>
        </div>
      </aside>
    )
  }

  const { indexById, requiredBotIds, missingBotIds, coveredCount } = coverage
  const hasLoop = rollbackEdges.length > 0

  return (
    <aside className={styles.wfTray} aria-label={workflow.name}>
      {trayHeader}
      <div className={styles.wfMiniCanvas} data-has-loop={hasLoop || undefined}>
        <div ref={canvasRef} className={styles.wfCanvasInner} data-has-loop={hasLoop || undefined}>
          {workflow.nodes.length > 1 && <span className={styles.trunkLine} aria-hidden="true" />}
          <ol className={styles.sideList}>
            {workflow.nodes.map((node, index) => {
              const bot = matchNodeBot(node, actors)
              const step = String(index + 1).padStart(2, '0')
              const badge = node.data.triggerState || (node.data.onPassState ? `→ ${node.data.onPassState}` : '')
              const rollbackEdge = rollbackEdges.find(edge => edge.source === node.id)
              const targetIdx = rollbackEdge ? indexById.get(rollbackEdge.target) : undefined
              const targetStep = targetIdx !== undefined ? String(targetIdx + 1).padStart(2, '0') : ''
              return (
                <li key={node.id} className={styles.sideListItem}>
                  <button
                    ref={el => { if (el) nodeEls.current.set(node.id, el); else nodeEls.current.delete(node.id) }}
                    type="button" className={styles.sideNode}
                    data-highlighted={activeSourceIds.has(node.id) || undefined}
                    data-loop-target={activeLoopTargetIds.has(node.id) || undefined}
                    onMouseEnter={() => onHoverNode?.(node.id)} onMouseLeave={() => onHoverNode?.(undefined)}
                    onClick={() => onSelectNode?.(node.id)}
                  >
                    <div className={styles.sideNodeTop}>
                      <span className={styles.sideStep}>{step}</span>
                      {bot ? (
                        <BotCharacterAvatar avatar={bot.botConfig?.avatar}
                          seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                          size={16} disabled={!bot.enabled} />
                      ) : <span className={styles.kindDot} data-kind={node.data.kind} aria-hidden="true" />}
                      <OverflowTip className={styles.nodeTitle}>{node.data.title}</OverflowTip>
                      {badge && <span className={styles.nodeMeta}>{badge}</span>}
                    </div>
                    {node.data.kind === 'review' && (
                      <div className={styles.sideReview}>
                        <span className={styles.avatarStack} aria-hidden>
                          {humans.slice(0, 4).map(m => (
                            <span key={m.id} className={styles.stackAva} data-bound={Boolean(m.userId) || undefined}>{actorInitials(m.displayName)}</span>
                          ))}
                        </span>
                        <span className={styles.nodeSub}>
                          {humans.length > 4 ? t('等 {0} 位成员可签收', humans.length) : t('{0} 位成员可签收', humans.length)}
                        </span>
                      </div>
                    )}
                    {rollbackEdge && (
                      <div className={styles.nodeRollback}>
                        <CornerUpLeft size={10} aria-hidden className="shrink-0" />
                        <span>↺ #{targetStep} · {String(rollbackEdge.label || t('退回修订'))}</span>
                      </div>
                    )}
                  </button>
                </li>
              )
            })}
          </ol>

          {svgBox.arcs.length > 0 && (
            <svg className={styles.loopSvg} width={svgBox.w} height={svgBox.h} viewBox={`0 0 ${svgBox.w} ${svgBox.h}`} aria-hidden="true">
              <defs>
                <marker id={arrowId} markerUnits="userSpaceOnUse" viewBox="0 0 9 9" refX="8" refY="4.5" markerWidth="9" markerHeight="9" orient="auto">
                  <path d="M 1 1 L 8 4.5 L 1 8" stroke="var(--warning)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </marker>
              </defs>
              {svgBox.arcs.map(arc => (
                <path key={arc.key} d={arc.d} fill="none" stroke="transparent" strokeWidth={10} pointerEvents="stroke"
                  onMouseEnter={() => onHoverNode?.(arc.source)} onMouseLeave={() => onHoverNode?.(undefined)} />
              ))}
              {svgBox.arcs.map(arc => (
                <path key={arc.key} d={arc.d} data-rollback-edge={arc.key}
                  data-active={activeSourceIds.has(arc.source) || undefined}
                  className={styles.loopArc} markerEnd={`url(#${arrowId})`} />
              ))}
            </svg>
          )}
        </div>
      </div>

      <div className={styles.wfTrayFoot}>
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
              <Button type="button" size="xs" variant="outline" className="h-5 shrink-0 whitespace-nowrap rounded-full px-2 text-[10.5px]"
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
