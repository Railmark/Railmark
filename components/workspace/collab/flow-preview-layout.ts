import type { CollabStage } from '@/lib/collab/types'

export const NODE_WIDTH = 166
export const NODE_HEIGHT = 72
export const GAP_X = 32
export const GAP_Y = 60

type Stage = Pick<CollabStage, 'wave'>
type Row = { start: number, end: number, parallel: boolean }
type Edge = { from: number, to: number, direction: 'right' | 'down' | 'left' }

function layoutRows(stages: Stage[], columns: number) {
  const rows: Row[] = []
  for (let start = 0; start < stages.length;) {
    const wave = stages[start].wave
    let end = start + 1
    if (wave && wave > 0) {
      while (end < stages.length && stages[end].wave === wave) end++
    }
    const previous = rows.at(-1)
    if (end === start + 1 && previous && !previous.parallel && previous.end - previous.start < columns) {
      previous.end = end
    } else {
      rows.push({ start, end, parallel: end > start + 1 })
    }
    start = end
  }
  return rows
}

export function previewLayout(stages: Stage[], columns: number) {
  const nodes: Array<{ x: number, y: number }> = []
  const edges: Edge[] = []
  if (!stages.length) return { nodes, edges, width: 0, height: 0 }

  const limit = Number.isFinite(columns) ? Math.max(1, Math.floor(columns)) : 1
  const rows = layoutRows(stages, limit)
  const widest = Math.max(...rows.map(row => row.end - row.start))
  const pitch = NODE_WIDTH + GAP_X
  let direction: 'right' | 'left' = 'right'

  rows.forEach((row, index) => {
    const previous = rows[index - 1]
    const turn = previous && !previous.parallel && !row.parallel
    direction = turn && direction === 'right' ? 'left' : 'right'
    // A short row starts directly below the last card at the turn.
    const startX = turn ? nodes[previous.end - 1].x : (widest - (row.end - row.start)) * pitch / 2
    if (previous) {
      // Only the last sequential card and the first successor participate in a branch boundary.
      const firstSource = previous.parallel ? previous.start : previous.end - 1
      const endTarget = row.parallel ? row.end : row.start + 1
      for (let from = firstSource; from < previous.end; from++) {
        for (let to = row.start; to < endTarget; to++) edges.push({ from, to, direction: 'down' })
      }
    }

    const y = index * (NODE_HEIGHT + GAP_Y)
    for (let to = row.start; to < row.end; to++) {
      const offset = (to - row.start) * pitch
      nodes.push({ x: startX + (direction === 'right' ? offset : -offset), y })
      if (to > row.start && !row.parallel) edges.push({ from: to - 1, to, direction })
    }
  })

  return {
    nodes,
    edges,
    width: widest * pitch - GAP_X,
    height: rows.length * (NODE_HEIGHT + GAP_Y) - GAP_Y,
  }
}

export function previewViewport(layout: ReturnType<typeof previewLayout>, width: number, height: number, focus?: number) {
  const first = layout.nodes[focus ?? 0]
  if (!first || ![width, height, layout.width, layout.height].every(size => Number.isFinite(size) && size > 0)) {
    const empty = { x: 0, y: 0, zoom: 1 }
    return { initial: empty, fit: empty }
  }

  const padding = Math.min(16, width / 4, height / 4)
  const availableWidth = width - 2 * padding
  const availableHeight = height - 2 * padding
  const fitZoom = Math.min(focus == null ? 1 : 1.14, availableWidth / layout.width, availableHeight / layout.height)
  const fit = {
    x: (width - layout.width * fitZoom) / 2,
    y: (height - layout.height * fitZoom) / 2,
    zoom: fitZoom,
  }

  // Keep the first card readable unless the viewport itself is smaller than a card.
  const zoom = Math.min(Math.max(0.76, fitZoom), availableWidth / NODE_WIDTH, availableHeight / NODE_HEIGHT)
  const centeredX = (width - layout.width * zoom) / 2
  const centeredY = (height - layout.height * zoom) / 2
  const initial = {
    // A wider branch can place the first row well to the right of the layout origin.
    x: centeredX >= padding ? centeredX : padding - first.x * zoom,
    y: Math.max(padding, centeredY),
    zoom,
  }
  if (focus != null) {
    if (centeredX < padding) initial.x = Math.max(width - layout.width * zoom - padding,
      Math.min(padding, width / 2 - (first.x + NODE_WIDTH / 2) * zoom))
    if (centeredY < padding) initial.y = Math.max(height - layout.height * zoom - padding,
      Math.min(padding, height / 2 - (first.y + NODE_HEIGHT / 2) * zoom))
  }
  return { initial, fit }
}
