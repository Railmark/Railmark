'use client'
import { t } from '@/lib/i18n'
import '@xyflow/react/dist/style.css'
import { Background, Controls, MarkerType, ReactFlow, addEdge, useEdgesState, useNodesState, type Connection, type ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamWorkflow, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { useIsMobile } from '@/lib/use-mobile'
import { cn, readableError } from '@/lib/utils'
import { ErrorLine } from '@/components/ui/form-parts'
import styles from './workflow-canvas.module.scss'
import { WorkflowInspector } from './workflow-inspector'
import { computeWorkflowViewport, decorateWorkflowEdges, getFocusedWorkflowNodeIds, normalizeWorkflowNodes } from './workflow-layout'
import { WorkflowMobileList } from './workflow-mobile-list'
import { WorkflowStageNode } from './workflow-node'
import { WorkflowDeleteDialog } from './workflow-delete-dialog'
import { WorkflowToolbar } from './workflow-toolbar'
const nodeTypes = { workflowStage: WorkflowStageNode }
export function WorkflowEditor({ initialWorkflowId, draft, onDraftSaved, onBack, onDirtyChange, onDefaultSaved, onDeleted }: {
  initialWorkflowId: number
  draft?: TeamWorkflow
  onDraftSaved: (id: number) => void
  onBack: () => void
  onDirtyChange: (dirty: boolean) => void
  onDefaultSaved: (name: string) => void
  onDeleted: (message: string, tone?: 'success' | 'info') => void
}) {
  const { teams, activeTeamId, actors, workflows, saveWorkflow, setDefaultWorkflow, deleteWorkflow } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const isMobile = useIsMobile()
  const bots = actors.filter(a => a.kind === 'bot')
  const [selectedWfId, setSelectedWfId] = useState<number>(initialWorkflowId)
  const [draftCurrent, setDraftCurrent] = useState<TeamWorkflow | undefined>(draft)
  const current = draftCurrent ?? workflows.find(w => w.id === selectedWfId) ?? workflows[0]
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>(current ? normalizeWorkflowNodes(current.nodes) : [])
  const [edges, setEdges, onEdgesChange] = useEdgesState<WorkflowEdge>(current?.edges ?? [])
  const [selectedNodeId, setSelectedNodeId] = useState<string>()
  const [mobileView, setMobileView] = useState<'list' | 'canvas'>('list')
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<WorkflowNode, WorkflowEdge> | null>(null)
  const [dirty, setDirty] = useState(false)
  const [undoSnap, setUndoSnap] = useState<{ title: string, nodes: WorkflowNode[], edges: WorkflowEdge[], id: string }>()
  const [busy, setBusy] = useState(false)
  const [savedFlag, setSavedFlag] = useState(false)
  const [error, setError] = useState(''), [confirmDelete, setConfirmDelete] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null), viewportRef = useRef<HTMLDivElement>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
  }, [])
  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!current) onBack()
  }, [current, onBack])
  useEffect(() => {
    if (!current) return
    setSelectedWfId(current.id)
    setNodes(normalizeWorkflowNodes(current.nodes))
    setEdges(current.edges)
    setSelectedNodeId(undefined)
    setDirty(!!draftCurrent); setUndoSnap(undefined)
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
      if (draftCurrent) {
        const before = new Set(useTeamStore.getState().workflows.map(w => w.id))
        await saveWorkflow({ ...draftCurrent, nodes, edges })
        const saved = useTeamStore.getState().workflows.find(w => !before.has(w.id))
        if (!saved) throw new Error(t('保存失败'))
        setSelectedWfId(saved.id)
        setDraftCurrent(undefined)
        onDraftSaved(saved.id)
      } else {
        await saveWorkflow({ ...current, nodes, edges })
      }
      setDirty(false); setUndoSnap(undefined)
      setSavedFlag(true)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => setSavedFlag(false), 1800)
    })
  }
  function renameWorkflow(name: string): Promise<void> {
    if (!current) return Promise.resolve()
    if (draftCurrent) {
      setDraftCurrent({ ...draftCurrent, name })
      return Promise.resolve()
    }
    return runBusy(() => saveWorkflow({ ...current, name, nodes, edges }))
  }
  // Drafts are discarded directly; the default workflow is protected; others need a confirmation.
  function requestDelete(): void {
    if (draftCurrent) { onDirtyChange(false); onDeleted(t('已删除编排流「{0}」', current.name)) }
    else if (current.isDefault) onDeleted(t('默认编排流不能删除，请先将其他编排流设为默认'), 'info')
    else setConfirmDelete(true)
  }
  async function confirmDeleteWorkflow(): Promise<void> {
    const name = current.name
    await runBusy(() => deleteWorkflow(current.id))
    setConfirmDelete(false)
    if (useTeamStore.getState().workflows.some(w => w.id === current.id)) return
    onDirtyChange(false)
    onDeleted(t('已删除编排流「{0}」', name))
  }
  if (!current) return null
  return (
    <section aria-label={t('编排流工作台')} data-workspace-dirty={dirty} className="rm-enter flex flex-col gap-3">
      <WorkflowToolbar
        onBack={onBack}
        current={current}
        nodeCount={nodes.length}
        isAdmin={isAdmin}
        dirty={dirty}
        busy={busy}
        savedFlag={savedFlag}
        undoTitle={undoSnap?.title}
        mobileView={mobileView}
        onToggleMobileView={() => setMobileView(v => v === 'list' ? 'canvas' : 'list')}
        onRenameWorkflow={renameWorkflow}
        onSetDefault={() => runBusy(async () => {
          await setDefaultWorkflow(current.id)
          onDefaultSaved(current.name)
        })}
        onAddNode={addNode}
        onUndo={() => { if (!undoSnap) return; setNodes(undoSnap.nodes); setEdges(undoSnap.edges); setSelectedNodeId(undoSnap.id); setUndoSnap(undefined); setDirty(true) }}
        onPersist={() => void persist()}
        onDelete={requestDelete}
      />
      {confirmDelete && <WorkflowDeleteDialog name={current.name} busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void confirmDeleteWorkflow()} />}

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