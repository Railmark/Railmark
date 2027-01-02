import { Children, createContext, useContext, useId, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverContent, PopoverTitle } from '@/components/ui/popover'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { Tip } from '@/components/ui/tip'
import type { CollabComment, CollabDoc } from '@/lib/collab/types'
import { retryableRevision } from '@/lib/collab/comment-edit'
import { t } from '@/lib/i18n'
import { actorName, latestDoc, time, useSession } from './context'
import { MemberAvatar } from './group-avatar'
import { useDraft } from './drafts'
import { entryId } from './mentions'
import styles from './canvas.module.scss'

type Selection = { anchor: string, text: string }
export type PendingComment = { doc: CollabDoc, target: Selection, key: string, text: string }

export function commentKey(actorId: number, doc: CollabDoc, anchor: string) {
  return 'railmark.collab.comment.' + actorId + '.' + doc.id + '.' + anchor
}

const AnnotationContext = createContext<{
  lines: string[]
  threads: Map<string, CollabComment[]>
  version: number
  annotate: boolean
  open: (target: Selection, source: HTMLElement, button: HTMLButtonElement | null) => void
} | null>(null)
const ParentAnchor = createContext<string | undefined>(undefined)

// Keep the Markdown element types stable so an open popover never points at a replaced row.
const markdownComponents: Components = {
  h2: ({ node, children }) => <h2 data-heading={node?.position?.start.line}>{children}</h2>,
  h3: ({ node, children }) => <h3 data-heading={node?.position?.start.line}>{children}</h3>,
  p: ({ node, children }) => <AnnotationBlock as="p" line={node?.position?.start.line ?? 0}>{children}</AnnotationBlock>,
  li: ({ node, children }) => <AnnotationBlock as="li" line={node?.position?.start.line ?? 0}>{children}</AnnotationBlock>,
  tr: ({ node, children }) => <AnnotationBlock as="tr" line={node?.position?.start.line ?? 1}>{children}</AnnotationBlock>,
  table: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}><table>{children}</table></ScrollViewport>,
  pre: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}><pre>{children}</pre></ScrollViewport>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
  img: ({ alt }) => <span>{alt}</span>,
}

function AnnotationBlock({ as: Tag, line, children }: { as: 'p' | 'li' | 'tr', line: number, children?: ReactNode }) {
  const { lines, threads, version, annotate, open } = useContext(AnnotationContext)!
  const parent = useContext(ParentAnchor)
  const button = useRef<HTMLButtonElement>(null)
  const text = lines[line - 1] ?? ''
  const entry = entryId(text)
  if (Tag === 'tr' && !entry) return <tr>{children}{lines[line]?.includes('---') && <th aria-label={t('批注')} />}</tr>
  const anchor = entry ?? String(line)
  // A loose list can render both a list item and a paragraph for the same entry.
  if (parent === anchor) return <Tag>{children}</Tag>
  const comments = threads.get(anchor)
  const count = comments?.length ?? 0
  const thread = comments && <InlineComments comments={comments} version={version} />
  const prompt = <Button ref={button} variant="ghost" className={styles.annotate} size="icon-xs" title={t('添加批注')}
    aria-label={t('添加批注')}
    onClick={event => {
      event.stopPropagation()
      open({ anchor, text }, event.currentTarget, event.currentTarget)
    }}>
    <MessageSquarePlus />{count || ''}
  </Button>
  const block = <Tag data-anchor={anchor} data-marked={annotate || count > 0} data-commented={count > 0} className={styles.block}
    onClick={event => {
      if ((event.target as Element).closest('a, button, [data-inline-comments]') || window.getSelection()?.toString()) return
      event.stopPropagation()
      open({ anchor, text }, event.currentTarget, button.current)
    }}>
    <ParentAnchor.Provider value={anchor}>{children}</ParentAnchor.Provider>
    {Tag === 'tr' ? <td>{prompt}</td> : prompt}
    {Tag === 'li' && thread}
  </Tag>
  if (!thread || Tag === 'li') return block
  return <>{block}{Tag === 'tr' ? <tr className={styles.threadRow}>
    <td colSpan={Children.count(children) + 1}>{thread}</td>
  </tr> : thread}</>
}

function InlineComments({ comments, version }: { comments: CollabComment[], version: number }) {
  const view = useSession()
  const id = useId()
  const [open, setOpen] = useState(true)
  return <section id={id} className={styles.thread} data-inline-comments aria-label={t('{0} 条批注', comments.length)}>
    {comments.map((comment, index) => {
      if (!open && index > 0) return null
      const actor = view.actors.find(item => item.id === comment.actorId)
      const date = new Date(comment.createdAt)
      return <div key={index}>
        <div className={styles.byline}>
          {actor && <MemberAvatar actor={actor} size={24} />}
          <strong>{actorName(view, comment.actorId)}</strong>
          <Tip content={date.toLocaleString()}><time dateTime={comment.createdAt}>{time(date)}</time></Tip>
          <span>· v{version}</span>
          {index === 0 && <Button size="xs" variant="ghost" aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('收起') : t('展开')}
          </Button>}
        </div>
        {open && <p>{comment.text}</p>}
      </div>
    })}
  </section>
}

export function DocumentBody({ doc, annotate, review }: { doc: CollabDoc, annotate: boolean, review: (draft: PendingComment) => void }) {
  const view = useSession()
  const [selected, setSelected] = useState<Selection>()
  const trigger = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLButtonElement>(null)
  const lines = doc.markdown.split('\n')
  const threads = new Map<string, CollabComment[]>()
  for (const item of view.session.comments) {
    if (item.docId !== doc.id) continue
    const thread = threads.get(item.anchor)
    if (thread) thread.push(item)
    else threads.set(item.anchor, [item])
  }

  function open(target: Selection, source: HTMLElement, button: HTMLButtonElement | null) {
    trigger.current = source
    returnFocus.current = button
    setSelected(target)
  }

  return <div className={styles.markdown}>
    <AnnotationContext.Provider value={{ lines, threads, version: doc.version, annotate, open }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={markdownComponents}>{doc.markdown}</ReactMarkdown>
    </AnnotationContext.Provider>
    <PopoverContent triggerRef={trigger} restoreFocus={returnFocus} isOpen={!!selected}
      onOpenChange={next => { if (!next) setSelected(undefined) }}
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
    <strong>{t('批注')} · {/^[0-9]+$/.test(target.anchor) ? t('第 {0} 行', target.anchor) : target.anchor}</strong>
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
