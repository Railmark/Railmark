import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamWorkflowPage } from '@/components/workspace/team/team-workflow-canvas'
import {
  autoLayoutWorkflowNodes,
  computeWorkflowViewport,
  decorateWorkflowEdges,
  getWorkflowNodeOrder,
  spliceNodeIntoWorkflow,
} from '@/components/workspace/team/workflow-layout'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { setGlobalArchetype } from '@/lib/page-archetype'

const makeNode = (id: string, kind: WorkflowNode['data']['kind'], x: number, y = 100): WorkflowNode => ({
  id,
  type: 'workflowStage',
  position: { x, y },
  data: { kind, title: id },
})

describe('Workflow E2E fixes: S-01 edge routing, splice, live readiness & P-07b draft delete confirm', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    window.localStorage.clear()
    setGlobalArchetype('island')
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('opens a saved workflow in auto layout without changing its saved coordinates or marking it dirty', async () => {
    const saved = useTeamStore.getState().workflows[0]
    const nodes = Array.from({ length: 8 }, (_, i) => makeNode(`step-${i}`, i ? 'bot' : 'trigger', i * 400))
    const edges = nodes.slice(1).map((node, i) => ({ id: `e${i}`, source: nodes[i].id, target: node.id }))
    useTeamStore.setState({ workflows: [{ ...saved, nodes, edges }] })
    await render(<div className="h-[780px] w-[1120px]"><TeamWorkflowPage /></div>)
    const fifth = () => document.querySelector<HTMLElement>('.react-flow__node[data-id="step-4"]')
    await expect.poll(() => fifth()?.style.transform).toBe('translate(32px, 256px)')
    expect(fifth()?.closest('[data-workspace-dirty]')?.getAttribute('data-workspace-dirty')).toBe('false')
    expect(useTeamStore.getState().workflows[0].nodes[4].position).toEqual({ x: 1600, y: 100 })
  })

  it('keeps forward edges solid and rollback edges dashed across multi-row auto-layout', () => {
    const baseNodes = [
      makeNode('n1', 'trigger', 24),
      makeNode('n2', 'bot', 310),
      makeNode('n3', 'bot', 596),
      makeNode('n4', 'bot', 882),
      makeNode('n5', 'review', 1168),
    ]
    const baseEdges: WorkflowEdge[] = [
      { id: 'e12', source: 'n1', target: 'n2' },
      { id: 'e23', source: 'n2', target: 'n3' },
      { id: 'e34', source: 'n3', target: 'n4' },
      { id: 'e45', source: 'n4', target: 'n5', label: '通过' },
      { id: 'e43', source: 'n4', target: 'n3', label: '打回修改' },
    ]
    const added = makeNode('n-new', 'bot', 24)
    const spliced = spliceNodeIntoWorkflow(baseNodes, baseEdges, added)
    expect(spliced.nodes).toHaveLength(6)
    expect(spliced.edges.some(e => e.source === 'n4' && e.target === 'n-new')).toBe(true)
    expect(spliced.edges.some(e => e.source === 'n-new' && e.target === 'n5')).toBe(true)

    const laidOut = autoLayoutWorkflowNodes(spliced.nodes, spliced.edges)
    const order = getWorkflowNodeOrder(laidOut, spliced.edges)
    expect(order.get('n1')).toBe(1)
    expect(order.get('n-new')).toBe(5)
    expect(order.get('n5')).toBe(6)

    const decorated = decorateWorkflowEdges(spliced.edges, laidOut)
    const passEdge = decorated.find(e => e.target === 'n5')!
    const rejectEdge = decorated.find(e => e.id === 'e43')!
    expect(passEdge.className).toBeUndefined()
    expect(passEdge.label).toBe('通过')
    expect(rejectEdge.className).toBe('wf-loop-edge')
    expect(rejectEdge.label).toBe('↩ 打回修改')

    // 8-node workflow: max 4 columns per row, and floating drawer NEVER alters canvas zoom or horizontal centering
    const eight = Array.from({ length: 8 }, (_, i) => makeNode(`s${i + 1}`, i === 0 ? 'trigger' : i === 7 ? 'review' : 'bot', 24 + i * 286))
    const eightLaid = autoLayoutWorkflowNodes(eight)
    const uniqueX = new Set(eightLaid.map(n => n.position.x))
    expect(uniqueX.size).toBe(4)
    const vpWithoutDrawer = computeWorkflowViewport(eightLaid, 1140, 740)
    const vpWithDrawer = computeWorkflowViewport(eightLaid, 1140, 740, { topLeftObstacle: { width: 284, height: 288 } })
    expect(vpWithDrawer.zoom).toBe(vpWithoutDrawer.zoom)
    expect(vpWithDrawer.x).toBe(vpWithoutDrawer.x)
    expect(vpWithDrawer.zoom).toBeGreaterThanOrEqual(0.72)
  })

  it('syncs W3-2 filmstrip readiness count live on + Bot 节点 and confirms deleting an edited draft', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await page.getByRole('button', { name: '新建编排流' }).first().click()
    const deck = page.getByRole('navigation', { name: '编排流画廊' })
    await expect.element(deck.getByText('3/3 就绪').first()).toBeVisible()

    await page.getByRole('button', { name: 'Bot 节点' }).click()
    await expect.element(deck.getByText('4/4 就绪').first()).toBeVisible()

    // Deleting an edited draft now requires confirmation dialog (P-07b)
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await page.getByRole('button', { name: '确认删除' }).click()
    await expect.element(page.getByText(/已删除编排流/)).toBeVisible()
  })

  it('keeps canvas zoom 100% unchanged when toggling W3-1 directory or opening/closing inspector', async () => {
    setGlobalArchetype('studio')
    await render(
      <div className="h-[780px] w-[1160px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    const dock = page.getByRole('toolbar', { name: '画布工具坞' })
    await expect.element(dock).toBeVisible()
    const readZoom = () => dock.element().textContent?.match(/\d+%/)?.[0]
    const readViewportZoom = () => {
      const style = document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform ?? ''
      const match = style.match(/scale\(([^)]+)\)/)
      return match ? `${Math.round(Number(match[1]) * 100)}%` : undefined
    }
    await expect.poll(() => {
      const dockZoom = readZoom()
      const canvasZoom = readViewportZoom()
      return dockZoom && canvasZoom && dockZoom === canvasZoom ? dockZoom : undefined
    }).toMatch(/^\d+%$/)
    const initialZoom = readZoom()

    await page.getByRole('button', { name: '折叠编排流目录' }).click()
    await expect.element(page.getByRole('button', { name: '展开编排流目录' })).toBeVisible()
    expect(readZoom()).toBe(initialZoom)

    await page.getByRole('button', { name: '展开编排流目录' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    expect(readZoom()).toBe(initialZoom)

    await page.getByText('编码 Bot').first().click()
    expect(document.querySelector('[aria-label="节点属性检查器"]')?.getAttribute('data-open')).toBe('true')
    expect(readZoom()).toBe(initialZoom)

    await page.getByRole('button', { name: '收起节点属性' }).click()
    expect(document.querySelector('[aria-label="节点属性检查器"]')?.getAttribute('data-open')).toBe('false')
    expect(readZoom()).toBe(initialZoom)
  })
})
