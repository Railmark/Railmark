'use client'

import { t } from '@/lib/i18n'
import { Check, GitFork, Info, Plus } from 'lucide-react'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { buildStarterWorkflow } from '@/lib/cloud/workflow-templates'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { DiscardChangesDialog } from '@/components/editors/discard-changes-dialog'
import { EmptyPanel } from '../shared/empty-panel'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import styles from './workflow-canvas.module.scss'
import { WorkflowEditor } from './workflow-editor'

export interface WorkflowNavigation {
  leave: (navigate: () => void) => void
}

function pickInitialId(workflows: TeamWorkflow[], initialWorkflowId?: number): number | undefined {
  if (initialWorkflowId !== undefined && workflows.some(w => w.id === initialWorkflowId)) return initialWorkflowId
  return workflows.find(w => w.isDefault)?.id ?? workflows[0]?.id
}

export function TeamWorkflowPage({ initialWorkflowId, ref }: { initialWorkflowId?: number, ref?: Ref<WorkflowNavigation> } = {}) {
  const { teams, activeTeamId, actors, workflows } = useTeamStore()
  const isAdmin = isTeamAdminRole(teams.find(team => team.id === activeTeamId)?.role)
  const hasHeader = useHasWorkspaceHeader()
  const [activeId, setActiveId] = useState<number | undefined>(() => pickInitialId(workflows, initialWorkflowId))
  const [draft, setDraft] = useState<TeamWorkflow>()
  const [pendingLeave, setPendingLeave] = useState<{ run: () => void }>()
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ text: string, tone: 'success' | 'info' }>()
  const dirtyRef = useRef(false)
  const teamRef = useRef(activeTeamId)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((text: string, tone: 'success' | 'info' = 'success') => {
    setToast({ text, tone })
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(undefined), 2400)
  }, [])

  useEffect(() => () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current) }, [])

  const markDirty = useCallback((next: boolean) => { dirtyRef.current = next }, [])

  useImperativeHandle(ref, () => ({
    leave(run) {
      if (dirtyRef.current) setPendingLeave({ run })
      else run()
    },
  }), [])

  useEffect(() => {
    if (teamRef.current === activeTeamId) return
    teamRef.current = activeTeamId
    setDraft(undefined)
    setActiveId(pickInitialId(workflows, initialWorkflowId))
    setPendingLeave(undefined)
    markDirty(false)
  }, [activeTeamId, workflows, initialWorkflowId, markDirty])

  useEffect(() => {
    if (draft) return
    if (activeId !== undefined && workflows.some(w => w.id === activeId)) return
    setActiveId(pickInitialId(workflows, initialWorkflowId))
  }, [draft, activeId, workflows, initialWorkflowId])

  const openWorkflowNow = useCallback((id: number) => {
    setDraft(undefined)
    setActiveId(id)
    markDirty(false)
  }, [markDirty])

  const requestSelectWorkflow = useCallback((id: number) => {
    if (!draft && id === activeId) return
    if (dirtyRef.current) setPendingLeave({ run: () => openWorkflowNow(id) })
    else openWorkflowNow(id)
  }, [activeId, draft, openWorkflowNow])

  const createWorkflowNow = useCallback(() => {
    const starter = buildStarterWorkflow(activeTeamId, actors.filter(a => a.kind === 'bot'), 0)
    setError('')
    setDraft({
      ...starter,
      id: 0,
      name: t('自定义编排流 {0}', workflows.length + 1),
      description: t('支持拖拽节点与连线定义 Bot 流转顺序'),
      isDefault: false,
    })
    markDirty(true)
  }, [activeTeamId, actors, workflows.length, markDirty])

  const requestCreateWorkflow = useCallback(() => {
    if (dirtyRef.current) setPendingLeave({ run: createWorkflowNow })
    else createWorkflowNow()
  }, [createWorkflowNow])

  const finishDelete = useCallback((message: string, tone: 'success' | 'info' = 'success') => {
    if (tone === 'success') {
      setDraft(undefined)
      const latest = useTeamStore.getState().workflows
      setActiveId(pickInitialId(latest))
      markDirty(false)
    }
    showToast(message, tone)
  }, [markDirty, showToast])

  const resolvedId = draft ? 0 : (activeId !== undefined && workflows.some(w => w.id === activeId) ? activeId : pickInitialId(workflows, initialWorkflowId))
  const hasActiveWorkflow = !!draft || resolvedId !== undefined

  return (
    <>
      {hasActiveWorkflow ? (
        <WorkflowEditor
          key={`${activeTeamId}:${draft ? 'draft' : resolvedId}`}
          initialWorkflowId={resolvedId ?? 0}
          draft={draft}
          onSelectWorkflow={requestSelectWorkflow}
          onCreateWorkflow={requestCreateWorkflow}
          onDraftSaved={id => { setDraft(undefined); setActiveId(id) }}
          onDirtyChange={markDirty}
          onDefaultSaved={name => showToast(t('已将「{0}」设为默认编排流', name))}
          onDeleted={finishDelete}
        />
      ) : (
        <section aria-label={t('编排流工作台')} className={styles.pageShell}>
          <h1 id="team-workflow-title" data-detail-heading tabIndex={-1} className="sr-only">{t('编排流')}</h1>
          {hasHeader && isAdmin && (
            <WorkspaceHeaderSlot actions={
              <Button type="button" size="xs" className="rounded-full" onClick={createWorkflowNow}>
                <Plus aria-hidden="true" className="size-3.5" />{t('新建编排流')}
              </Button>
            } />
          )}
          <ErrorLine message={error} />
          <div className={styles.canvasStage}>
            <div className={styles.emptyCanvasOverlay}>
              <EmptyPanel
                variant="inline"
                surface="outline"
                icon={<GitFork className="size-4" />}
                title={t('还没有配置编排流')}
                body={isAdmin ? t('新建第一条编排流即可拖拽配置分析、编码与验收阶段。') : t('当前团队还没有启用的编排流，请联系管理员创建。')}
                action={isAdmin ? (
                  <Button type="button" size="sm" className="rounded-full" onClick={createWorkflowNow}>
                    <Plus aria-hidden="true" />{t('新建编排流')}
                  </Button>
                ) : undefined}
              />
            </div>
          </div>
        </section>
      )}

      {toast && (
        <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <span className="rm-enter inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-2 text-xs font-medium text-foreground shadow-[var(--surface-shadow)]">
            {toast.tone === 'success' ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-success" /> : <Info aria-hidden="true" className="size-3.5 shrink-0 text-muted" />}
            <span className="truncate">{toast.text}</span>
          </span>
        </div>
      )}

      {pendingLeave && (
        <DiscardChangesDialog
          description={t('离开后，当前画布上未保存的节点与连线修改会丢失。')}
          onKeep={() => setPendingLeave(undefined)}
          onDiscard={() => {
            const { run } = pendingLeave
            setPendingLeave(undefined)
            markDirty(false)
            run()
          }}
        />
      )}
    </>
  )
}
