'use client'

import { t } from '@/lib/i18n'
import { Check, GitFork, Info, Plus } from 'lucide-react'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamWorkflow } from '@/lib/cloud/types'
import { buildStarterWorkflow } from '@/lib/cloud/workflow-templates'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { DiscardChangesDialog } from '@/components/editors/discard-changes-dialog'
import { EmptyPanel } from '../shared/empty-panel'
import { WorkflowEditor } from './workflow-editor'
import { WorkflowGallery } from './workflow-gallery'

export interface WorkflowNavigation {
  leave: (navigate: () => void) => void
}

export function TeamWorkflowPage({ initialWorkflowId, ref }: { initialWorkflowId?: number, ref?: Ref<WorkflowNavigation> } = {}) {
  const { teams, activeTeamId, actors, workflows } = useTeamStore()
  const isAdmin = isTeamAdminRole(teams.find(t => t.id === activeTeamId)?.role)
  const [editingId, setEditingId] = useState<number | undefined>(() =>
    initialWorkflowId !== undefined && workflows.some(w => w.id === initialWorkflowId) ? initialWorkflowId : undefined)
  const dirtyRef = useRef(false)
  const [pendingLeave, setPendingLeave] = useState<{ run: () => void }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<TeamWorkflow>()
  const [toast, setToast] = useState<{ text: string, tone: 'success' | 'info' }>()
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showToast = useCallback((text: string, tone: 'success' | 'info' = 'success') => {
    setToast({ text, tone })
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(undefined), 2400)
  }, [])

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
  }, [])
  const teamRef = useRef(activeTeamId)
  const galleryFocusRef = useRef<number | undefined>(undefined)

  const markDirty = useCallback((next: boolean) => {
    dirtyRef.current = next
  }, [])

  const showGallery = useCallback(() => {
    setDraft(undefined)
    setEditingId(current => {
      galleryFocusRef.current = current
      return undefined
    })
    markDirty(false)
  }, [markDirty])

  useImperativeHandle(ref, () => ({
    leave(run) {
      if (dirtyRef.current) setPendingLeave({ run })
      else run()
    },
  }), [])

  // Switching team or space drops the open editor and any pending leave prompt.
  useEffect(() => {
    if (teamRef.current === activeTeamId) return
    teamRef.current = activeTeamId
    setEditingId(undefined)
    setDraft(undefined)
    setPendingLeave(undefined)
    galleryFocusRef.current = undefined
    markDirty(false)
  }, [activeTeamId, markDirty])

  useEffect(() => {
    if (editingId !== undefined || galleryFocusRef.current === undefined) return
    const id = galleryFocusRef.current
    galleryFocusRef.current = undefined
    requestAnimationFrame(() => {
      const card = document.getElementById('workflow-card-' + id)
      if (card) card.focus({ preventScroll: true })
      else document.getElementById('team-workflow-title')?.focus({ preventScroll: true })
    })
  }, [editingId])

  const finishDelete = useCallback((message: string, tone: 'success' | 'info' = 'success') => {
    if (tone === 'success') showGallery()
    showToast(message, tone)
  }, [showGallery, showToast])
  function requestGallery(): void {
    if (dirtyRef.current) setPendingLeave({ run: showGallery })
    else showGallery()
  }

  // A new workflow starts as an unsaved draft and is only stored when the user clicks 保存编排.
  function addWorkflow(): void {
    const starter = buildStarterWorkflow(activeTeamId, actors.filter(a => a.kind === 'bot'), 0)
    setError('')
    setEditingId(undefined)
    setDraft({ ...starter, id: 0, name: t('自定义编排流 {0}', workflows.length + 1), description: t('支持拖拽节点与连线定义 Bot 流转顺序'), isDefault: false })
    markDirty(true)
  }

  const editing = !!draft || (editingId !== undefined && workflows.some(w => w.id === editingId))

  // If the open workflow disappears (deleted elsewhere), fall back to the gallery without a stale dirty flag.
  useEffect(() => {
    if (draft || editingId === undefined || editing) return
    setEditingId(undefined)
    setPendingLeave(undefined)
    markDirty(false)
  }, [editingId, editing, markDirty])

  return (
    <>
      {editing ? (
        <WorkflowEditor key={activeTeamId + ':' + (draft ? 'draft' : editingId)} initialWorkflowId={draft ? 0 : editingId!} draft={draft} onDraftSaved={id => { setDraft(undefined); setEditingId(id) }} onBack={requestGallery} onDirtyChange={markDirty} onDefaultSaved={name => showToast(t('已将「{0}」设为默认编排流', name))} onDeleted={finishDelete} />
      ) : workflows.length === 0 ? (
        <section aria-label={t('编排流工作台')} className="rm-enter py-6">
          <EmptyPanel
            variant="inline"
            surface="outline"
            icon={<GitFork className="size-4" />}
            title={t('还没有配置编排流')}
            body={isAdmin ? t('新建第一条编排流即可拖拽配置分析、编码与验收阶段。') : t('当前团队还没有启用的编排流，请联系管理员创建。')}
            action={isAdmin ? (
              <Button type="button" size="sm" disabled={busy} onClick={addWorkflow}>
                <Plus aria-hidden="true" />{t('新建编排流')}
              </Button>
            ) : undefined}
          />
          <ErrorLine message={error} />
        </section>
      ) : (
        <WorkflowGallery
          workflows={workflows}
          isAdmin={isAdmin}
          busy={busy}
          error={error}
          onOpen={setEditingId}
          onCreate={addWorkflow}
        />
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
