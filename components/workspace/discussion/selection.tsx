import type { Editor } from '@tiptap/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageSquarePlus, Replace } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { destination } from './drafts'
import { passages, selectedParts } from './document-quotes'
import type { Thread } from './use-discussion'
import styles from './discussion.module.scss'

type Selection = { anchor: ReturnType<typeof selectedParts>, left: number, top: number }

export function QuoteSelection({ editor, thread, open, hideFloatingButton = false }: {
  editor: Editor
  thread: Thread
  open?: () => void
  hideFloatingButton?: boolean
}) {
  const [selection, select] = useState<Selection>()
  const { setBlocks, locations, active, rows } = thread
  useEffect(() => {
    if (editor.isDestroyed) return
    const root = editor.view.dom
    select(undefined)
    const blocks = passages(editor)
    setBlocks(blocks)
    if (hideFloatingButton) return () => { setBlocks(undefined) }
    let frame = 0
    function update() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const current = window.getSelection()
        if (!current?.rangeCount || current.isCollapsed || !current.toString().trim()) return select(undefined)
        const range = current.getRangeAt(0)
        if (!root.contains(range.commonAncestorContainer)) return select(undefined)
        const rect = range.getClientRects()[0]
        if (!rect) return select(undefined)
        const viewport = root.closest('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect()
        if (viewport && (rect.top < viewport.top || rect.top > viewport.bottom)) return select(undefined)
        const anchor = selectedParts(blocks, range)
        const top = rect.top < 52 ? rect.bottom + 5 : rect.top - 46
        select(anchor.length ? { anchor, left: rect.left + rect.width / 2, top } : undefined)
      })
    }
    document.addEventListener('selectionchange', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
      setBlocks(undefined)
    }
  }, [editor, setBlocks, hideFloatingButton])
  useEffect(() => {
    if (editor.isDestroyed) return
    const root = editor.view.dom
    const ranges = rows.flatMap(row => (locations.get(row.id) ?? []).flatMap(hit => hit.range
      ? [{ id: row.id, range: hit.range, visible: !row.resolvedAt || row.id === active }] : []))
    const marked = ranges.filter(hit => hit.visible)
    if (typeof Highlight !== 'undefined' && CSS.highlights) {
      CSS.highlights.set('rm-comment', new Highlight(...marked.map(m => m.range)))
      CSS.highlights.set('rm-active-comment', new Highlight(...marked.filter(m => m.id === active).map(m => m.range)))
    }
    function click(e: MouseEvent) {
      if (!window.getSelection()?.isCollapsed || (e.target as Element)?.closest('a')) return
      const hits = ranges.filter(({ range }) => Array.from(range.getClientRects()).some(rect =>
        e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom))
      const first = hits.find(hit => hit.visible)
      if (!first) return
      open?.()
      thread.jumpFromPassage([...new Set([first.id, ...hits.map(hit => hit.id)])])
    }
    root.addEventListener('click', click)
    return () => {
      CSS.highlights?.delete('rm-comment')
      CSS.highlights?.delete('rm-active-comment')
      root.removeEventListener('click', click)
    }
  }, [editor, rows, locations, active, open, thread.jumpFromPassage])
  if (hideFloatingButton || !selection) return null
  const { current, others } = thread.drafts.snapshot()
  const { anchor, top } = selection
  const key = destination({ anchor })
  const occupied = others.some(draft => destination(draft) === key)
  const replace = !current.replyTo && !!current.body && key !== destination(current) && !occupied && !thread.sending
  const width = replace ? 260 : 112
  const left = Math.max(8, Math.min(selection.left - 40, window.innerWidth - width - 8))
  function start(move: boolean) {
    window.getSelection()?.removeAllRanges()
    select(undefined)
    open?.()
    thread.resume({ anchor }, move)
  }
  return createPortal(<div className={styles.selectText} style={{ left, top }}
    onMouseDown={event => event.preventDefault()}>
    <Button type="button" size="sm" onClick={() => start(false)}>
      <MessageSquarePlus aria-hidden />{t('评论')}
    </Button>
    {replace && <Button type="button" size="sm" variant="ghost" onClick={() => start(true)}>
      <Replace aria-hidden />{current.anchor ? t('更换引用') : t('引用到当前草稿')}
    </Button>}
  </div>, document.body)
}
