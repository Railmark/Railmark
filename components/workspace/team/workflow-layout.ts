import { t } from '../../../lib/i18n'
import { MarkerType, type Viewport } from '@xyflow/react'
import type { WorkflowEdge, WorkflowNode } from '../../../lib/cloud/types'

const HORIZONTAL_STEP = 286
const MIN_HORIZONTAL_GAP = 268
const NODE_W = 228
const NODE_H = 108
const LOOP_EXTRA_H = 68
const PAD_X = 28

export function normalizeWorkflowNodes(nodes: WorkflowNode[]): WorkflowNode[] {
  if (nodes.length < 2) return nodes
  const ys = nodes.map(n => n.position.y)
  const singleRow = Math.max(...ys) - Math.min(...ys) <= 80
  if (!singleRow) return nodes

  const alignedY = Math.round(ys[0])
  const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x)
  let minDx = Infinity
  for (let i = 1; i < sorted.length; i += 1) {
    minDx = Math.min(minDx, sorted[i].position.x - sorted[i - 1].position.x)
  }

  const xById = new Map<string, number>()
  if (minDx < MIN_HORIZONTAL_GAP) {
    sorted.forEach((node, index) => {
      xById.set(node.id, 24 + index * HORIZONTAL_STEP)
    })
  }

  return nodes.map(node => {
    const nextX = xById.get(node.id) ?? node.position.x
    if (nextX === node.position.x && node.position.y === alignedY) return node
    return { ...node, position: { x: nextX, y: alignedY } }
  })
}

function selectFocusNodes(nodes: WorkflowNode[], selectedNodeId?: string): WorkflowNode[] {
  const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x)
  if (!selectedNodeId) return sorted
  const idx = Math.max(0, sorted.findIndex(n => n.id === selectedNodeId))
  const count = Math.min(3, sorted.length)
  const start = Math.max(0, Math.min(idx - 1, sorted.length - count))
  return sorted.slice(start, start + count)
}

export function getFocusedWorkflowNodeIds(nodes: WorkflowNode[], selectedNodeId?: string): Set<string> {
  return new Set(selectFocusNodes(nodes, selectedNodeId).map(n => n.id))
}

export function computeWorkflowViewport(
  nodes: WorkflowNode[],
  viewportW: number,
  viewportH: number,
  selectedNodeId?: string,
): Viewport {
  if (!nodes.length || viewportW <= 0 || viewportH <= 0) return { x: 24, y: 80, zoom: 0.78 }

  const focus = nodes.length > 6 ? selectFocusNodes(nodes, selectedNodeId) : [...nodes].sort((a, b) => a.position.x - b.position.x)
  if (selectedNodeId && nodes.length > 6) {
    const minX = Math.min(...focus.map(n => n.position.x))
    const maxX = Math.max(...focus.map(n => n.position.x)) + NODE_W
    const minY = Math.min(...focus.map(n => n.position.y))
    const focusW = Math.max(NODE_W, maxX - minX)
    const focusH = NODE_H + LOOP_EXTRA_H
    const zoom = Math.min(0.92, Math.max(0.76, (viewportW - PAD_X * 2) / focusW))
    const x = Math.max(PAD_X - minX * zoom, Math.round((viewportW - focusW * zoom) / 2 - minX * zoom))
    const y = Math.round((viewportH - focusH * zoom) / 2 - minY * zoom)
    return { x, y, zoom }
  }

  const minX = Math.min(...focus.map(n => n.position.x))
  const maxX = Math.max(...focus.map(n => n.position.x)) + NODE_W
  const minY = Math.min(...focus.map(n => n.position.y))
  const maxY = Math.max(...focus.map(n => n.position.y)) + NODE_H + LOOP_EXTRA_H
  const graphW = Math.max(NODE_W, maxX - minX)
  const graphH = Math.max(NODE_H, maxY - minY)
  const zoom = Math.min(1, Math.max(0.76, Math.min((viewportW - PAD_X * 2) / graphW, (viewportH - 72) / graphH)))
  const x = Math.round((viewportW - graphW * zoom) / 2 - minX * zoom)
  const y = Math.round((viewportH - graphH * zoom) / 2 - minY * zoom)
  return { x, y, zoom }
}

export function decorateWorkflowEdges(
  edges: WorkflowEdge[],
  nodes: WorkflowNode[],
  visibleNodeIds?: ReadonlySet<string>,
): WorkflowEdge[] {
  const posById = new Map(nodes.map(n => [n.id, n.position]))
  return edges.map(edge => {
    const src = posById.get(edge.source)
    const tgt = posById.get(edge.target)
    const isBackward = !!src && !!tgt && src.x > tgt.x + 20
    const strokeColor = isBackward ? 'var(--wf-edge-loop-stroke)' : 'var(--wf-edge-stroke)'
    const showLabel = !visibleNodeIds || (visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target))
    const rawLabel = edge.label === 'PASS' ? t('通过') : edge.label
    const label = showLabel ? rawLabel : undefined

    const next: WorkflowEdge = {
      ...edge,
      label,
      markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15, color: strokeColor },
      style: isBackward
        ? { stroke: strokeColor, strokeWidth: 1.75, strokeDasharray: '5 4' }
        : { stroke: strokeColor, strokeWidth: 1.75 },
      ...(label
        ? {
          labelShowBg: true,
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
        }
        : {}),
      ...(isBackward
        ? {
          className: 'wf-loop-edge',
          type: 'smoothstep',
          sourceHandle: 'loop-source',
          targetHandle: 'loop-target',
          pathOptions: { offset: 52, borderRadius: 14 },
        }
        : {}),
    }
    return next
  })
}
