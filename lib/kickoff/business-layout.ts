import type { BusinessEdge, BusinessGraph } from './business'

type Point = { x: number; y: number }
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

// Prefer a long continuous path. On narrow canvases that path reads down the
// right side with short alternatives to its left. On desktop it folds at four.
function cells({ nodes, edges }: BusinessGraph, narrow: boolean) {
  const children = (id: string) => edges.filter(e => e.source === id && e.kind !== 'return').map(e => e.target)
  const loops = (id: string) => edges.some(e => e.source === id && e.kind === 'return')
  function longest(id: string): string[] {
    const paths = children(id).map(longest)
    const weight = (path: string[]) => path.length + (loops(path.at(-1)!) ? 0.5 : 0)
    return [id, ...(paths.sort((a, b) => weight(b) - weight(a))[0] || [])]
  }

  const trunk = longest(nodes.find(n => n.kind === 'start')!.id)
  const slots = new Map<string, Point>()
  const columns = narrow ? 2 : 4
  trunk.forEach((id, i) => {
    const row = Math.floor(i / columns)
    if (narrow) slots.set(id, { x: 1, y: i })
    else if (loops(id) && i % columns && children(trunk[i - 1]).length > 1)
      slots.set(id, { x: slots.get(trunk[i - 1])!.x, y: row + 1 })
    else slots.set(id, { x: row % 2 ? columns - 1 - i % columns : i % columns, y: row })
  })

  // Iterate newly placed alternatives too. Shared downstream nodes are placed once.
  for (const [from, cell] of slots) {
    for (const id of children(from)) {
      if (slots.has(id)) continue
      const free = Array.from({ length: columns * nodes.length }, (_, i) => ({
        x: i % columns, y: Math.floor(i / columns),
      })).filter(p => ![...slots.values()].some(q => q.x === p.x && q.y === p.y))
      const score = (p: Point) => distance(p, cell) + (p.y < cell.y ? 4 : 0) + (p.x === cell.x ? 0 : 0.1)
      slots.set(id, free.sort((a, b) => score(a) - score(b))[0])
    }
  }
  const xOffset = Math.min(...[...slots.values()].map(p => p.x))
  for (const p of slots.values()) p.x -= xOffset
  return slots
}

// Route through the open gutters between cards. Each card and each intersection
// is one point on a half-step grid. Penalize turns and sharing an existing line.
function routing(slots: Map<string, Point>, step: Point) {
  const width = Math.max(...[...slots.values()].map(p => p.x)) * 2 + 3
  const height = Math.max(...[...slots.values()].map(p => p.y)) * 2 + 3
  const index = (p: Point) => (p.y * 2 + 1) * width + p.x * 2 + 1
  const cards = new Set([...slots.values()].map(index))
  const routes = new Set<string>()
  const segment = (a: number, b: number) => Math.min(a, b) + ':' + Math.max(a, b)

  return (edge: BusinessEdge) => {
    const start = index(slots.get(edge.source)!)
    const end = index(slots.get(edge.target)!)
    const queue = [{ cost: 0, point: start, direction: 0, path: [start] }]
    const visited = new Set<number>()
    while (queue.length) {
      const { cost, point, direction, path } = queue.sort((a, b) => b.cost - a.cost).pop()!
      if (point === end) {
        path.slice(1).forEach((p, i) => routes.add(segment(path[i], p)))
        return path
          .filter((p, i) => !i || i === path.length - 1 || p - path[i - 1] !== path[i + 1] - p)
          .map(p => ({ x: (p % width - 1) * step.x / 2, y: (Math.floor(p / width) - 1) * step.y / 2 }))
      }
      const key = point * 2 + Number(Math.abs(direction) === 1)
      if (visited.has(key)) continue
      visited.add(key)
      for (const delta of [1, -1, width, -width]) {
        const next = point + delta
        if (next < 0 || next >= width * height || (cards.has(next) && next !== end)) continue
        if (Math.abs(delta) === 1 && Math.abs(point % width - next % width) !== 1) continue
        const turn = direction && direction !== delta ? 50 : 0
        const used = routes.has(segment(point, next)) ? 500 : 0
        const length = Math.abs(delta) === 1 ? step.x : step.y
        queue.push({ cost: cost + length / 2 + turn + used, point: next, direction: delta, path: [...path, next] })
      }
    }
    throw Error('No route between diagram nodes')
  }
}

function toward(p: Point, target: Point, dx: number, dy = dx) {
  return { x: p.x + Math.sign(target.x - p.x) * dx, y: p.y + Math.sign(target.y - p.y) * dy }
}
const xy = (p: Point) => p.x + ',' + p.y

function line(points: Point[], card: Point, edge: BusinessEdge) {
  const end = points.length - 1
  points[0] = toward(points[0], points[1], card.x / 2 + 3, card.y / 2 + 3)
  points[end] = toward(points[end], points[end - 1], card.x / 2 + 4, card.y / 2 + 4)
  let path = 'M' + xy(points[0])
  let label = { x: 0, y: 0, length: 0, text: '', shortened: false }
  for (let i = 1; i <= end; i++) {
    const a = points[i - 1], b = points[i]
    const length = distance(a, b)
    if (length > label.length) {
      // Keep vertical links readable. The inspector shows the complete branch label.
      const room = a.x === b.x ? (card.x < 170 ? 34 : 54) : length - 12
      const suffix = edge.inferred ? '?' : ''
      const glyphs = Array.from(edge.label)
      const budget = Math.max(1, Math.floor(room / 12) - suffix.length)
      const shortened = glyphs.length > budget
      const text = !shortened ? edge.label + suffix
        : edge.kind === 'return' ? '↩' + suffix
        : glyphs.slice(0, Math.max(1, budget - 1)).join('') + '…'
      label = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length, text, shortened }
    }
    if (i === end) path += ' L' + xy(b)
    else {
      const c = points[i + 1]
      const r = Math.min(10, length / 2, distance(b, c) / 2)
      path += ' L' + xy(toward(b, a, r)) + ' Q' + xy(b) + ' ' + xy(toward(b, c, r))
    }
  }
  return { path, label, edge }
}

export function businessLayout(graph: BusinessGraph, narrow: boolean) {
  const slots = cells(graph, narrow)
  const card = narrow ? { x: 154, y: 66 } : { x: 188, y: 76 }
  const step = narrow ? { x: 198, y: 110 } : { x: 260, y: 150 }
  const positions = new Map([...slots].map(([id, p]) => [
    id, { x: p.x * step.x - card.x / 2, y: p.y * step.y - card.y / 2 },
  ]))
  const router = routing(slots, step)
  const links = [...graph.edges].sort((a, b) => Number(a.kind === 'return') - Number(b.kind === 'return'))
  const points = links.map(router)
  const xs = [...positions.values()].map(p => p.x)
  const ys = [...positions.values()].map(p => p.y)
  const all = points.flat()
  const left = Math.min(...xs, ...all.map(p => p.x - 8))
  const top = Math.min(...ys, ...all.map(p => p.y - 8))
  const width = Math.max(Math.max(...xs) + card.x, ...all.map(p => p.x + 8)) - left
  const height = Math.max(Math.max(...ys) + card.y, ...all.map(p => p.y + 8)) - top
  return { card, positions, left, top, width, height, lines: points.map((path, i) => line(path, card, links[i])) }
}

export type BusinessLine = ReturnType<typeof businessLayout>['lines'][number]
