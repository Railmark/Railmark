import type { WorkflowEdge, WorkflowNode } from '../../../lib/cloud/types'

const HORIZONTAL_STEP = 320
const MIN_HORIZONTAL_GAP = 290

export function normalizeWorkflowNodes(nodes: WorkflowNode[]): WorkflowNode[] {
  if (nodes.length < 2) return nodes
  const ys = nodes.map(n => n.position.y)
  if (Math.max(...ys) - Math.min(...ys) > 80) return nodes

  const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x)
  let minDx = Infinity
  for (let i = 1; i < sorted.length; i += 1) {
    minDx = Math.min(minDx, sorted[i].position.x - sorted[i - 1].position.x)
  }
  if (minDx >= MIN_HORIZONTAL_GAP) return nodes

  const xById = new Map<string, number>()
  sorted.forEach((node, index) => {
    xById.set(node.id, 24 + index * HORIZONTAL_STEP)
  })
  return nodes.map(node => {
    const nextX = xById.get(node.id)
    return nextX === undefined ? node : { ...node, position: { ...node.position, x: nextX } }
  })
}

export function decorateWorkflowEdges(edges: WorkflowEdge[], nodes: WorkflowNode[]): WorkflowEdge[] {
  const posById = new Map(nodes.map(n => [n.id, n.position]))
  return edges.map(edge => {
    const src = posById.get(edge.source)
    const tgt = posById.get(edge.target)
    const isBackward = !!src && !!tgt && src.x > tgt.x + 20
    const next: WorkflowEdge = {
      ...edge,
      ...(edge.label
        ? {
          labelShowBg: true,
          labelBgPadding: [8, 4] as [number, number],
          labelBgBorderRadius: 6,
        }
        : {}),
      ...(isBackward
        ? {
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
