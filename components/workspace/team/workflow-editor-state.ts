'use client'

import { t } from '@/lib/i18n'
import { MarkerType, addEdge, useEdgesState, useNodesState, type Connection, type ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor, TeamWorkflow, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { readableError } from '@/lib/utils'
import {
  autoLayoutWorkflowNodes,
  computeWorkflowViewport,
  decorateWorkflowEdges,
  getWorkflowNodeOrder,
  normalizeWorkflowNodes,
  panNodeIntoViewIfOccluded,
  spliceNodeIntoWorkflow,
} from './workflow-layout'

export function useWorkflowEditorState({
  initialWorkflowId,
  draft,
  isAdmin,
  isMobile,
  bots,
  archetype,
  dirOpen,
  deckOpen,
  onDraftSaved,
  onDirtyChange,
  onDefaultSaved,
  onDeleted,
}: {
  initialWorkflowId: number
  draft?: TeamWorkflow
  isAdmin: boolean
  isMobile: boolean
  bots: TeamActor[]
  archetype: string
  dirOpen: boolean
  deckOpen: boolean
  onDraftSaved: (id: number) => void
  onDirtyChange: (dirty: boolean) => void
  onDefaultSaved: (name: string) => void
  onDeleted: (message: string, tone?: 'success' | 'info') => void
}) {
  const { activeTeamId, workflows, saveWorkflow, setDefaultWorkflow, deleteWorkflow } = useTeamStore()
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])
  const [draftCurrent, setDraftCurrent] = useState<TeamWorkflow | undefined>(draft)
  const target = draft ?? workflows.find(w => w.id === initialWorkflowId) ?? workflows[0]
  const current = draftCurrent ?? target
  // Opening a saved workflow arranges a local copy. Store refreshes must not reset manual edits.
  const openingNodes = useMemo(() => draft ? normalizeWorkflowNodes(draft.nodes)
    : target ? autoLayoutWorkflowNodes(target.nodes, target.edges) : [], [draft, target])
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>(openingNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState<WorkflowEdge>(current?.edges ?? [])
  const [selectedNodeId, setSelectedNodeId] = useState<string>()
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [zoomPercent, setZoomPercent] = useState(86)
  const [mobileView, setMobileView] = useState<'list' | 'canvas'>('list')
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<WorkflowNode, WorkflowEdge> | null>(null)
  const [viewportReady, setViewportReady] = useState(false)
  const [dirty, setDirty] = useState(!!draft)
  const [draftEdited, setDraftEdited] = useState(false)
  const [undoSnap, setUndoSnap] = useState<{ title: string, nodes: WorkflowNode[], edges: WorkflowEdge[], id: string }>()
  const [busy, setBusy] = useState(false)
  const [savedFlag, setSavedFlag] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const stageRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useLayoutEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const check = () => setViewportReady(el.clientWidth > 0 && el.clientHeight > 0)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => () => { if (savedTimerRef.current) clearTimeout(savedTimerRef.current) }, [])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  useEffect(() => {
    setDraftCurrent(draft)
    if (!target) return
    setNodes(openingNodes)
    setEdges(target.edges)
    setSelectedNodeId(undefined)
    setInspectorOpen(false)
    setDirty(!!draft)
    setDraftEdited(false)
    setUndoSnap(undefined)
    setError('')
  }, [draft, target?.id, activeTeamId])

  const markEdited = useCallback(() => { setDirty(true); setDraftEdited(true) }, [])

  const selectedNode = nodes.find(n => n.id === selectedNodeId)
  const nodeCtx = useMemo(() => ({ orderById: getWorkflowNodeOrder(nodes, edges), botById }), [nodes, edges, botById])
  const decoratedEdges = useMemo(() => decorateWorkflowEdges(edges, nodes), [edges, nodes])
  const listWorkflows = useMemo(() => {
    const base = draftCurrent ? [draftCurrent, ...workflows] : workflows
    if (!current) return base
    return base.map(w => w.id === current.id ? { ...w, nodes, edges } : w)
  }, [draftCurrent, workflows, current, nodes, edges])

  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const dirOpenRef = useRef(dirOpen)
  dirOpenRef.current = dirOpen
  const archetypeRef = useRef(archetype)
  archetypeRef.current = archetype

  const getInitialViewportOptions = useCallback(() => (
    !isMobile && archetypeRef.current !== 'island' && dirOpenRef.current
      ? { topLeftObstacle: { width: 292, height: 288 } }
      : undefined
  ), [isMobile])

  const applyViewport = useCallback((duration: number, targetNodes?: WorkflowNode[]) => {
    const el = viewportRef.current
    if (!rfInstance || !el || el.clientWidth <= 0 || el.clientHeight <= 0) return
    const next = computeWorkflowViewport(targetNodes ?? nodesRef.current, el.clientWidth, el.clientHeight, getInitialViewportOptions())
    setZoomPercent(Math.round(next.zoom * 100))
    void rfInstance.setViewport(next, { duration, interpolate: 'linear' })
  }, [rfInstance, getInitialViewportOptions])

  useEffect(() => {
    if (!rfInstance) return
    if (isMobile && mobileView !== 'canvas') return
    const timer = setTimeout(() => applyViewport(180), 40)
    return () => clearTimeout(timer)
  }, [rfInstance, current?.id, draft, isMobile, mobileView, applyViewport])

  useEffect(() => {
    if (!rfInstance || !inspectorOpen || !selectedNode || isMobile) return
    const el = viewportRef.current
    if (!el || el.clientWidth <= 0) return
    const panned = panNodeIntoViewIfOccluded(selectedNode, rfInstance.getViewport(), el.clientWidth)
    if (panned) void rfInstance.setViewport(panned, { duration: 160, interpolate: 'linear' })
  }, [rfInstance, inspectorOpen, selectedNode?.id, isMobile])

  const closeInspector = useCallback(() => {
    const closingId = selectedNodeId
    setInspectorOpen(false)
    setSelectedNodeId(undefined)
    const card = isMobile && mobileView === 'list' && closingId ? document.getElementById(`workflow-mobile-node-${closingId}`) : null
    if (card) { requestAnimationFrame(() => card.focus()); return }
    stageRef.current?.focus({ preventScroll: true })
  }, [isMobile, mobileView, selectedNodeId])

  const runBusy = useCallback(async (task: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError('')
    try { await task() } catch (problem) { setError(readableError(problem)) } finally { setBusy(false) }
  }, [busy])

  function onConnect(connection: Connection): void {
    if (!isAdmin) return
    setEdges(eds => addEdge({ ...connection, type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } }, eds))
    markEdited()
  }

  function addNode(kind: 'bot' | 'review'): void {
    const firstBot = bots[0]
    const id = `node-${Date.now()}`
    const next: WorkflowNode = {
      id,
      type: 'workflowStage',
      position: { x: 32, y: nodes[0]?.position.y ?? 110 },
      data: kind === 'bot'
        ? { kind: 'bot', title: firstBot?.displayName ?? t('新 Bot 节点'), subtitle: t('待分配执行步骤'), botActorId: firstBot?.id, botEngine: firstBot?.botEngine ?? 'codex', botRole: firstBot?.botRole, onPassState: 'in_review' }
        : { kind: 'review', title: t('人工审阅节点'), subtitle: t('确认代码后进入下一阶段'), onPassState: 'done' },
    }
    const spliced = spliceNodeIntoWorkflow(nodes, edges, next, selectedNodeId)
    setNodes(spliced.nodes)
    setEdges(spliced.edges)
    setSelectedNodeId(id)
    setInspectorOpen(true)
    markEdited()
  }

  function patchNode(id: string, patch: Partial<WorkflowNode['data']>): void {
    setNodes(nds => nds.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))
    markEdited()
  }

  function removeNode(id: string): void {
    const target = nodes.find(n => n.id === id)
    if (target) setUndoSnap({ title: target.data.title, nodes, edges, id })
    setNodes(nds => nds.filter(n => n.id !== id))
    setEdges(eds => eds.filter(e => e.source !== id && e.target !== id))
    setSelectedNodeId(undefined)
    setInspectorOpen(false)
    markEdited()
  }

  function handleAutoLayout(): void {
    if (!isAdmin) return
    const nextNodes = autoLayoutWorkflowNodes(nodes, edges)
    setNodes(nextNodes)
    markEdited()
    requestAnimationFrame(() => applyViewport(220, nextNodes))
  }

  function persist(): Promise<void> {
    if (!current) return Promise.resolve()
    return runBusy(async () => {
      if (draftCurrent) {
        const before = new Set(useTeamStore.getState().workflows.map(w => w.id))
        await saveWorkflow({ ...draftCurrent, nodes, edges })
        const saved = useTeamStore.getState().workflows.find(w => !before.has(w.id))
        if (!saved) throw new Error(t('保存失败'))
        setDraftCurrent(undefined)
        onDraftSaved(saved.id)
      } else {
        await saveWorkflow({ ...current, nodes, edges })
      }
      setDirty(false); setUndoSnap(undefined); setSavedFlag(true)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => setSavedFlag(false), 1800)
    })
  }

  function patchWorkflowMeta(patch: { name?: string, description?: string }): void {
    if (!current) return
    if (draftCurrent) { setDraftCurrent({ ...draftCurrent, ...patch }); markEdited(); return }
    void runBusy(() => saveWorkflow({ ...current, ...patch, ...(dirty ? { nodes, edges } : {}) }))
  }

  function renameWorkflow(name: string): Promise<void> {
    if (!current) return Promise.resolve()
    if (draftCurrent) { setDraftCurrent({ ...draftCurrent, name }); markEdited(); return Promise.resolve() }
    return runBusy(() => saveWorkflow({ ...current, name, ...(dirty ? { nodes, edges } : {}) }))
  }

  function requestDelete(): void {
    if (!current) return
    if (draftCurrent && !draftEdited) { onDirtyChange(false); onDeleted(t('已删除编排流「{0}」', current.name)) }
    else if (current.isDefault) onDeleted(t('默认编排流不能删除，请先将其他编排流设为默认'), 'info')
    else setConfirmDelete(true)
  }

  async function confirmDeleteWorkflow(): Promise<void> {
    if (!current) return
    const name = current.name
    if (draftCurrent) {
      setConfirmDelete(false)
      onDirtyChange(false)
      onDeleted(t('已删除编排流「{0}」', name))
      return
    }
    await runBusy(() => deleteWorkflow(current.id))
    setConfirmDelete(false)
    if (useTeamStore.getState().workflows.some(w => w.id === current.id)) return
    onDirtyChange(false)
    onDeleted(t('已删除编排流「{0}」', name))
  }

  return {
    current, listWorkflows, nodes, edges, decoratedEdges, selectedNode, selectedNodeId, nodeCtx, getInitialViewportOptions,
    inspectorOpen, zoomPercent, mobileView, rfInstance, viewportReady, dirty, undoSnap, busy, savedFlag, error, confirmDelete,
    stageRef, viewportRef, setNodes, setEdges, onNodesChange, onEdgesChange,
    setSelectedNodeId, setInspectorOpen, setZoomPercent, setMobileView, setRfInstance, setDirty, markEdited, setUndoSnap, setConfirmDelete,
    applyViewport, closeInspector, onConnect, addNode, patchNode, removeNode, handleAutoLayout, persist,
    patchWorkflowMeta, renameWorkflow, requestDelete, confirmDeleteWorkflow,
    setDefault: () => runBusy(async () => { if (!current) return; await setDefaultWorkflow(current.id); onDefaultSaved(current.name) }),
  }
}
