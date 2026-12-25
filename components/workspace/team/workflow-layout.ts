import { t } from '@/lib/i18n'
import { MarkerType, type Viewport } from '@xyflow/react'
import type { TeamActor, TeamSquad, TeamWorkflow, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'

const HORIZONTAL_STEP = 286
const MIN_HORIZONTAL_GAP = 268
const NODE_W = 236
const NODE_H = 128
const LOOP_EXTRA_H = 68
const PAD_X = 48
const ROLLBACK_LABEL_RE = /打回|退回|驳回|↩|reject|return|rework/i

export function isRollbackEdge(edge: WorkflowEdge): boolean {
  return edge.sourceHandle === 'loop-source' || (typeof edge.label === 'string' && ROLLBACK_LABEL_RE.test(edge.label))
}

function compareSpatial(a: WorkflowNode, b: WorkflowNode): number {
  if (a.data.kind === 'trigger' && b.data.kind !== 'trigger') return -1
  if (b.data.kind === 'trigger' && a.data.kind !== 'trigger') return 1
  if (Math.abs(a.position.y - b.position.y) > 90) return a.position.y - b.position.y
  return a.position.x - b.position.x
}

function getOrderedWorkflowNodes(nodes: WorkflowNode[], edges?: WorkflowEdge[]): WorkflowNode[] {
  const spatial = [...nodes].sort(compareSpatial)
  if (!edges?.length) return spatial

  const nodeById = new Map(nodes.map(n => [n.id, n]))
  const spatialIdx = new Map(spatial.map((n, i) => [n.id, i]))
  const forwardTargets = new Map<string, string[]>()
  const inDegree = new Map<string, number>(nodes.map(n => [n.id, 0]))

  for (const edge of edges) {
    if (edge.source === edge.target || isRollbackEdge(edge)) continue
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue
    const list = forwardTargets.get(edge.source) ?? []
    if (!list.includes(edge.target)) {
      list.push(edge.target)
      forwardTargets.set(edge.source, list)
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1)
    }
  }
  for (const list of forwardTargets.values()) list.sort((a, b) => (spatialIdx.get(a) ?? 0) - (spatialIdx.get(b) ?? 0))

  const ordered: WorkflowNode[] = []
  const visited = new Set<string>()
  const visit = (startId: string) => {
    const queue = [startId]
    while (queue.length) {
      const id = queue.shift()!
      if (visited.has(id)) continue
      const node = nodeById.get(id)
      if (!node) continue
      visited.add(id)
      ordered.push(node)
      for (const nextId of forwardTargets.get(id) ?? []) if (!visited.has(nextId)) queue.push(nextId)
    }
  }

  for (const n of spatial) if (n.data.kind === 'trigger') visit(n.id)
  for (const n of spatial) if (!visited.has(n.id) && (inDegree.get(n.id) ?? 0) === 0 && (forwardTargets.get(n.id)?.length ?? 0) > 0) visit(n.id)
  for (const n of spatial) if (!visited.has(n.id)) visit(n.id)
  return ordered
}

export function normalizeWorkflowNodes(nodes: WorkflowNode[]): WorkflowNode[] {
  if (nodes.length < 2) return nodes
  const ys = nodes.map(n => n.position.y)
  if (Math.max(...ys) - Math.min(...ys) > 80) return nodes

  const alignedY = Math.round(ys[0])
  const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x)
  let minDx = Infinity
  for (let i = 1; i < sorted.length; i += 1) minDx = Math.min(minDx, sorted[i].position.x - sorted[i - 1].position.x)

  const xById = new Map<string, number>()
  if (minDx < MIN_HORIZONTAL_GAP) sorted.forEach((node, idx) => xById.set(node.id, 24 + idx * HORIZONTAL_STEP))

  return nodes.map(node => {
    const nextX = xById.get(node.id) ?? node.position.x
    return nextX === node.position.x && node.position.y === alignedY ? node : { ...node, position: { x: nextX, y: alignedY } }
  })
}

export function autoLayoutWorkflowNodes(nodes: WorkflowNode[], edges?: WorkflowEdge[]): WorkflowNode[] {
  if (!nodes.length) return nodes
  const sorted = getOrderedWorkflowNodes(nodes, edges)
  const cols = sorted.length <= 3 ? sorted.length : sorted.length <= 6 ? 3 : 4
  const posById = new Map<string, { x: number, y: number }>()
  sorted.forEach((node, idx) => {
    posById.set(node.id, { x: 32 + (idx % cols) * HORIZONTAL_STEP, y: 40 + Math.floor(idx / cols) * 216 })
  })
  return nodes.map(node => ({ ...node, position: posById.get(node.id) ?? node.position }))
}

export function spliceNodeIntoWorkflow(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  nextNode: WorkflowNode,
  selectedNodeId?: string,
): { nodes: WorkflowNode[], edges: WorkflowEdge[] } {
  const ordered = getOrderedWorkflowNodes(nodes, edges)
  const selected = selectedNodeId ? ordered.find(n => n.id === selectedNodeId) : undefined
  const terminalReview = [...ordered].reverse().find(n => n.data.kind === 'review')

  let anchor: WorkflowNode | undefined
  if (selected && (nextNode.data.kind === 'review' || selected.data.kind !== 'review')) anchor = selected
  else if (nextNode.data.kind === 'bot' && terminalReview) {
    const incoming = edges.find(e => e.target === terminalReview.id && !isRollbackEdge(e))
    anchor = (incoming ? ordered.find(n => n.id === incoming.source) : undefined) ?? ordered[Math.max(0, ordered.indexOf(terminalReview) - 1)]
  } else anchor = ordered[ordered.length - 1]

  let nextEdges = edges
  if (anchor) {
    const forwardOut = edges.find(e => e.source === anchor.id && !isRollbackEdge(e))
    const ts = Date.now()
    const inEdge: WorkflowEdge = { id: `edge-${anchor.id}-${nextNode.id}-${ts}`, source: anchor.id, target: nextNode.id, type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } }
    if (forwardOut) {
      const outEdge: WorkflowEdge = { id: `edge-${nextNode.id}-${forwardOut.target}-${ts + 1}`, source: nextNode.id, target: forwardOut.target, type: 'smoothstep', label: forwardOut.label, markerEnd: { type: MarkerType.ArrowClosed } }
      nextEdges = [...edges.filter(e => e.id !== forwardOut.id), inEdge, outEdge]
    } else nextEdges = [...edges, inEdge]
  }

  const combined = [...nodes, nextNode]
  const ys = nodes.map(n => n.position.y)
  if (ys.length === 0 || Math.max(...ys) - Math.min(...ys) <= 80) {
    const rowY = ys[0] ?? 110
    const nextOrdered = getOrderedWorkflowNodes(combined, nextEdges)
    const xById = new Map(nextOrdered.map((n, idx) => [n.id, 24 + idx * HORIZONTAL_STEP]))
    return { nodes: combined.map(n => ({ ...n, position: { x: xById.get(n.id) ?? n.position.x, y: rowY } })), edges: nextEdges }
  }
  return { nodes: autoLayoutWorkflowNodes(combined, nextEdges), edges: nextEdges }
}

export function getWorkflowNodeOrder(nodes: WorkflowNode[], edges?: WorkflowEdge[]): Map<string, number> {
  const map = new Map<string, number>()
  getOrderedWorkflowNodes(nodes, edges).forEach((n, idx) => map.set(n.id, idx + 1))
  return map
}

export interface WorkflowReadiness {
  botNodeCount: number
  readyBotCount: number
  missingBotCount: number
  boundSquads: TeamSquad[]
  stageBots: TeamActor[]
}

export function getWorkflowReadiness(workflow: TeamWorkflow, actors: TeamActor[], squads: TeamSquad[]): WorkflowReadiness {
  const botById = new Map(actors.filter(a => a.kind === 'bot').map(a => [a.id, a]))
  const botNodes = workflow.nodes.filter(n => n.data.kind === 'bot')
  const stageBots: TeamActor[] = []
  const seen = new Set<number>()
  let readyBotCount = 0
  for (const node of botNodes) {
    const actor = node.data.botActorId !== undefined ? botById.get(node.data.botActorId) : undefined
    if (actor && actor.enabled) {
      readyBotCount += 1
      if (!seen.has(actor.id)) { seen.add(actor.id); stageBots.push(actor) }
    }
  }
  return {
    botNodeCount: botNodes.length,
    readyBotCount,
    missingBotCount: Math.max(0, botNodes.length - readyBotCount),
    boundSquads: squads.filter(s => s.defaultWorkflowId === workflow.id),
    stageBots,
  }
}

export interface WorkflowViewportOptions {
  topLeftObstacle?: { width: number, height: number }
}

export function computeWorkflowViewport(
  nodes: WorkflowNode[],
  viewportW: number,
  viewportH: number,
  options?: WorkflowViewportOptions,
): Viewport {
  const padTop = 56
  const padBottom = 76
  if (!nodes.length || viewportW <= 0 || viewportH <= 0) return { x: PAD_X, y: padTop + 24, zoom: 0.78 }

  const availW = Math.max(NODE_W, viewportW - PAD_X * 2)
  const availH = Math.max(NODE_H, viewportH - padTop - padBottom)
  const minX = Math.min(...nodes.map(n => n.position.x))
  const maxX = Math.max(...nodes.map(n => n.position.x)) + NODE_W
  const minY = Math.min(...nodes.map(n => n.position.y))
  const maxY = Math.max(...nodes.map(n => n.position.y)) + NODE_H + LOOP_EXTRA_H
  const graphW = Math.max(NODE_W, maxX - minX)
  const graphH = Math.max(NODE_H, maxY - minY)
  const rawZoom = Math.min(availW / graphW, availH / graphH)
  const zoom = rawZoom < 0.72 ? 0.75 : Math.min(1, rawZoom)
  const scaledW = graphW * zoom
  const scaledH = graphH * zoom
  const x = scaledW <= availW ? Math.round(PAD_X + (availW - scaledW) / 2 - minX * zoom) : Math.round(PAD_X - minX * zoom)
  let y = scaledH <= availH ? Math.round(padTop + (availH - scaledH) / 2 - minY * zoom) : Math.round(padTop + 16 - minY * zoom)

  const obs = options?.topLeftObstacle
  if (obs) {
    const intersectsObstacle = nodes.some(n => (x + n.position.x * zoom) < obs.width && (y + n.position.y * zoom) < obs.height)
    if (intersectsObstacle) {
      const neededY = Math.round(obs.height + 16 - minY * zoom)
      const maxSafeY = Math.round(viewportH - padBottom - maxY * zoom)
      if (neededY <= maxSafeY) y = Math.max(y, neededY)
    }
  }
  return { x, y, zoom }
}

export function panNodeIntoViewIfOccluded(
  node: WorkflowNode,
  vp: Viewport,
  viewportW: number,
  inspectorWidth = 332,
): Viewport | null {
  const rightEdge = vp.x + (node.position.x + NODE_W) * vp.zoom
  const safeRight = viewportW - inspectorWidth
  if (rightEdge <= safeRight) return null
  const nextX = Math.round(safeRight - 20 - (node.position.x + NODE_W) * vp.zoom)
  return { x: nextX, y: vp.y, zoom: vp.zoom }
}

export function decorateWorkflowEdges(
  edges: WorkflowEdge[],
  nodes: WorkflowNode[],
  visibleNodeIds?: ReadonlySet<string>,
): WorkflowEdge[] {
  const posById = new Map(nodes.map(n => [n.id, n.position]))
  const orderById = getWorkflowNodeOrder(nodes, edges)
  return edges.map(edge => {
    const src = posById.get(edge.source)
    const tgt = posById.get(edge.target)
    const srcOrder = orderById.get(edge.source)
    const tgtOrder = orderById.get(edge.target)
    const isBackward = isRollbackEdge(edge) || (srcOrder !== undefined && tgtOrder !== undefined && srcOrder > tgtOrder)
    const isRowWrap = !isBackward && !!src && !!tgt && tgt.y > src.y + 80
    const strokeColor = isBackward ? 'var(--wf-edge-loop-stroke)' : 'var(--wf-edge-stroke)'
    const showLabel = !visibleNodeIds || (visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target))
    const rawLabel = edge.label === 'PASS' ? t('通过') : edge.label
    const label = showLabel ? (rawLabel && isBackward && !String(rawLabel).startsWith('↩') ? `↩ ${String(rawLabel)}` : rawLabel) : undefined

    return {
      ...edge,
      type: 'smoothstep',
      className: isBackward ? 'wf-loop-edge' : undefined,
      sourceHandle: isBackward ? 'loop-source' : undefined,
      targetHandle: isBackward ? 'loop-target' : undefined,
      label,
      markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15, color: strokeColor },
      style: isBackward ? { stroke: strokeColor, strokeWidth: 1.75, strokeDasharray: '5 4' } : { stroke: strokeColor, strokeWidth: 1.75 },
      ...(label ? { labelShowBg: true, labelBgPadding: [8, 3] as [number, number], labelBgBorderRadius: 9999 } : {}),
      ...(isBackward ? { pathOptions: { offset: 48, borderRadius: 16 } } : isRowWrap ? { pathOptions: { offset: 30, borderRadius: 16 } } : {}),
    }
  })
}
