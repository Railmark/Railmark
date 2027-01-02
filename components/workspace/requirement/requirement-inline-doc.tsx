'use client'

import { Extension, type JSONContent } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { EditorContent, useEditor } from '@tiptap/react'
import { Bold, ClipboardCheck, Code2, Heading2, Italic, List, MessageSquarePlus, Replace, RotateCcw, Save } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTeamStore } from '@/lib/cloud/team-store'
import { insertAttachment } from '@/lib/document-attachments'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { primaryKey, usePlatform } from '@/lib/platform'
import { canSaveDocument, documentExtensions, documentFields, documentSignature, requirementDocument, sectionHint, type RequirementBody } from '@/lib/requirement-document'
import { displayDate } from '@/lib/workspace-data'
import { cn, readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Tip } from '@/components/ui/tip'
import { destination } from '../discussion/drafts'
import { passages, selectedParts } from '../discussion/document-quotes'
import { QuoteSelection } from '../discussion/selection'
import type { Thread } from '../discussion/use-discussion'
import docStyles from './requirement-document.module.scss'
import styles from './requirement-detail-empty.module.scss'
import { useInlineSelectionBubble } from './use-inline-selection-bubble'

const inlinePlaceholders = Extension.create({
  name: 'inlineRequirementPlaceholders',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations({ doc }) {
          const hints: Decoration[] = []
          doc.forEach((node, pos, index) => {
            if (!['paragraph', 'acceptance'].includes(node.type.name) || node.content.size) return
            const hint = index ? sectionHint(doc.child(index - 1)) : t('点击直接编写需求说明…')
            if (hint) hints.push(Decoration.node(pos, pos + node.nodeSize, {
              'data-placeholder': hint,
              ...(node.type.name === 'acceptance' && { style: '--check-hint:' + JSON.stringify(hint) }),
            }))
          })
          return DecorationSet.create(doc, hints)
        },
      },
    })]
  },
})

export function RequirementAttributionBar({ requirement, metaLead, dirtyControls }: {
  requirement: Requirement; metaLead?: ReactNode; dirtyControls?: ReactNode
}) {
  const actors = useTeamStore(s => s.actors)
  const targetId = requirement.productActorId || requirement.assigneeActorId
  const authorName = (targetId ? actors.find(a => a.id === targetId)?.displayName : undefined)
    || requirement.assignee || t('本地成员')
  const updated = displayDate(requirement.updatedAt, 'time')
  return (
    <div className={styles.attributionBar}>
      <div className={styles.attributionLeft}>
        <span className={styles.attributionAvatar} aria-hidden="true">{authorName.slice(0, 1)}</span>
        <span className={styles.attributionText}>
          <strong className={styles.attributionAuthor}>{authorName}</strong>
          {updated && <span className={styles.attributionTime}> · {t('更新于')} {updated}</span>}
        </span>
        {metaLead}
      </div>
      {dirtyControls}
    </div>
  )
}

export function RequirementInlineDoc({ requirement, thread, openDiscussion, onDirtyChange, metaLead, afterAttribution }: {
  requirement: Requirement; thread?: Thread; openDiscussion?: () => void
  onDirtyChange?: (dirty: boolean) => void; metaLead?: ReactNode; afterAttribution?: ReactNode
}) {
  const saveEdit = useWorkspace(s => s.saveRequirementEdit)
  const { chord } = usePlatform()
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [baseRevision, setBaseRevision] = useState(requirement.revision)
  const [draftBody, setDraftBody] = useState<RequirementBody>()
  const baseBodyRef = useRef(requirement)
  const dirtyRef = useRef(false)
  const initialDoc = useMemo(() => requirementDocument(requirement, true),
    [requirement.id, requirement.revision, requirement.background, requirement.implementation, requirement.scope, requirement.acceptance, requirement.bodyDocument])
  const baseSig = useMemo(() => documentSignature(initialDoc), [initialDoc])
  const baseSigRef = useRef(baseSig)
  baseSigRef.current = baseSig
  baseBodyRef.current = requirement

  const reportDirty = useCallback((next: boolean) => {
    dirtyRef.current = next
    setDirty(next)
    onDirtyChange?.(next)
  }, [onDirtyChange])

  const editor = useEditor({
    content: initialDoc, editable: true, extensions: [...documentExtensions, inlinePlaceholders],
    immediatelyRender: false, injectCSS: false, shouldRerenderOnTransaction: true,
    editorProps: {
      handleDOMEvents: {
        focus: view => {
          const sel = window.getSelection()
          if (!sel?.rangeCount || sel.isCollapsed) return false
          const range = sel.getRangeAt(0)
          if (!view.dom.contains(range.commonAncestorContainer)) return false
          const a = view.posAtDOM(range.startContainer, range.startOffset)
          const b = view.posAtDOM(range.endContainer, range.endOffset)
          if (a !== b) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.min(a, b), Math.max(a, b))))
          return false
        },
      },
      handlePaste: (_, event) => {
        const file = event.clipboardData?.files[0]
        if (!file || !editor?.isEditable) return false
        void insertAttachment(editor, file, setError)
        return true
      },
      attributes: { id: 'requirement-inline-doc', class: 'tiptap', 'aria-label': t('需求正文'), role: 'textbox', 'aria-multiline': 'true' },
    },
    onUpdate: ({ editor: instance }) => {
      const doc = instance.state.doc
      const nextDirty = documentSignature(doc.toJSON()) !== baseSigRef.current
      reportDirty(nextDirty)
      setDraftBody(nextDirty ? documentFields(doc) : undefined)
      if (!nextDirty) setError('')
    },
  })
  const bubble = useInlineSelectionBubble(editor)

  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    if (!dirtyRef.current && requirement.revision !== baseRevision) {
      editor.commands.setContent(initialDoc, { emitUpdate: false })
      setBaseRevision(requirement.revision)
      setDraftBody(undefined)
      setError('')
    }
  }, [editor, initialDoc, requirement.revision, baseRevision])
  useEffect(() => () => { onDirtyChange?.(false) }, [onDirtyChange])

  const stale = dirty && requirement.revision !== baseRevision
  const canSave = dirty && !busy && !stale && (!draftBody || canSaveDocument(draftBody))

  const discard = useCallback(() => {
    if (!editor || busy) return
    editor.commands.setContent(requirementDocument(baseBodyRef.current, true), { emitUpdate: false })
    setBaseRevision(baseBodyRef.current.revision)
    setDraftBody(undefined)
    setError('')
    reportDirty(false)
  }, [editor, busy, reportDirty])

  const save = useCallback(async () => {
    if (!editor || !canSave) return
    setBusy(true); setError('')
    try {
      const payload = draftBody ?? documentFields(editor.state.doc)
      await saveEdit(requirement.id, {
        background: payload.background, implementation: payload.implementation, scope: payload.scope,
        acceptance: payload.acceptance, bodyDocument: payload.bodyDocument, revision: baseRevision,
      })
      reportDirty(false); setDraftBody(undefined); setBaseRevision((baseRevision ?? 0) + 1)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }, [editor, canSave, draftBody, saveEdit, requirement.id, baseRevision, reportDirty])

  const commentSelection = (move: boolean) => {
    if (!editor || !thread) return
    const sel = window.getSelection()
    if (!sel?.rangeCount || sel.isCollapsed) return
    const anchor = selectedParts(passages(editor), sel.getRangeAt(0))
    if (!anchor.length) return
    sel.removeAllRanges()
    bubble.clear()
    openDiscussion?.()
    thread.resume({ anchor }, move)
  }

  let replaceQuote: string | undefined
  if (editor && bubble.pos && thread && !thread.sending) {
    const sel = window.getSelection()
    const anchor = sel?.rangeCount && !sel.isCollapsed ? selectedParts(passages(editor), sel.getRangeAt(0)) : []
    if (anchor.length) {
      const { current, others } = thread.drafts.snapshot()
      const key = destination({ anchor })
      const occupied = others.some(item => destination(item) === key)
      if (!current.replyTo && !!current.body && key !== destination(current) && !occupied) {
        replaceQuote = current.anchor ? t('更换引用') : t('引用到当前草稿')
      }
    }
  }

  const checks = useMemo(() => {
    const nodes: JSONContent[] = editor?.state.doc.toJSON().content ?? initialDoc.content ?? []
    return nodes.filter((node: JSONContent) => node.type === 'acceptance' && node.content?.length)
  }, [editor, initialDoc, draftBody])
  const doneChecks = checks.filter((node: JSONContent) => node.attrs?.done).length

  const dirtyControls = (
    <div className={styles.dirtyInline} data-open={dirty ? 'true' : undefined} data-inline-doc-chrome role="status" aria-hidden={!dirty}>
      <span className={styles.dirtyDot} aria-hidden="true" />
      <span className={styles.dirtyLabel}>{stale ? t('内容已更新，请核对后再保存') : t('未保存修改')}</span>
      <Button type="button" size="xs" variant="ghost" tabIndex={dirty ? 0 : -1} className="rounded-full" disabled={busy || !dirty} onClick={discard}>
        <RotateCcw aria-hidden="true" className="size-3" />{t('放弃')}
      </Button>
      <Button type="button" size="xs" variant="default" tabIndex={dirty ? 0 : -1} className="rounded-full" disabled={!canSave} isPending={busy} onClick={() => void save()}>
        <Save aria-hidden="true" className="size-3" />{t('保存')}
        <kbd className="ms-0.5 text-[10px] opacity-80">{chord('S')}</kbd>
      </Button>
    </div>
  )

  return (
    <div className={styles.inlineDoc} onKeyDown={event => {
      if (primaryKey(event.nativeEvent) && event.key.toLowerCase() === 's' && !event.nativeEvent.isComposing) {
        event.preventDefault(); void save()
      }
    }}>
      <RequirementAttributionBar requirement={requirement} metaLead={metaLead} dirtyControls={dirtyControls} />
      {afterAttribution && <div className={styles.afterAttribution}>{afterAttribution}</div>}
      <EditorContent editor={editor} className={cn(docStyles.page, styles.inlineEditor)} />
      {thread && editor && <QuoteSelection editor={editor} thread={thread} open={openDiscussion} hideFloatingButton />}
      {editor && bubble.pos && createPortal(
        <div ref={bubble.bubbleRef} className={styles.bubbleMenu} data-inline-doc-chrome role="toolbar" aria-label={t('快捷格式')}
          style={{ left: bubble.pos.left, top: bubble.pos.top }} onMouseDown={e => e.preventDefault()}>
          <Tip content={t('标题')}><button type="button" aria-label={t('标题')} aria-pressed={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={14} aria-hidden="true" /></button></Tip>
          <Tip content={t('加粗')}><button type="button" aria-label={t('加粗')} aria-pressed={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={14} aria-hidden="true" /></button></Tip>
          <Tip content={t('斜体')}><button type="button" aria-label={t('斜体')} aria-pressed={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={14} aria-hidden="true" /></button></Tip>
          <Tip content={t('代码')}><button type="button" aria-label={t('代码')} aria-pressed={editor.isActive('code')} onClick={() => editor.chain().focus().toggleCode().run()}><Code2 size={14} aria-hidden="true" /></button></Tip>
          <Tip content={t('列表')}><button type="button" aria-label={t('列表')} aria-pressed={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={14} aria-hidden="true" /></button></Tip>
          <Tip content={t('验收项')}><button type="button" aria-label={t('验收项')} onClick={() => editor.chain().focus().insertContent({ type: 'acceptance' }).run()}><ClipboardCheck size={14} aria-hidden="true" /></button></Tip>
          {thread && <><span className={styles.bubbleSep} aria-hidden="true" /><button type="button" className={styles.bubbleComment} onClick={() => commentSelection(false)}><MessageSquarePlus size={13} aria-hidden="true" /><span>{t('评论')}</span></button>{replaceQuote && <button type="button" className={styles.bubbleComment} onClick={() => commentSelection(true)}><Replace size={13} aria-hidden="true" /><span>{replaceQuote}</span></button>}</>}
        </div>,
        document.body,
      )}
      {checks.length > 0 && (
        <div className={docStyles.checkProgress}>
          <span>{t('验收清单')} {doneChecks} / {checks.length}</span>
          <progress aria-label={t('验收清单')} max={checks.length} value={doneChecks} />
        </div>
      )}
      <ErrorLine message={error} />
    </div>
  )
}
