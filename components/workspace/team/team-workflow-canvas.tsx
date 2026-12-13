'use client'

import '@xyflow/react/dist/style.css'
import { Chip } from '@heroui/react/chip'
import { Background, Controls, MarkerType, ReactFlow, addEdge, useEdgesState, useNodesState, type Connection, type ReactFlowInstance } from '@xyflow/react'
import { Bot, Check, GitFork, Plus, Save, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { WorkflowEdge, WorkflowNode } from '../../../lib/cloud/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { OptionSelect } from '../../ui/option-select'
import { Spinner } from '../../ui/spinner'
import { EmptyPanel } from '../shared/empty-panel'
import styles from './workflow-canvas.module.scss'
import { WorkflowInspector } from './workflow-inspector'
import { decorateWorkflowEdges, normalizeWorkflowNodes } from './workflow-layout'
import { WorkflowStageNode } from './workflow-node'

const nodeTypes = { workflowStage: WorkflowStageNode }

export function TeamWorkflowPage() {
  const { teams, activeTeamId, actors, workflows, saveWorkflow, createWorkflow } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const bots = actors.filter(a => a.kind === 'bot')
  const [selectedWfId, setSelectedWfId] = useState<number>(() => workflows[0]?.id ?? 0)
  const current = workflows.find(w => w.id === selectedWfId) ?? workflows[0]

  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>(current ? normalizeWorkflowNodes(current.nodes) : [])
  const [edges, setEdges, onEdgesChange] = useEdgesState<WorkflowEdge>(current?.edges ?? [])
  const [selectedNodeId, setSelectedNodeId] = useState<string>()
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<WorkflowNode, WorkflowEdge> | null>(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savedFlag, setSavedFlag] = useState(false)
  const [error, setError] = useState('')
  const stageRef = useRef<HTMLDivElement>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
  }, [])

  useEffect(() => {
    if (!current) return
    setSelectedWfId(current.id)
    setNodes(normalizeWorkflowNodes(current.nodes))
    setEdges(current.edges)
    setSelectedNodeId(undefined)
    setDirty(false)
  }, [current?.id, activeTeamId])

  const selectedNode = nodes.find(n => n.id === selectedNodeId)
  const inspectorOpen = !!selectedNode
  const decoratedEdges = useMemo(() => decorateWorkflowEdges(edges, nodes), [edges, nodes])

  useEffect(() => {
    if (!rfInstance) return
    const timer = setTimeout(() => {
      void rfInstance.fitView({ padding: 0.16, duration: 180 })
    }, 230)
    return () => clearTimeout(timer)
  }, [inspectorOpen, rfInstance])

  const closeInspector = useCallback(() => {
    setSelectedNodeId(undefined)
    stageRef.current?.focus({ preventScroll: true })
  }, [])

  function onConnect(connection: Connection): void {
    if (!isAdmin) return
    setEdges(eds => addEdge({ ...connection, type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } }, eds))
    setDirty(true)
  }

  function addNode(kind: 'bot' | 'review'): void {
    const firstBot = bots[0]
    const id = `node-${Date.now()}`
    const x = 24 + (nodes.length % 4) * 320
    const y = 90 + Math.floor(nodes.length / 4) * 150
    const next: WorkflowNode = {
      id,
      type: 'workflowStage',
      position: { x, y },
      data: kind === 'bot'
        ? {
          kind: 'bot',
          title: firstBot?.displayName ?? '新 Bot 节点',
          subtitle: '待分配执行步骤',
          botActorId: firstBot?.id,
          botEngine: firstBot?.botEngine ?? 'codex',
          botRole: firstBot?.botRole,
          onPassState: 'in_review',
        }
        : { kind: 'review', title: '人类审阅节点', subtitle: '确认代码后进入下一阶段', onPassState: 'done' },
    }
    setNodes(nds => [...nds, next])
    setSelectedNodeId(id)
    setDirty(true)
  }

  function patchNode(id: string, patch: Partial<WorkflowNode['data']>): void {
    setNodes(nds => nds.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))
    setDirty(true)
  }

  function removeNode(id: string): void {
    setNodes(nds => nds.filter(n => n.id !== id))
    setEdges(eds => eds.filter(e => e.source !== id && e.target !== id))
    setSelectedNodeId(undefined)
    setDirty(true)
  }

  async function persist(): Promise<void> {
    if (!current || busy) return
    setBusy(true)
    setError('')
    try {
      await saveWorkflow({ ...current, nodes, edges })
      setDirty(false)
      setSavedFlag(true)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => setSavedFlag(false), 1800)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  async function addWorkflow(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const created = await createWorkflow(`自定义编排流 ${workflows.length + 1}`, '支持拖拽节点与连线定义 Bot 流转顺序')
      setSelectedWfId(created.id)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  if (!current) {
    return (
      <section aria-label="编排流工作台" className="rm-enter py-6">
        <EmptyPanel
          variant="inline"
          surface="outline"
          icon={<GitFork className="size-4" />}
          title="还没有配置编排流"
          body={isAdmin ? '新建第一条编排流即可拖拽配置分析、编码与验收阶段。' : '当前团队还没有启用的编排流，请联系管理员创建。'}
          action={isAdmin ? (
            <Button type="button" size="sm" disabled={busy} onClick={() => void addWorkflow()}>
              <Plus aria-hidden="true" />新建编排流
            </Button>
          ) : undefined}
        />
      </section>
    )
  }

  return (
    <section aria-label="编排流工作台" className="rm-enter flex flex-col gap-3">
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <OptionSelect
            aria-label="选择编排流"
            className="w-64 sm:w-72"
            value={String(current.id)}
            options={workflows.map(w => ({ value: String(w.id), label: w.name }))}
            onChange={v => setSelectedWfId(Number(v))}
          />
          {isAdmin && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void addWorkflow()}>
              <Plus aria-hidden="true" />新建流
            </Button>
          )}
          {dirty && (
            <Chip size="sm" variant="soft" color="warning">
              <Chip.Label>未保存改动</Chip.Label>
            </Chip>
          )}
        </div>

        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={() => addNode('bot')}>
              <Bot aria-hidden="true" />+ Bot 节点
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => addNode('review')}>
              <ShieldCheck aria-hidden="true" />+ 审阅节点
            </Button>
            <Button type="button" size="sm" className="min-w-26" disabled={busy || !dirty} onClick={() => void persist()}>
              {busy ? <Spinner /> : savedFlag ? <Check aria-hidden="true" /> : <Save aria-hidden="true" />}
              {savedFlag ? '已保存' : '保存编排'}
            </Button>
          </div>
        ) : (
          <Chip size="sm" variant="secondary">
            <Chip.Label>只读预览（点节点可查看说明）</Chip.Label>
          </Chip>
        )}
      </header>

      <ErrorLine message={error} />

      <div ref={stageRef} tabIndex={-1} className={`${styles.canvasStage} outline-none`}>
        <div className={styles.canvasViewport} data-inspector-open={inspectorOpen}>
          <ReactFlow
            nodes={nodes}
            edges={decoratedEdges}
            nodeTypes={nodeTypes}
            onInit={setRfInstance}
            onNodesChange={isAdmin ? onNodesChange : undefined}
            onEdgesChange={isAdmin ? onEdgesChange : undefined}
            onBeforeDelete={async ({ nodes: delNodes, edges: delEdges }) => {
              if (!isAdmin) return false
              return { nodes: delNodes.filter(n => n.data.kind !== 'trigger'), edges: delEdges }
            }}
            onNodeDragStop={() => { if (isAdmin) setDirty(true) }}
            onNodesDelete={deleted => {
              if (!isAdmin) return
              if (deleted.some(n => n.id === selectedNodeId)) setSelectedNodeId(undefined)
              setDirty(true)
            }}
            onEdgesDelete={() => { if (isAdmin) setDirty(true) }}
            onConnect={onConnect}
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            onPaneClick={() => setSelectedNodeId(undefined)}
            nodesDraggable={isAdmin}
            nodesConnectable={isAdmin}
            elementsSelectable
            fitView
            fitViewOptions={{ padding: 0.16 }}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={16} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        <WorkflowInspector
          node={selectedNode}
          bots={bots}
          isAdmin={isAdmin}
          onPatch={patchNode}
          onRemove={removeNode}
          onClose={closeInspector}
        />
      </div>
    </section>
  )
}
