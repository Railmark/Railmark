import { expect, it } from 'vitest'
import {
  GAP_X, GAP_Y, NODE_HEIGHT, NODE_WIDTH, previewLayout, previewViewport,
} from '@/components/workspace/collab/flow-preview-layout'

const dx = NODE_WIDTH + GAP_X
const dy = NODE_HEIGHT + GAP_Y
const stages = (count: number) => Array.from({ length: count }, () => ({}))

it('空画布和单节点画布只占用实际内容尺寸', () => {
  expect(previewLayout([], 3)).toEqual({ nodes: [], edges: [], width: 0, height: 0 })
  expect(previewLayout([{}], 3)).toEqual({
    nodes: [{ x: 0, y: 0 }], edges: [], width: NODE_WIDTH, height: NODE_HEIGHT,
  })
})

it('三列逐行折返，最后一行从上一行末节点正下方开始', () => {
  const { nodes, edges, width, height } = previewLayout(stages(8), 3)
  expect(nodes.map(({ x, y }) => [x / dx, y / dy])).toEqual([
    [0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1], [0, 2], [1, 2],
  ])
  expect(edges.map(edge => edge.direction)).toEqual(['right', 'right', 'down', 'left', 'left', 'down', 'right'])
  expect(edges.map(({ from, to }) => [from, to])).toEqual([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7]])
  expect(width).toBe(3 * dx - GAP_X)
  expect(height).toBe(3 * dy - GAP_Y)
  expect(previewLayout(stages(4), 3).nodes[3]).toEqual({ x: 2 * dx, y: dy })
})

it('双列折返，单列和无效列数均向下排列', () => {
  expect(previewLayout(stages(5), 2).nodes.map(node => node.x)).toEqual([0, dx, dx, 0, 0])
  for (const columns of [1, 0, -1, NaN]) {
    const { nodes, edges } = previewLayout(stages(3), columns)
    expect(nodes).toEqual([{ x: 0, y: 0 }, { x: 0, y: dy }, { x: 0, y: 2 * dy }])
    expect(edges.map(edge => edge.direction)).toEqual(['down', 'down'])
  }
})

it('并列节点单独占一行，前序末节点分流，所有分支汇入下一段首节点', () => {
  const { nodes, edges, width } = previewLayout([
    {}, {}, {}, {}, { wave: 1 }, { wave: 1 }, { wave: 1 }, { wave: 1 }, {}, {}, {}, {},
  ], 3)
  expect(width).toBe(4 * dx - GAP_X)
  expect(nodes.map(node => node.y / dy)).toEqual([0, 0, 0, 1, 2, 2, 2, 2, 3, 3, 3, 4])
  expect(nodes.slice(4, 8).map(node => node.x)).toEqual([0, dx, 2 * dx, 3 * dx])
  expect(nodes[3].x).toBe(nodes[2].x)
  expect(nodes[11].x).toBe(nodes[10].x)
  expect(edges.filter(edge => edge.direction === 'down').map(({ from, to }) => [from, to])).toEqual([
    [2, 3], [3, 4], [3, 5], [3, 6], [3, 7], [4, 8], [5, 8], [6, 8], [7, 8], [10, 11],
  ])
  expect(edges.filter(edge => edge.direction !== 'down').map(({ from, to }) => [from, to])).toEqual([
    [0, 1], [1, 2], [8, 9], [9, 10],
  ])
})

it('相邻并列组之间逐一连接，单列也保留整组宽度', () => {
  const { nodes, edges } = previewLayout([{ wave: 1 }, { wave: 1 }, { wave: 2 }, { wave: 2 }], 1)
  expect(nodes).toEqual([{ x: 0, y: 0 }, { x: dx, y: 0 }, { x: 0, y: dy }, { x: dx, y: dy }])
  expect(edges).toEqual([
    { from: 0, to: 2, direction: 'down' }, { from: 0, to: 3, direction: 'down' },
    { from: 1, to: 2, direction: 'down' }, { from: 1, to: 3, direction: 'down' },
  ])
})

it('非正数和不连续的 wave 按普通序列排列', () => {
  const { nodes, edges } = previewLayout([{ wave: 0 }, { wave: 0 }, { wave: 1 }, {}, { wave: 1 }], 3)
  expect(nodes.map(node => node.x)).toEqual([0, dx, 2 * dx, 2 * dx, dx])
  expect(edges.map(edge => edge.direction)).toEqual(['right', 'right', 'down', 'left'])
})

it('宽分支超出窄屏时，初始视口完整显示前两张卡片，适配视口居中显示全图', () => {
  const layout = previewLayout([{}, {}, ...Array.from({ length: 6 }, () => ({ wave: 1 }))], 2)
  const { initial, fit } = previewViewport(layout, 320, 316)
  expect(initial.zoom).toBe(0.76)
  expect(initial.x + layout.nodes[0].x * initial.zoom).toBeCloseTo(16)
  expect(initial.x + (layout.nodes[1].x + NODE_WIDTH) * initial.zoom).toBeLessThanOrEqual(320 - 16)
  expect(fit.zoom).toBeCloseTo((320 - 32) / layout.width)
  expect(fit.x).toBeCloseTo(16)
  expect(fit.y).toBeCloseTo((316 - layout.height * fit.zoom) / 2)
})

it('长流程从顶部开始，短流程以原尺寸居中', () => {
  const long = previewViewport(previewLayout(stages(24), 3), 600, 310)
  expect(long.initial).toEqual({ x: (600 - (3 * dx - GAP_X) * 0.76) / 2, y: 16, zoom: 0.76 })
  expect(long.fit.y).toBeCloseTo(16)
  const short = previewViewport(previewLayout([{}], 1), 320, 316)
  expect(short.initial).toEqual({ x: (320 - NODE_WIDTH) / 2, y: (316 - NODE_HEIGHT) / 2, zoom: 1 })
  expect(short.fit).toEqual(short.initial)
})

it('运行中的长流程优先显示当前并行节点，缩放适配仍能查看全图', () => {
  const layout = previewLayout([...stages(12), ...Array.from({ length: 6 }, () => ({ wave: 1 }))], 3)
  const { initial, fit } = previewViewport(layout, 320, 300, 17)
  const target = layout.nodes[17]
  // Clamp the last node to the lower right so earlier context stays visible.
  expect(initial.x + (target.x + NODE_WIDTH) * initial.zoom).toBeCloseTo(320 - 16)
  expect(initial.y + (target.y + NODE_HEIGHT) * initial.zoom).toBeCloseTo(300 - 16)
  const first = previewViewport(layout, 320, 300, 0)
  expect(first.initial.y).toBeCloseTo(16)
  expect(fit.zoom * layout.width).toBeLessThanOrEqual(320)
  expect(fit.zoom * layout.height).toBeLessThanOrEqual(300)
})

it('空布局或无效尺寸返回默认视口，极小视口仍容纳首节点', () => {
  const layout = previewLayout(stages(4), 2)
  const empty = { x: 0, y: 0, zoom: 1 }
  expect(previewViewport(previewLayout([], 2), 320, 316)).toEqual({ initial: empty, fit: empty })
  for (const width of [0, -1, NaN, Infinity]) {
    expect(previewViewport(layout, width, 316)).toEqual({ initial: empty, fit: empty })
  }
  const { initial, fit } = previewViewport(layout, 32, 48)
  expect(initial.zoom).toBeGreaterThan(0)
  expect(initial.x + NODE_WIDTH * initial.zoom).toBeLessThanOrEqual(32)
  expect(initial.y + NODE_HEIGHT * initial.zoom).toBeLessThanOrEqual(48)
  expect(fit.zoom).toBeGreaterThan(0)
})
