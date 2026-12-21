'use client'

import { t } from '../../../lib/i18n'
import '@xyflow/react/dist/style.css'
import { Background, Controls, MarkerType, ReactFlow, addEdge, useEdgesState, useNodesState, type Connection, type ReactFlowInstance } from '@xyflow/react'
import { GitFork, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { WorkflowEdge, WorkflowNode } from '../../../lib/cloud/types'
import { useIsMobile } from '../../../lib/use-mobile'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { EmptyPanel } from '../shared/empty-panel'
import styles from './workflow-canvas.module.scss'
import { WorkflowInspector } from './workflow-inspector'
import { computeWorkflowViewport, decorateWorkflowEdges, getFocusedWorkflowNodeIds, normalizeWorkflowNodes } from './workflow-layout'
import { WorkflowMobileList } from './workflow-mobile-list'
import { WorkflowStageNode } from './workflow-node'
import { WorkflowToolbar } from './workflow-toolbar'

const nodeTypes = { workflowStage: WorkflowStageNode }

export function TeamWorkflowPage({ initialWorkflowId }: { initialWorkflowId?: number } = {}) {
  const { teams, activeTeamId, actors, workflows, saveWorkflow, createWorkflow } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const isMobile = useIsMobile()
  const bots = actors.filter(a => a.kind === 'bot')
  const [selectedWfId, setSelectedWfId] = useState<number>(() => initialWorkflowId ?? workflows[0]?.id ?? 0)
  const current = workflows.find(w => w.id === selectedWfId) ?? workflows[0]

  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>(current ? normalizeWorkflowNodes(current.nodes) : [])
  const [edges, setEdges, onEdgesChange] = useEdgesState<WorkflowEdge>(current?.edges ?? [])
  const [selectedNodeId, setSelectedNodeId] = useState<string>()
  const [mobileView, setMobileView] = useState<'list' | 'canvas'>('list')
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<WorkflowNode, WorkflowEdge> | null>(null)
  const [dirty, setDirty] = useState(false)
  const [undoSnap, setUndoSnap] = useState<{ title: string, nodes: WorkflowNode[], edges: WorkflowEdge[], id: string }>()
  const [busy, setBusy] = useState(false)
  const [savedFlag, setSavedFlag] = useState(false)
  const [error, setError] = useState('')
  const stageRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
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
    setDirty(false); setUndoSnap(undefined)
  }, [current?.id, activeTeamId])

  const selectedNode = nodes.find(n => n.id === selectedNodeId)
  const inspectorOpen = !!selectedNode
  const focusedNodeIds = useMemo(() => (!isMobile && inspectorOpen && nodes.length > 6) ? getFocusedWorkflowNodeIds(nodes, selectedNodeId) : undefined, [isMobile, nodes, inspectorOpen, selectedNodeId])
  const decoratedEdges = useMemo(() => decorateWorkflowEdges(edges, nodes, focusedNodeIds), [edges, nodes, focusedNodeIds])

  const applyViewport = useCallback((duration: number) => {
    const el = viewportRef.current
    if (!rfInstance || !el || el.clientWidth <= 0 || el.clientHeight <= 0) return
    const next = computeWorkflowViewport(nodes, el.clientWidth, el.clientHeight, inspectorOpen ? selectedNodeId : undefined)
    void rfInstance.setViewport(next, { duration })
  }, [rfInstance, nodes, inspectorOpen, selectedNodeId])

  useEffect(() => {
    if (!rfInstance) return
    const timer = setTimeout(() => applyViewport(180), 260)
    return () => clearTimeout(timer)
  }, [rfInstance, inspectorOpen, selectedNodeId, current?.id, mobileView, applyViewport])

  useEffect(() => {
    const el = viewportRef.current
    if (!el || !rfInstance || typeof ResizeObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => applyViewport(160), 240)
    })
    observer.observe(el)
    return () => {
      if (timer) clearTimeout(timer)
      observer.disconnect()
    }
  }, [rfInstance, applyViewport])

  const closeInspector = useCallback(() => {
    const closingId = selectedNodeId
    setSelectedNodeId(undefined)
    const card = isMobile && mobileView === 'list' && closingId ? document.getElementById(`workflow-mobile-node-${closingId}`) : null
    if (card) { requestAnimationFrame(() => card.focus()); return }
    stageRef.current?.focus({ preventScroll: true })
  }, [isMobile, mobileView, selectedNodeId])

  function onConnect(connection: Connection): void {
    if (!isAdmin) return
    setEdges(eds => addEdge({ ...connection, type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } }, eds))
    setDirty(true)
  }

  function addNode(kind: 'bot' | 'review'): void {
    const firstBot = bots[0]
    const id = `node-${Date.now()}`
    const x = 24 + (nodes.length % 4) * 286
    const y = nodes[0]?.position.y ?? 110
    const next: WorkflowNode = {
      id,
      type: 'workflowStage',
      position: { x, y },
      data: kind === 'bot'
        ? {
          kind: 'bot',
          title: firstBot?.displayName ?? t('新 Bot 节点'),
          subtitle: t('待分配执行步骤'),
          botActorId: firstBot?.id,
          botEngine: firstBot?.botEngine ?? 'codex',
          botRole: firstBot?.botRole,
          onPassState: 'in_review',
        }
        : { kind: 'review', title: t('人类审阅节点'), subtitle: t('确认代码后进入下一阶段'), onPassState: 'done' },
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
    const target = nodes.find(n => n.id === id)
    if (target) setUndoSnap({ title: target.data.title, nodes, edges, id })
    setNodes(nds => nds.filter(n => n.id !== id))
    setEdges(eds => eds.filter(e => e.source !== id && e.target !== id))
    setSelectedNodeId(undefined)
    setDirty(true)
  }

  async function runBusy(task: () => Promise<void>): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  function persist(): Promise<void> {
    if (!current) return Promise.resolve()
    return runBusy(async () => {
      await saveWorkflow({ ...current, nodes, edges })
      setDirty(false); setUndoSnap(undefined)
      setSavedFlag(true)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => setSavedFlag(false), 1800)
    })
  }

  function addWorkflow(): Promise<void> {
    return runBusy(async () => {
      const created = await createWorkflow(t('自定义编排流 {0}', workflows.length + 1), t('支持拖拽节点与连线定义 Bot 流转顺序'))
      setSelectedWfId(created.id)
    })
  }

  function renameWorkflow(name: string): Promise<void> {
    if (!current) return Promise.resolve()
    return runBusy(() => saveWorkflow({ ...current, name, nodes, edges }))
  }

  if (!current) {
    return (
      <section aria-label={t('编排流工作台')} className="rm-enter py-6">
        <EmptyPanel
          variant="inline"
          surface="outline"
          icon={<GitFork className="size-4" />}
          title={t('还没有配置编排流')}
          body={isAdmin ? t('新建第一条编排流即可拖拽配置分析、编码与验收阶段。') : t('当前团队还没有启用的编排流，请联系管理员创建。')}
          action={isAdmin ? (
            <Button type="button" size="sm" disabled={busy} onClick={() => void addWorkflow()}>
              <Plus aria-hidden="true" />{t('新建编排流')}
            </Button>
          ) : undefined}
        />
      </section>
    )
  }

  return (
    <section aria-label={t('编排流工作台')} data-workspace-dirty={dirty} className="rm-enter flex flex-col gap-3">
      <WorkflowToolbar
        current={current}
        workflows={workflows}
        nodeCount={nodes.length}
        isAdmin={isAdmin}
        dirty={dirty}
        busy={busy}
        savedFlag={savedFlag}
        undoTitle={undoSnap?.title}
        mobileView={mobileView}
        onToggleMobileView={() => setMobileView(v => v === 'list' ? 'canvas' : 'list')}
        onSelectWorkflow={setSelectedWfId}
        onCreateWorkflow={() => void addWorkflow()}
        onRenameWorkflow={renameWorkflow}
        onAddNode={addNode}
        onUndo={() => { if (!undoSnap) return; setNodes(undoSnap.nodes); setEdges(undoSnap.edges); setSelectedNodeId(undoSnap.id); setUndoSnap(undefined); setDirty(true) }}
        onPersist={() => void persist()}
      />

      <ErrorLine message={error} />

      {isMobile && mobileView === 'list' && (
        <WorkflowMobileList
          nodes={nodes}
          edges={decoratedEdges}
          selectedNode={selectedNode}
          bots={bots}
          isAdmin={isAdmin}
          onSelectNode={setSelectedNodeId}
          onPatchNode={patchNode}
          onRemoveNode={removeNode}
          onCloseDialog={closeInspector}
        />
      )}

      <div
        ref={stageRef}
        tabIndex={-1}
        data-hidden={isMobile && mobileView === 'list' ? 'true' : undefined}
        className={cn(styles.canvasStage, 'outline-none')}
      >
        <div ref={viewportRef} className={styles.canvasViewport} data-inspector-open={inspectorOpen}>
          {(!isMobile || mobileView === 'canvas') && <ReactFlow
            nodes={nodes}
            edges={decoratedEdges}
            nodeTypes={nodeTypes}
            defaultViewport={{ x: 24, y: 80, zoom: 0.78 }}
            onInit={instance => {
              setRfInstance(instance)
              requestAnimationFrame(() => {
                const el = viewportRef.current
                if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return
                void instance.setViewport(computeWorkflowViewport(nodes, el.clientWidth, el.clientHeight), { duration: 0 })
              })
            }}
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
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={18} size={1.25} color="color-mix(in oklab, var(--foreground) 18%, transparent)" />
            <Controls showInteractive={false} />
          </ReactFlow>}
        </div>

        <WorkflowInspector
          node={selectedNode}
          nodes={nodes}
          edges={decoratedEdges}
          bots={bots}
          isAdmin={isAdmin}
          onPatch={patchNode}
          onRemove={removeNode}
          onSelectNode={setSelectedNodeId}
          onClose={closeInspector}
        />
      </div>
    </section>
  )
}
