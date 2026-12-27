import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Copy, Download, GitCompareArrows, MessageSquareText, MessagesSquare, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { OptionSelect } from '@/components/ui/option-select'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { CollabDoc } from '@/lib/collab/types'
import { messageText } from '@/lib/collab/message-text'
import { t } from '@/lib/i18n'
import { actorName, latestDoc, useSession } from './context'
import { Composer } from './composer'
import { RoomFile } from './room-files'
import { Reader } from './reader'
import { commentKey, type PendingComment } from './annotations'
import { entryId } from './mentions'
import { readDraft, writeDraft } from './drafts'
import { QueueToggle } from './session-queue'
import styles from './canvas.module.scss'

export function Canvas({ doc }: { doc: CollabDoc }) {
  const view = useSession()
  const { session, openDoc, comparison, back, drawer, setDrawer } = view
  const versions = session.docs.filter(item => item.kind === doc.kind).sort((a, b) => b.version - a.version)
  const latest = latestDoc(session, doc.kind)
  const base = comparison ?? versions[versions.indexOf(doc) + 1]
  const [copy, setCopy] = useState('')
  const [annotate, setAnnotate] = useState(false)
  const [pending, setPending] = useState<PendingComment>()
  const comments = session.comments.filter(comment => comment.docId === doc.id)

  async function copyMarkdown() {
    try {
      await copyToClipboard(doc.markdown)
      setCopy(t('已复制'))
    } catch {
      setCopy(t('复制失败'))
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([doc.markdown], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.download = [session.requirementKey, doc.title, 'v' + doc.version].join('-').replace(/[\\/:*?"<>|]/g, '_') + '.md'
    link.href = url
    link.click()
    requestAnimationFrame(() => URL.revokeObjectURL(url))
  }

  useEffect(() => setCopy(''), [doc.id])

  return <section className={styles.canvas} aria-label={doc.title}>
    <header className={styles.toolbar}>
      <div className={styles.tabs}>
        <QueueToggle />
        <Button size="sm" data-canvas-back variant="secondary" onClick={() => back()}><ArrowLeft />{view.deliveryOpen ? t('返回交付记录') : t('返回对话')}</Button>
        {(['requirement', 'plan', 'report'] as const).map(kind => {
          const item = latestDoc(session, kind)
          if (!item) return null
          return <Button key={kind} size="sm" aria-pressed={doc.kind === kind} variant="ghost"
            title={doc.kind === kind ? doc.title : item.title} onClick={() => openDoc(item)}>
            <span className="truncate">{doc.kind === kind ? doc.title : item.title}</span>
          </Button>
        })}
      </div>
      <div className={styles.actions}>
        <OptionSelect value={doc.id} aria-label={t('切换版本')} className={styles.versions}
          options={versions.map(item => ({ value: item.id, label: 'v' + item.version }))}
          onChange={value => { const next = versions.find(item => item.id === value); if (next) openDoc(next) }} />
        <Button size="sm" variant={comparison ? 'secondary' : 'ghost'} aria-pressed={!!comparison} disabled={!base}
          onClick={() => openDoc(doc, comparison ? undefined : base)}><GitCompareArrows />{t('对比差异')}</Button>
        <Button size="icon-sm" variant={annotate ? 'secondary' : 'ghost'} aria-pressed={annotate}
          aria-label={t('批注')} title={comments.length ? t('{0} 条批注', comments.length) : t('批注')}
          disabled={!!comparison} onClick={() => setAnnotate(!annotate)}><MessageSquareText /></Button>
        <Button size="icon-sm" variant="ghost" aria-label={t('复制 Markdown')} title={t('复制 Markdown')} onClick={copyMarkdown}><Copy /></Button>
        <Button size="icon-sm" variant="ghost" aria-label={t('导出 .md')} title={t('导出 .md')} onClick={download}><Download /></Button>
        <Button size="icon-sm" variant="ghost" aria-label={t('动态与资料')} title={t('动态与资料')} aria-expanded={!!drawer}
          onClick={() => setDrawer(drawer ? undefined : 'library')}><MessagesSquare /></Button>
      </div>
    </header>
    {copy && <p role="status" className="px-4 py-1 text-xs">{copy}</p>}
    {doc.id !== latest.id && <div className={styles.updated}>
      <span>{t('文档已更新至 v{0}', latest.version)}</span>
      <Button size="xs" variant="secondary" onClick={() => openDoc(latest, doc)}>{t('查看差异')}</Button>
      <Button size="xs" onClick={() => openDoc(latest)}>{t('打开最新版')}</Button>
    </div>}
    {pending && comparison?.id === pending.doc.id && <MoveDraft draft={pending} doc={doc} clear={() => setPending(undefined)} />}
    <Reader key={doc.id} doc={doc} annotate={annotate} commentCount={comments.length} review={setPending} />
    <ChatDock />
  </section>
}

function MoveDraft({ draft, doc, clear }: { draft: PendingComment, doc: CollabDoc, clear: () => void }) {
  const view = useSession()
  const { anchor, text } = draft.target
  const lines = doc.markdown.split('\n')
  const next = entryId(text) ? lines.find(line => entryId(line) === anchor) : lines[Number(anchor) - 1]
  const key = commentKey(view.myActorId, doc, anchor)
  const valid = next && (entryId(text) || next === text)
  const conflict = readDraft(key)
  function discard() {
    writeDraft(draft.key, '')
    clear()
  }
  return <div className={styles.updated}>
    <span className="max-w-full truncate">{anchor} · {draft.text}</span>
    {!valid && <span>{t('原文已变化，请重新选择批注位置')}</span>}
    <Button size="xs" variant="ghost" onClick={discard}>{t('放弃批注')}</Button>
    <Button size="xs" disabled={!valid || !!conflict || view.busy || view.readOnly}
      onClick={() => {
        writeDraft(key, draft.text)
        discard()
        view.openDoc(doc, undefined, anchor)
      }}>{t('附到新版')}</Button>
  </div>
}

function ChatDock() {
  const view = useSession()
  const files = view.room?.messages.filter(message => message.kind === 'file').slice(-4) ?? []
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const messages = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = messages.current
    if (open && el) el.scrollTop = el.scrollHeight
  }, [open, view.session.messages.length, files.at(-1)?.id])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return <aside className={styles.dock} aria-label={t('悬浮对话栏')} onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing &&
      event.currentTarget.contains(event.target as Node)) close()
  }}>
    <div className={styles.chat} data-open={open} inert={!open}>
      <div className="flex items-center gap-2 px-3 py-2">
        <strong className="truncate">{view.session.name}</strong>
        <Button size="icon-xs" variant="ghost" className="ml-auto" title={t('关闭')} onClick={close}><X /></Button>
      </div>
      <ScrollArea className={styles.recent} viewportProps={{ ref: messages, tabIndex: 0 }}>
        {view.session.messages.slice(-4).map(message => <div key={message.id} className={styles.message}>
          <strong>{actorName(view, message.actorId)}</strong>
          <p>{messageText(message)}</p>
        </div>)}
        {files.map(message => <div key={message.id} className={styles.message}>
          <strong>{actorName(view, message.actorId)}</strong>
          <RoomFile message={message} />
        </div>)}
      </ScrollArea>
      <Composer dock />
    </div>
    <Button ref={trigger} className={styles.trigger} variant="secondary" onClick={() => setOpen(!open)} aria-expanded={open}>
      <MessagesSquare /><span className="truncate">{view.session.name}</span>
    </Button>
  </aside>
}
