'use client'

import { Extension, type Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { EditorContent, useEditor } from '@tiptap/react'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { insertAttachment } from '@/lib/document-attachments'
import { t } from '@/lib/i18n'
import {
  documentExtensions, documentFields, documentLength, documentSignature, requirementDocument, sectionHint, type RequirementBody, type Template,
} from '@/lib/requirement-document'
import { DocumentToolbar } from './document-toolbar'
import { TemplateSwitch } from './document-template-switch'
import styles from './requirement-document.module.scss'

const placeholders = Extension.create({
  name: 'requirementPlaceholders',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations({ doc }) {
          const hints: Decoration[] = []
          doc.forEach((node, pos, index) => {
            if (!['paragraph', 'acceptance'].includes(node.type.name) || node.content.size) return
            const hint = index ? sectionHint(doc.child(index - 1)) : t('开始写需求…')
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

// ProseMirror's default scrolling does not account for the sticky format and save bars.
function revealCaret(view: EditorView) {
  const frame = view.dom.closest<HTMLElement>('.' + styles.composer)
  const pane = frame?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
  if (!frame || !pane) return false
  const caret = view.coordsAtPos(view.state.selection.head)
  const viewport = pane.getBoundingClientRect()
  const toolbar = frame.querySelector<HTMLElement>('.' + styles.toolbar)
  const footer = frame.querySelector<HTMLElement>('.' + styles.footer)!
  const top = viewport.top + (toolbar ? (parseFloat(getComputedStyle(toolbar).top) || 0) + toolbar.offsetHeight : 0) + 8
  const bottom = viewport.bottom - (footer?.offsetHeight ?? 0) - 8
  if (bottom <= top) return false
  if (caret.top < top) pane.scrollTop -= top - caret.top
  else if (caret.bottom > bottom) pane.scrollTop += caret.bottom - bottom
  return true
}

function useSelectionTools(editor: Editor | null, container: RefObject<HTMLDivElement | null>, host?: HTMLElement | null) {
  const [bubble, setBubble] = useState<CSSProperties>()
  useLayoutEffect(() => {
    const frame = container.current
    if (!editor || !frame) return
    const toolbar = frame.querySelector<HTMLElement>('.' + styles.toolbar)
    const footer = frame.querySelector<HTMLElement>('.' + styles.footer)!
    const pane = frame.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
    const place = () => {
      if (editor.isDestroyed || !editor.isFocused || editor.state.selection.empty) return setBubble(undefined)
      const { from, to } = editor.state.selection
      const start = editor.view.coordsAtPos(from)
      const end = editor.view.coordsAtPos(to)
      const rect = frame.getBoundingClientRect()
      const viewport = pane?.getBoundingClientRect()
      const upper = Math.max(toolbar?.getBoundingClientRect().bottom ?? 0, viewport?.top ?? 0) + 5
      const lower = Math.min(footer?.getBoundingClientRect().top ?? window.innerHeight, viewport?.bottom ?? window.innerHeight) - 5
      if (start.top >= lower || end.bottom <= upper || rect.width < 144) return setBubble(undefined)
      const above = start.top - 46
      const below = end.bottom + 6
      const y = above >= upper ? above : below + 40 <= lower ? below : undefined
      if (y === undefined) return setBubble(undefined)
      const x = (start.left + end.left) / 2 - rect.left
      setBubble({ left: Math.max(72, Math.min(rect.width - 72, x)), top: y - rect.top - frame.clientTop })
    }
    const resize = new ResizeObserver(place)
    resize.observe(frame)
    if (toolbar) resize.observe(toolbar)
    if (pane) resize.observe(pane)
    editor.on('transaction', place)
    editor.on('focus', place)
    editor.on('blur', place)
    window.addEventListener('scroll', place, true)
    return () => {
      editor.off('transaction', place)
      editor.off('focus', place)
      editor.off('blur', place)
      window.removeEventListener('scroll', place, true)
      resize.disconnect()
    }
  }, [editor, container, host])
  return bubble
}

export function RequirementComposer({ initial, draft, onChange, busy, actions, embedded, template, toolbarHost, onReady }: {
  toolbarHost?: HTMLElement | null
  onReady?: (editor: Editor) => void
  initial: RequirementBody
  draft: RequirementBody
  onChange: (body: RequirementBody) => void
  busy: boolean
  actions?: ReactNode
  embedded?: boolean
  template?: Template
}) {
  const frame = useRef<HTMLDivElement>(null)
  const original = useMemo(() => documentSignature(requirementDocument(initial, true)), [initial])
  const [content] = useState(() => requirementDocument(draft, true))
  const [error, onError] = useState('')
  const editor: Editor | null = useEditor({
    content,
    extensions: [...documentExtensions, placeholders],
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    injectCSS: false,
    editorProps: {
      handleScrollToSelection: revealCaret,
      handlePaste: (_, event) => {
        const file = event.clipboardData?.files[0]
        if (!file || !editor?.isEditable) return false
        void insertAttachment(editor, file, onError)
        return true
      },
      attributes: { id: 'request-background', 'aria-label': t('需求正文'), role: 'textbox', 'aria-multiline': 'true' },
    },
    onUpdate: ({ editor }) => {
      const doc = editor.state.doc
      const body = documentFields(doc)
      onChange(documentSignature(doc.toJSON()) === original ? {
        background: initial.background, implementation: initial.implementation, scope: initial.scope,
        acceptance: initial.acceptance, bodyDocument: initial.bodyDocument,
      } : body)
    },
  })
  const bubble = useSelectionTools(editor, frame, toolbarHost)
  useLayoutEffect(() => {
    if (editor) onReady?.(editor)
  }, [editor, onReady])

  useLayoutEffect(() => {
    if (!editor || embedded) return
    const first = editor.state.doc.firstChild
    editor.commands.focus(first?.type.name === 'heading' ? first.nodeSize + 1 : 'start', { scrollIntoView: false })
  }, [editor, embedded])

  useLayoutEffect(() => {
    editor?.setEditable(!busy, false)
  }, [editor, busy])

  if (!editor) return null
  return (
    <div className={[styles.composer, embedded ? styles.embedded : ''].join(' ')} ref={frame}>
      {embedded && template && <TemplateSwitch editor={editor} template={template} />}
      <DocumentToolbar toolbarHost={toolbarHost} editor={editor} bubble={bubble} embedded={embedded} onError={onError} />
      {error && <div role="alert" className="flex items-center gap-2 p-2 text-xs text-danger">{error}
        <button type="button" className="underline" onClick={() => onError('')}>{t('关闭')}</button>
      </div>}
      <EditorContent editor={editor} className={styles.page} />
      {!embedded && <div className={styles.footer}>
        <span className="text-muted">{t('正文 {0} 字', documentLength(editor.state.doc))}</span>
        {actions}
      </div>}
    </div>
  )
}
