import { useEffect, useEffectEvent, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Button } from '@/components/ui/button'
import styles from '@/components/ui/markdown-view.module.scss'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'

export function RoomFileText({ text, language, onSelect }: {
  text: string
  language?: string
  onSelect?: (text: string) => void
}) {
  const [raw, setRaw] = useState(false)
  const markdown = language === 'Markdown'
  const viewport = useRef<HTMLDivElement>(null)
  const selectable = !!onSelect

  const reportSelection = useEffectEvent((value: string) => onSelect?.(value))
  useEffect(() => {
    const container = viewport.current
    if (!selectable || !container) return
    let tracking = false
    const track = (event: Event) => {
      // Moving focus to the confirmation controls can collapse the native selection.
      tracking = container.contains(event.target as Node) && !(event instanceof KeyboardEvent && event.key === 'Tab')
    }
    const update = () => {
      const selection = window.getSelection()
      const inside = selection && container.contains(selection.anchorNode) && container.contains(selection.focusNode)
      if (inside && !selection.isCollapsed) {
        tracking = true
        reportSelection(selection.toString())
      } else if (tracking) {
        reportSelection('')
      }
    }
    document.addEventListener('pointerdown', track, true)
    document.addEventListener('keydown', track, true)
    document.addEventListener('selectionchange', update)
    return () => {
      document.removeEventListener('pointerdown', track, true)
      document.removeEventListener('keydown', track, true)
      document.removeEventListener('selectionchange', update)
    }
  }, [selectable, raw])

  return <>
    {language && <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted">{language}</span>
      {markdown && <Button size="xs" variant="outline" onClick={() => {
        onSelect?.('')
        setRaw(!raw)
      }}>
        {raw ? t('预览') : t('查看原文')}
      </Button>}
    </div>}
    <ScrollArea className="max-h-[45vh]" viewportProps={{ ref: viewport, className: 'max-h-[45vh]', tabIndex: 0 }}
      onKeyDown={event => {
        if (!onSelect || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'a') return
        event.preventDefault()
        if (viewport.current) window.getSelection()?.selectAllChildren(viewport.current)
      }}>
      {markdown && !raw ? <div className={styles.markdown + ' wrap-anywhere'}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
          a: ({ children }) => <span>{children}</span>,
          img: ({ alt }) => alt ? <span>{alt}</span> : null,
          pre: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0} className={styles.codeBlock}>
            <pre>{children}</pre>
          </ScrollViewport>,
          table: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}>
            <table>{children}</table>
          </ScrollViewport>,
        }}>{text}</ReactMarkdown>
      </div> : <pre className="whitespace-pre-wrap wrap-anywhere font-mono text-sm">{text}</pre>}
    </ScrollArea>
  </>
}
