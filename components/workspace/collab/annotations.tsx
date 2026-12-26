import { useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverContent, PopoverTitle } from '@/components/ui/popover'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import type { CollabDoc } from '@/lib/collab/types'
import { retryableRevision } from '@/lib/collab/comment-edit'
import { t } from '@/lib/i18n'
import { actorName, latestDoc, useSession } from './context'
import { useDraft } from './drafts'
import { entryId } from './mentions'
import styles from './canvas.module.scss'

type Selection = { anchor: string, text: string }
export type PendingComment = { doc: CollabDoc, target: Selection, key: string, text: string }

export function commentKey(actorId: number, doc: CollabDoc, anchor: string) {
  return 'railmark.collab.comment.' + actorId + '.' + doc.id + '.' + anchor
}

export function DocumentBody({ doc, annotate, review }: { doc: CollabDoc, annotate: boolean, review: (draft: PendingComment) => void }) {
  const view = useSession()
  const [selected, setSelected] = useState<Selection>()
  const trigger = useRef<HTMLElement>(null)
  const lines = doc.markdown.split('\n')

  function block(line: number) {
    const text = lines[line - 1] ?? ''
    const anchor = entryId(text) ?? String(line)
    const count = view.session.comments.filter(item => item.docId === doc.id && item.anchor === anchor).length
    const prompt = <Button variant="ghost" className={styles.annotate} size="icon-xs" title={t('添加批注')}>
      <MessageSquarePlus />{count || ''}
    </Button>
    const props = {
      'data-anchor': anchor, 'data-marked': annotate || count > 0, className: styles.block,
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        if ((event.target as HTMLElement).closest('a') || window.getSelection()?.toString()) return
        event.stopPropagation()
        trigger.current = event.currentTarget
        setSelected({ anchor, text })
      },
    }
    return { props, prompt }
  }

  return <div className={styles.markdown}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
      h2: ({ node, children }) => <h2 data-heading={node?.position?.start.line}>{children}</h2>,
      h3: ({ node, children }) => <h3 data-heading={node?.position?.start.line}>{children}</h3>,
      p: ({ node, children }) => {
        const item = block(node?.position?.start.line ?? 0)
        return <p {...item.props}>{children}{item.prompt}</p>
      },
      li: ({ node, children }) => {
        const item = block(node?.position?.start.line ?? 0)
        return <li {...item.props}>{children}{item.prompt}</li>
      },
      tr: ({ node, children }) => {
        const item = block(node?.position?.start.line ?? 0)
        const line = node?.position?.start.line ?? 1
        if (!entryId(lines[line - 1] ?? '')) return <tr>{children}{lines[line]?.includes('---') && <th aria-label={t('批注')} />}</tr>
        return <tr {...item.props}>{children}<td>{item.prompt}</td></tr>
      },
      table: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}><table>{children}</table></ScrollViewport>,
      pre: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}><pre>{children}</pre></ScrollViewport>,
      a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
      img: ({ alt }) => <span>{alt}</span>,
    }}>{doc.markdown}</ReactMarkdown>
    <PopoverContent triggerRef={trigger} isOpen={!!selected} onOpenChange={open => { if (!open) setSelected(undefined) }}
      className={styles.popover} side="bottom" align="start">
      <PopoverTitle className="sr-only">{t('批注')}</PopoverTitle>
      {selected && <CommentEditor key={selected.anchor} doc={doc} target={selected} review={review} close={() => setSelected(undefined)} />}
    </PopoverContent>
  </div>
}

function CommentEditor({ doc, target, close, review }: { doc: CollabDoc, target: Selection, close: () => void, review: (draft: PendingComment) => void }) {
  const view = useSession()
  const { session, openDoc } = view
  const latest = latestDoc(session, doc.kind)
  const stale = latest.id !== doc.id
  const key = commentKey(view.myActorId, doc, target.anchor)
  const [text, setText] = useDraft(key)
  const comments = session.comments.flatMap((item, index) =>
    item.docId === doc.id && item.anchor === target.anchor ? [{ item, index, failure: retryableRevision(session, index) }] : [])
  const disabled = view.busy || view.readOnly || session.status === 'completed'

  async function save() {
    if (disabled || stale || !text.trim()) return
    try { await view.comment(doc.id, target.anchor, text.trim()) } catch { return }
    setText('')
    close()
  }

  return <div className="grid min-w-0 gap-2">
    <strong>{t('批注')} · {target.anchor}</strong>
    <ScrollArea className="max-h-[22dvh]" viewportProps={{ className: 'max-h-[22dvh]' }}>
      <p className="wrap-anywhere text-xs text-muted">{target.text}</p>
      {comments.map(({ item, index, failure }) => <div key={index} className="mt-1 wrap-anywhere text-xs">
        <strong>{actorName(view, item.actorId)}</strong> · {item.text}
        {failure && (failure.type === 'failed' || !view.busy) && <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="text-danger">{failure.type === 'plan' ? t('修订中断') : failure.text}</span>
          {!stale && item.actorId === view.myActorId && view.retryComment && <Button size="xs" variant="outline"
            disabled={disabled || (!!session.gate && session.gate.ownerActorId !== view.myActorId)}
            onClick={() => view.retryComment?.(session.id, index).catch(() => {})}>{t('重试修订')}</Button>}
        </div>}
      </div>)}
    </ScrollArea>
    <Textarea autoFocus aria-label={t('批注')} placeholder={t('输入批注，@Bot 修订此处')} rows={3} value={text}
      onChange={event => setText(event.target.value)} readOnly={disabled} />
    {stale && <p className="text-xs text-warning">{t('文档已更新至 v{0}', latest.version)}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button size="xs" variant="ghost" onClick={close}>{t('关闭')}</Button>
      {stale ? <Button size="xs" onClick={() => { if (text.trim()) review({ doc, target, key, text }); close(); openDoc(latest, doc) }}>{t('查看差异')}</Button> :
        <Button size="xs" disabled={disabled || !text.trim()} onClick={save}>{t('发送批注')}</Button>}
    </div>
  </div>
}
