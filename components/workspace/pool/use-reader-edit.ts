import { mergeProjectLinks } from '@/components/editors/merge-project-links'
import type { Editor } from '@tiptap/core'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useRequirementDraft, type RequirementFieldsDraft } from '@/components/editors/use-requirement-draft'
import { t } from '@/lib/i18n'
import { primaryKey } from '@/lib/platform'
import { canSaveDocument, mergeDocument } from '@/lib/requirement-document'
import { useWorkspace } from '@/lib/workspace-store'
import type { RequirementEditTarget } from '../requirement/requirement-inline-form'
import { useEditSession } from './edit-session'
import type { ReaderProps } from './pool-reader'
import { useReturnScroll } from './use-return-scroll'

type Run = () => void
export interface ReaderNavigation {
  leave: (run: Run) => void
  keys: (event: KeyboardEvent) => void
}

const editableFields = [
  'title', 'category', 'direction', 'businessLineId', 'state', 'priority', 'assignee', 'assigneeActorId',
  'labels', 'plannedDate', 'plannedStartTime', 'plannedEndTime', 'engineerId', 'productActorId', 'squadId',
  'workflowId', 'versionId', 'background', 'scope', 'implementation', 'acceptance', 'sourceUrl', 'bodyDocument',
] as const satisfies readonly (keyof RequirementFieldsDraft)[]

export function useReaderEdit({ item, data, navigation, onEditing }: ReaderProps, locked: boolean) {
  const [target, setTarget] = useState<RequirementEditTarget>()
  const [question, ask] = useState<{ run?: Run }>()
  const [saved, setSaved] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const links = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const editor = useRef<Editor | null>(null)
  const previous = useRef<{ top: number, control: string, target: RequirementEditTarget } | undefined>(undefined)
  const done = useRef(false)
  const focus = useRef<HTMLElement | null>(null)
  const form = useRequirementDraft(item.versionId, data.projects, item)
  const { initial, draft, dirty, busy, save, update } = form
  const session = useEditSession(item, form, target)
  const project = target === 'request-projects'
  const writing = !!target && !project
  const stale = !!target && item.revision !== initial.draft.revision
  const reason = !writing ? '' : !draft.title.trim() ? t('请填写需求标题')
    : draft.bodyDocument !== initial.draft.bodyDocument && !canSaveDocument(draft) ? t('请填写需求描述') : ''
  const canSave = dirty && !locked && !stale && !busy && !reason
  useReturnScroll(viewport)

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 2400)
    return () => clearTimeout(timer)
  }, [saved])

  useLayoutEffect(() => {
    onEditing?.(!!target)
    if (!target) return
    if (project) {
      links.current?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true })
      links.current?.scrollIntoView({ block: 'nearest' })
    } else if (target === 'request-title') title.current?.focus({ preventScroll: true })
    return () => onEditing?.(false)
  }, [target, onEditing, project])

  useLayoutEffect(() => {
    if (!locked || !target) return
    // Keep the recoverable session if the release is frozen during an edit.
    setTarget(undefined)
    ask(undefined)
    if (header.current) header.current.style.minHeight = ''
  }, [locked, target])

  const ready = useCallback((instance: Editor) => {
    editor.current = instance
    const el = viewport.current
    const start = previous.current
    if (!el || !start || start.target === 'request-title') return
    el.scrollTop = start.top
    const text = instance.view.dom
    const box = el.getBoundingClientRect()
    if (text.getBoundingClientRect().bottom < box.top + 60) el.scrollTop = 0
    const first = Array.from(text.children).find(child =>
      child.matches('p,li,pre') && child.getBoundingClientRect().top >= box.top + 40)
    if (first) {
      const pos = instance.view.posAtDOM(first, first.childNodes.length)
      instance.commands.setTextSelection(pos)
    }
    text.focus({ preventScroll: true })
  }, [])

  function start(to: RequirementEditTarget) {
    if (locked || busy || target) return
    const control = to === 'request-projects' ? 'projects' : to === 'request-title' ? 'title' : 'body'
    previous.current = { top: viewport.current?.scrollTop ?? 0, control, target: to }
    const head = header.current
    if (head) head.style.minHeight = head.offsetHeight + 'px'
    viewport.current?.style.setProperty('--reader-strip', (strip.current?.offsetHeight ?? 0) + 'px')
    done.current = false
    setSaved(false)
    session.begin(to)
    setTarget(to)
  }

  function finish(run?: Run) {
    done.current = true
    session.clear()
    ask(undefined)
    setTarget(undefined)
    editor.current = null
    if (header.current) header.current.style.minHeight = ''
    if (run) run()
    else {
      const top = viewport.current?.scrollTop ?? 0
      requestAnimationFrame(() => {
        const el = viewport.current
        const panel = header.current?.parentElement
        panel?.querySelector<HTMLElement>('[data-edit-trigger="' + previous.current?.control + '"]')?.focus({ preventScroll: true })
        if (el) el.scrollTop = top
      })
    }
  }

  function leave(run?: Run) {
    if (!target || done.current) return run?.()
    if (busy) return
    if (dirty) ask({ run })
    else finish(run)
  }

  function resume() {
    ask(undefined)
    const el = focus.current
    if (el?.isConnected) el.focus({ preventScroll: true })
    else if (writing) editor.current?.view.dom.focus({ preventScroll: true })
    else links.current?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true })
  }

  function delta() {
    if (project) return {}
    return Object.fromEntries(editableFields.filter(key =>
      JSON.stringify(draft[key]) !== JSON.stringify(initial.draft[key])).map(key => [key, key === 'title' ? draft.title.trim() : draft[key]]))
  }

  const merged = project && stale ? mergeProjectLinks(initial.links, form.links, form.currentLinks()) : undefined
  function rebase(preferLatest = false) {
    form.reset(item)
    if (merged) form.setProjects(preferLatest ? merged.latest : merged.mine)
    else update({ ...delta(), ...(draft.bodyDocument !== initial.draft.bodyDocument && mergeDocument(initial.draft, draft, item)) })
    ask(undefined)
  }

  async function submit() {
    if (!canSave || done.current) return
    const id = await save(input => useWorkspace.getState().saveRequirementEdit(item.id, {
      ...delta(), revision: initial.draft.revision, ...(project && { projects: input.projects }),
    }))
    if (id) {
      setSaved(true)
      finish(question?.run)
    }
  }

  function keys(event: KeyboardEvent) {
    if (event.target instanceof Element && event.target.closest('#discussion,#pool-discussion,[role=menu],[role=dialog],[role=listbox],[role=combobox],[data-slot=popover-content]')) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (question) resume()
      else leave()
    } else if (primaryKey(event.nativeEvent) && (event.key.toLowerCase() === 's' || event.key === 'Enter')) {
      event.preventDefault()
      void submit()
    }
  }
  useImperativeHandle(target && !locked ? navigation : null, () => ({ leave, keys }))

  return { target, project, writing, viewport, header, strip, title, links, toolbar, setToolbar, focus, ready, editor,
    start, keys, form, temporary: session.temporary, restored: session.restored, question, resume, leave, finish, submit,
    canSave, reason, stale, saved, rebase, merged }
}
export type ReaderEdit = ReturnType<typeof useReaderEdit>
