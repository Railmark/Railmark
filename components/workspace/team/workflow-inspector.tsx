'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { WorkflowInspectorBody } from './workflow-inspector-body'
import { WorkflowOverviewBody } from './workflow-overview-body'
import styles from './workflow-canvas.module.scss'
import swStyles from './workflow-switcher.module.scss'

export { WorkflowInspectorBody } from './workflow-inspector-body'

export function WorkflowInspector({
  open,
  node,
  workflow,
  nodes,
  edges,
  actors,
  squads,
  isAdmin,
  busy,
  onPatch,
  onPatchWorkflow,
  onSetDefault,
  onDeleteWorkflow,
  onRemove,
  onSelectNode,
  onOpenOverview,
  onClose,
}: {
  open: boolean
  node?: WorkflowNode
  workflow: TeamWorkflow
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  actors: TeamActor[]
  squads: TeamSquad[]
  isAdmin: boolean
  busy: boolean
  onPatch: (id: string, patch: Partial<WorkflowNode['data']>) => void
  onPatchWorkflow: (patch: { name?: string, description?: string }) => void
  onSetDefault: () => void
  onDeleteWorkflow: () => void
  onRemove: (id: string) => void
  onSelectNode?: (id: string) => void
  onOpenOverview: () => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'node' | 'flow'>('node')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const prevOpenRef = useRef(open)
  const bots = actors.filter(a => a.kind === 'bot')

  useEffect(() => {
    if (node) setTab('node')
    else if (open) setTab('flow')
  }, [node?.id, open])

  useEffect(() => {
    if (prevOpenRef.current && !open && !node) {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
    }
    prevOpenRef.current = open
  }, [open, node])

  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]')) return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  const showNode = tab === 'node' && !!node

  return (
    <>
      {!open && (
        <button
          ref={triggerRef}
          type="button"
          className={cn(swStyles.cornerPill, swStyles.topRightPill)}
          aria-label={t('展开属性面板')}
          onClick={onOpenOverview}
        >
          <SlidersHorizontal className="size-3.5 text-muted" aria-hidden="true" />
          <span>{t('属性面板')}</span>
        </button>
      )}

      <aside
        aria-label={t('节点属性检查器')}
        aria-hidden={!open}
        inert={!open}
        data-open={open}
        className={styles.inspectorPanel}
      >
        <div className={styles.inspectorTopBar}>
          <div className={swStyles.segPills} role="tablist" aria-label={t('属性面板视图')}>
            {node && (
              <button type="button" role="tab" aria-selected={showNode} onClick={() => setTab('node')}>
                {t('节点')}
              </button>
            )}
            <button type="button" role="tab" aria-selected={!showNode} onClick={() => setTab('flow')}>
              {t('编排流')}
            </button>
          </div>
          <div className="flex items-center gap-1">
            {!isAdmin && <Chip size="sm" variant="secondary"><Chip.Label>{t('只读')}</Chip.Label></Chip>}
            <Button type="button" size="icon-xs" variant="ghost" className="rounded-full text-muted" aria-label={t('收起节点属性')} onClick={onClose}>
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className={styles.inspectorCard}>
          <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ size: 0 }}>
            {showNode && node ? (
              <WorkflowInspectorBody
                node={node}
                nodes={nodes}
                edges={edges}
                bots={bots}
                isAdmin={isAdmin}
                onPatch={onPatch}
                onSelectNode={onSelectNode}
              />
            ) : (
              <WorkflowOverviewBody
                workflow={{ ...workflow, nodes, edges }}
                actors={actors}
                squads={squads}
                isAdmin={isAdmin}
                busy={busy}
                onPatchWorkflow={onPatchWorkflow}
                onSetDefault={onSetDefault}
                onSelectNode={id => { onSelectNode?.(id); setTab('node') }}
              />
            )}
          </ScrollArea>
        </div>

        <footer className={styles.inspectorFooter}>
          {showNode && node ? (
            node.data.kind === 'trigger' ? (
              <span className="text-[11px] text-muted">{t('触发入口为编排起点，不可删除')}</span>
            ) : isAdmin ? (
              <>
                <span className="text-[11px] text-muted">{t('点画布空白查看流概览')}</span>
                <Button type="button" size="xs" variant="ghost" className="rounded-full text-muted hover:bg-danger/10 hover:text-danger" onClick={() => onRemove(node.id)}>
                  <Trash2 aria-hidden="true" className="size-3" />{t('删除节点')}
                </Button>
              </>
            ) : null
          ) : isAdmin ? (
            <>
              <span className="text-[11px] text-muted">{t('全局编排流设置')}</span>
              <Button type="button" size="xs" variant="ghost" disabled={busy} className="rounded-full text-muted hover:bg-danger/10 hover:text-danger" onClick={onDeleteWorkflow}>
                <Trash2 aria-hidden="true" className="size-3" />{t('删除编排流')}
              </Button>
            </>
          ) : null}
        </footer>
      </aside>
    </>
  )
}
