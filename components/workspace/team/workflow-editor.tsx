'use client'

import { t } from '@/lib/i18n'
import '@xyflow/react/dist/style.css'
import { Background, ReactFlow } from '@xyflow/react'
import { useMemo, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { usePageArchetype } from '@/lib/page-archetype'
import { useIsMobile } from '@/lib/use-mobile'
import { cn } from '@/lib/utils'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import styles from './workflow-canvas.module.scss'
import { WorkflowDeleteDialog } from './workflow-delete-dialog'
import { useWorkflowEditorState } from './workflow-editor-state'
import { WorkflowInspector } from './workflow-inspector'
import { computeWorkflowViewport } from './workflow-layout'
import { WorkflowMobileList } from './workflow-mobile-list'
import { WorkflowNodeContext, WorkflowStageNode } from './workflow-node'
import { WorkflowDirectoryIsland, WorkflowFilmstripDeck } from './workflow-switcher'
import { WorkflowHeaderBar, WorkflowToolDock } from './workflow-toolbar'

const nodeTypes = { workflowStage: WorkflowStageNode }

export function WorkflowEditor({
  initialWorkflowId,
  draft,
  onSelectWorkflow,
  onCreateWorkflow,
  onDraftSaved,
  onDirtyChange,
  onDefaultSaved,
  onDeleted,
}: {
  initialWorkflowId: number
  draft?: TeamWorkflow
  onSelectWorkflow: (id: number) => void
  onCreateWorkflow: () => void
  onDraftSaved: (id: number) => void
  onDirtyChange: (dirty: boolean) => void
  onDefaultSaved: (name: string) => void
  onDeleted: (message: string, tone?: 'success' | 'info') => void
}) {
  const { teams, activeTeamId, actors, squads } = useTeamStore()
  const archetype = usePageArchetype('workflows')
  const isIsland = archetype === 'island'
  const isAdmin = isTeamAdminRole(teams.find(team => team.id === activeTeamId)?.role)
  const isMobile = useIsMobile()
  const bots = useMemo(() => actors.filter(a => a.kind === 'bot'), [actors])
  const [dirOpen, setDirOpen] = useState(true)
  const [deckOpen, setDeckOpen] = useState(true)
  const [dockOpen, setDockOpen] = useState(true)

  const ed = useWorkflowEditorState({
    initialWorkflowId, draft, isAdmin, isMobile, bots, archetype, dirOpen, deckOpen,
    onDraftSaved, onDirtyChange, onDefaultSaved, onDeleted,
  })

  if (!ed.current) return null

  return (
    <section aria-label={t('编排流工作台')} data-workspace-dirty={ed.dirty} className={cn('rm-enter', styles.pageShell)}>
      <WorkflowHeaderBar
        current={ed.current}
        workflowCount={ed.listWorkflows.length}
        nodeCount={ed.nodes.length}
        isAdmin={isAdmin}
        dirty={ed.dirty}
        busy={ed.busy}
        savedFlag={ed.savedFlag}
        isIsland={isIsland}
        deckOpen={deckOpen}
        mobileView={ed.mobileView}
        onToggleDeck={() => setDeckOpen(v => !v)}
        onToggleMobileView={() => ed.setMobileView(v => v === 'list' ? 'canvas' : 'list')}
        onRenameWorkflow={ed.renameWorkflow}
        onSetDefault={ed.setDefault}
        onDelete={ed.requestDelete}
        onCreate={onCreateWorkflow}
        onPersist={() => void ed.persist()}
      />

      {ed.confirmDelete && (
        <WorkflowDeleteDialog name={ed.current.name} busy={ed.busy} onCancel={() => ed.setConfirmDelete(false)} onConfirm={() => void ed.confirmDeleteWorkflow()} />
      )}
      <ErrorLine message={ed.error} />

      {!isMobile && isIsland && deckOpen && (
        <WorkflowFilmstripDeck
          workflows={ed.listWorkflows}
          currentId={ed.current.id}
          actors={actors}
          squads={squads}
          isAdmin={isAdmin}
          busy={ed.busy}
          onSelect={onSelectWorkflow}
          onCreate={onCreateWorkflow}
        />
      )}

      {isMobile && ed.listWorkflows.length > 1 && (
        <nav aria-label={t('切换编排流')} className="shrink-0 md:hidden">
          <ScrollArea horizontal scrollbarSize="thin" viewportProps={{ size: 0, className: 'flex items-center gap-1.5 pb-0.5' }}>
            {ed.listWorkflows.map(wf => {
              const active = wf.id === ed.current?.id
              return (
                <button
                  key={wf.id}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelectWorkflow(wf.id)}
                  className={cn(
                    'h-7 shrink-0 rounded-full px-3 text-xs font-medium transition-colors',
                    active ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-[var(--table-tray-bg,var(--surface-lane))] text-muted',
                  )}
                >
                  {wf.name}
                </button>
              )
            })}
          </ScrollArea>
        </nav>
      )}

      {isMobile && ed.mobileView === 'list' && (
        <WorkflowMobileList
          nodes={ed.nodes}
          edges={ed.decoratedEdges}
          selectedNode={ed.selectedNode}
          bots={bots}
          isAdmin={isAdmin}
          onSelectNode={id => { ed.setSelectedNodeId(id); ed.setInspectorOpen(true) }}
          onPatchNode={ed.patchNode}
          onRemoveNode={ed.removeNode}
          onCloseDialog={ed.closeInspector}
        />
      )}

      <div ref={ed.stageRef} tabIndex={-1} data-hidden={isMobile && ed.mobileView === 'list' ? 'true' : undefined} className={cn(styles.canvasStage, 'outline-none')}>
        {!isMobile && !isIsland && (
          <WorkflowDirectoryIsland
            workflows={ed.listWorkflows}
            currentId={ed.current.id}
            currentName={ed.current.name}
            actors={actors}
            squads={squads}
            isAdmin={isAdmin}
            busy={ed.busy}
            open={dirOpen}
            onToggleOpen={setDirOpen}
            onSelect={onSelectWorkflow}
          />
        )}

        <WorkflowNodeContext.Provider value={ed.nodeCtx}>
          <div ref={ed.viewportRef} className={styles.canvasViewport} data-inspector-open={ed.inspectorOpen}>
            {(!isMobile || ed.mobileView === 'canvas') && ed.viewportReady && (
              <ReactFlow
                nodes={ed.nodes}
                edges={ed.decoratedEdges}
                nodeTypes={nodeTypes}
                defaultViewport={{ x: 24, y: 80, zoom: 0.84 }}
                onInit={instance => {
                  ed.setRfInstance(instance)
                  const fit = () => {
                    const el = ed.viewportRef.current
                    if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return
                    const vp = computeWorkflowViewport(ed.nodes, el.clientWidth, el.clientHeight, ed.getInitialViewportOptions())
                    ed.setZoomPercent(Math.round(vp.zoom * 100))
                    void instance.setViewport(vp, { duration: 0 })
                  }
                  fit()
                  requestAnimationFrame(fit)
                }}
                onMove={(_, vp) => ed.setZoomPercent(Math.round(vp.zoom * 100))}
                onMoveEnd={(_, vp) => ed.setZoomPercent(Math.round(vp.zoom * 100))}
                onNodesChange={isAdmin ? ed.onNodesChange : undefined}
                onEdgesChange={isAdmin ? ed.onEdgesChange : undefined}
                onBeforeDelete={async ({ nodes: delNodes, edges: delEdges }) => isAdmin ? { nodes: delNodes.filter(n => n.data.kind !== 'trigger'), edges: delEdges } : false}
                onNodeDragStop={() => { if (isAdmin) ed.markEdited() }}
                onNodesDelete={deleted => {
                  if (!isAdmin) return
                  if (deleted.some(n => n.id === ed.selectedNodeId)) { ed.setSelectedNodeId(undefined); ed.setInspectorOpen(false) }
                  ed.markEdited()
                }}
                onEdgesDelete={() => { if (isAdmin) ed.markEdited() }}
                onConnect={ed.onConnect}
                onNodeClick={(_, node) => { ed.setSelectedNodeId(node.id); ed.setInspectorOpen(true) }}
                onPaneClick={() => { ed.setSelectedNodeId(undefined); ed.setInspectorOpen(false) }}
                nodesDraggable={isAdmin}
                nodesConnectable={isAdmin}
                elementsSelectable
                minZoom={0.25}
                maxZoom={1.6}
                proOptions={{ hideAttribution: true }}
              >
                <Background gap={18} size={1.25} color="color-mix(in oklab, var(--foreground) 16%, transparent)" />
              </ReactFlow>
            )}
          </div>
        </WorkflowNodeContext.Provider>

        <WorkflowToolDock
          isAdmin={isAdmin}
          open={dockOpen}
          zoomPercent={ed.zoomPercent}
          undoTitle={ed.undoSnap?.title}
          onToggleOpen={setDockOpen}
          onAddNode={ed.addNode}
          onAutoLayout={ed.handleAutoLayout}
          onZoomOut={() => void ed.rfInstance?.zoomOut({ duration: 150 })}
          onZoomIn={() => void ed.rfInstance?.zoomIn({ duration: 150 })}
          onFitView={() => ed.applyViewport(180)}
          onUndo={ed.undoSnap ? () => {
            ed.setNodes(ed.undoSnap!.nodes)
            ed.setEdges(ed.undoSnap!.edges)
            ed.setSelectedNodeId(ed.undoSnap!.id)
            ed.setInspectorOpen(true)
            ed.setUndoSnap(undefined)
            ed.setDirty(true)
          } : undefined}
        />

        <WorkflowInspector
          open={ed.inspectorOpen}
          node={ed.selectedNode}
          workflow={ed.current}
          nodes={ed.nodes}
          edges={ed.edges}
          actors={actors}
          squads={squads}
          isAdmin={isAdmin}
          busy={ed.busy}
          onPatch={ed.patchNode}
          onPatchWorkflow={ed.patchWorkflowMeta}
          onSetDefault={() => void ed.setDefault()}
          onDeleteWorkflow={ed.requestDelete}
          onRemove={ed.removeNode}
          onSelectNode={id => { ed.setSelectedNodeId(id); ed.setInspectorOpen(true) }}
          onOpenOverview={() => ed.setInspectorOpen(true)}
          onClose={ed.closeInspector}
        />
      </div>
    </section>
  )
}
