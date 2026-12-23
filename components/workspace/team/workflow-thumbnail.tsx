'use client'

import { t } from '@/lib/i18n'
import { useId } from 'react'
import type { TeamWorkflow, WorkflowNode } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { normalizeWorkflowNodes } from './workflow-layout'
import type { CSSProperties } from 'react'

const NODE_W = 228
const NODE_H = 112
const PAD = 28
const LOOP_DROP = 64

const KIND_COLOR: Record<WorkflowNode['data']['kind'], string> = {
  trigger: 'var(--muted)',
  bot: 'var(--accent)',
  review: 'var(--success)',
}

function clipTitle(title: string): string {
  return title.length > 11 ? title.slice(0, 10) + '…' : title
}

export function WorkflowThumbnail({ workflow }: { workflow: TeamWorkflow }) {
  const markerId = 'wf-thumb-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const nodes = normalizeWorkflowNodes(workflow.nodes)
  const edgeVars = {
    '--wf-edge-stroke': 'oklch(54% 0.015 264)',
    '--wf-edge-loop-stroke': 'oklch(56% 0.14 48)',
  } as CSSProperties
  const frame = 'relative block h-36 w-full overflow-hidden border-b border-border/70 bg-background'

  if (nodes.length === 0) {
    return (
      <span aria-hidden="true" data-workflow-thumbnail="empty" className={cn(frame, 'flex items-center justify-center text-xs text-muted', !workflow.enabled && 'opacity-50 grayscale')}>
        {t('暂无节点')}
      </span>
    )
  }

  const byId = new Map(nodes.map(n => [n.id, n]))
  const edges = workflow.edges.filter(e => byId.has(e.source) && byId.has(e.target))
  const isLoop = (source: string, target: string) => byId.get(source)!.position.x > byId.get(target)!.position.x + 20
  const hasLoop = edges.some(e => isLoop(e.source, e.target))
  const minX = Math.min(...nodes.map(n => n.position.x)) - PAD
  const minY = Math.min(...nodes.map(n => n.position.y)) - PAD
  const maxX = Math.max(...nodes.map(n => n.position.x)) + NODE_W + PAD
  const maxY = Math.max(...nodes.map(n => n.position.y)) + NODE_H + PAD + (hasLoop ? LOOP_DROP : 0)

  return (
    <span aria-hidden="true" data-workflow-thumbnail={workflow.enabled ? 'graph' : 'disabled'} style={edgeVars} className={cn(frame, !workflow.enabled && 'opacity-50 grayscale')}>
      <svg viewBox={minX + ' ' + minY + ' ' + (maxX - minX) + ' ' + (maxY - minY)} preserveAspectRatio="xMidYMid meet"
        className="pointer-events-none absolute inset-0 size-full" focusable="false">
        <defs>
          <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
          </marker>
          <marker id={markerId + '-loop'} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--wf-edge-loop-stroke)" />
          </marker>
        </defs>
        {edges.map(edge => {
          const src = byId.get(edge.source)!.position
          const tgt = byId.get(edge.target)!.position
          if (isLoop(edge.source, edge.target)) {
            const x1 = src.x + NODE_W / 2
            const y1 = src.y + NODE_H
            const x2 = tgt.x + NODE_W / 2
            const y2 = tgt.y + NODE_H
            const bottom = Math.max(y1, y2) + LOOP_DROP
            return <path key={edge.id} d={'M ' + x1 + ' ' + y1 + ' C ' + x1 + ' ' + bottom + ', ' + x2 + ' ' + bottom + ', ' + x2 + ' ' + y2}
              fill="none" stroke="var(--wf-edge-loop-stroke)" strokeWidth={4} strokeDasharray="12 9" markerEnd={'url(#' + markerId + '-loop)'} />
          }
          const x1 = src.x + NODE_W
          const y1 = src.y + NODE_H / 2
          const x2 = tgt.x
          const y2 = tgt.y + NODE_H / 2
          const dx = Math.max(24, Math.abs(x2 - x1) / 2)
          return <path key={edge.id} d={'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2}
            fill="none" stroke="var(--wf-edge-stroke)" strokeWidth={4} markerEnd={'url(#' + markerId + ')'} />
        })}
        {nodes.map(node => {
          const { x, y } = node.position
          return (
            <g key={node.id}>
              <rect x={x} y={y} width={NODE_W} height={NODE_H} rx={18}
                fill="var(--surface)" stroke="color-mix(in oklab, var(--border) 82%, var(--foreground) 18%)" strokeWidth={2.5} />
              <rect x={x + 16} y={y + 22} width={26} height={26} rx={13} fill={KIND_COLOR[node.data.kind]} opacity={0.85} />
              <text x={x + 54} y={y + 42} fontSize={24} fontWeight={600} fill="var(--foreground)">{clipTitle(node.data.title)}</text>
              {node.data.subtitle && (
                <text x={x + 16} y={y + 84} fontSize={19} fill="var(--muted)">{clipTitle(node.data.subtitle)}</text>
              )}
            </g>
          )
        })}
      </svg>
    </span>
  )
}
