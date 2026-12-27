import { useEffect, useState } from 'react'
import { Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { attachmentLanguage, excerpt, maxExcerpt, previewAttachment } from '@/lib/collab/attachment'
import { canGrant, fileGrant } from '@/lib/collab/interventions'
import { commitIntervention } from '@/lib/collab/intervention-store'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { actorName, currentStage, useSession } from './context'
import { RoomFileText } from './room-file-text'
import type { RoomMessage } from './rooms'

export function RoomFile({ message }: { message: RoomMessage }) {
  const { room, session } = useSession()
  const stage = currentStage(session)
  const target = JSON.stringify([session.id, session.stageIndex, stage?.id, stage?.actorId])
  const [opened, setOpened] = useState<string>()
  const open = !!room?.isMember && opened === target
  useEffect(() => { if (!open) setOpened(undefined) }, [open])
  if (!message.attachment) return null
  return <>
    <Button variant="ghost" size="sm" className="max-w-full" disabled={!room?.isMember} onClick={() => setOpened(target)}>
      <Paperclip /><span className="truncate">{message.attachment.name}</span>
      <span className="shrink-0 text-xs text-muted">{Math.ceil(message.attachment.size / 1024)} KB</span>
    </Button>
    <Dialog open={open} onOpenChange={value => setOpened(value ? target : undefined)}>
      <DialogContent size="lg" scroll="inside">
        <DialogHeader><DialogTitle className="wrap-anywhere">{message.attachment.name}</DialogTitle></DialogHeader>
        {open && <Preview message={message} />}
      </DialogContent>
    </Dialog>
  </>
}

function Preview({ message }: { message: RoomMessage }) {
  const view = useSession()
  const { session, room, roomData, myActorId, actors } = view
  const [preview, setPreview] = useState<{ text?: string, language?: string, image?: string, url: string }>()
  const [selected, setSelected] = useState('')
  const [describing, setDescribing] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const stage = currentStage(session)
  const grant = fileGrant(session, message.id)
  const canShare = room && !view.readOnly && canGrant(session, actors, myActorId, room)
  const disabled = view.offline || view.busy || busy
  useEffect(() => {
    if (canShare && !grant) return
    setSelected('')
    setDescribing(false)
  }, [canShare, grant])

  useEffect(() => {
    let closed = false
    let url = ''
    async function read() {
      try {
        const file = await roomData!.readFile(session.id, message)
        const result = await previewAttachment(file, 'stored')
        if (closed) return
        url = URL.createObjectURL(result.image ?? file)
        const language = attachmentLanguage(message.attachment!.format)
        setPreview({ text: result.text, language, image: result.image && url, url })
      } catch { if (!closed) setError(t('无法处理附件')) }
    }
    void read()
    return () => { closed = true; if (url) URL.revokeObjectURL(url) }
  }, [session.id, message.id])

  function select(text: string) {
    setError('')
    if (!text.trim()) return setSelected('')
    try { setSelected(excerpt(text)) }
    catch (e) {
      setSelected('')
      setError(readableError(e))
    }
  }

  async function change(kind: 'grant' | 'revoke') {
    if (!room || disabled) return
    setError('')
    setBusy(true)
    try { await commitIntervention(session, room, { kind, roomId: message.id, text: selected }) }
    catch (e) { setError(readableError(e)) }
    finally { setBusy(false) }
  }

  return <DialogBody className="grid grid-cols-1 gap-3">
    {!preview && !error && <p role="status">{t('正在解析附件')}</p>}
    {preview && <>
      <a className="text-sm text-(--board-link)" href={preview.url} download={message.attachment!.name}>{t('下载附件')}</a>
      {preview.image && <img alt={message.text} src={preview.image} className="max-h-[45vh] object-contain" />}
      {preview.text && <RoomFileText text={preview.text} language={preview.language}
        onSelect={canShare && !grant ? select : undefined} />}
      {canShare && !grant && !selected && !describing && (preview.image ?
        <Button size="sm" variant="ghost" className="justify-self-start" disabled={disabled}
          onClick={() => setDescribing(true)}>{t('填写图片说明')}</Button> :
        <p className="text-xs text-muted">{t('选中文字后，可授权当前 Bot 读取选段。')}</p>)}
      {canShare && (grant || selected || describing) && <div className="grid gap-2 border-t border-(--border-subtle) pt-3">
        <strong className="wrap-anywhere text-xs font-medium text-muted">
          {t('仅授权给「{0}」的 {1}', stage?.title, actorName(view, stage?.actorId))}
        </strong>
        {grant ? <>
          <p className="whitespace-pre-wrap wrap-anywhere text-sm">{grant.text}</p>
          {grant.actorId === myActorId && <Button size="sm" variant="outline" disabled={disabled}
            onClick={() => change('revoke')}>{t('撤回附件授权')}</Button>}
        </> : <>
          {describing ? <Textarea aria-label={t('填写图片说明')} autoFocus rows={2} maxLength={maxExcerpt}
            value={selected} placeholder={t('填写图片说明')} onChange={e => setSelected(e.target.value)} /> :
            <ScrollArea className="max-h-24" viewportProps={{ className: 'max-h-24', tabIndex: 0 }}>
              <blockquote className="whitespace-pre-wrap wrap-anywhere border-s-2 border-(--board-selected-edge) ps-3 text-sm">
                {selected}
              </blockquote>
            </ScrollArea>}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={disabled || !selected.trim() || selected.length > maxExcerpt}
              onMouseDown={event => event.preventDefault()} onClick={() => change('grant')}>
              {describing ? t('授权本节点读取图片说明') : t('授权本节点读取选段')}
            </Button>
            {describing && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
              setDescribing(false)
              select('')
            }}>{t('取消')}</Button>}
          </div>
        </>}
      </div>}
    </>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </DialogBody>
}

export function PendingMessages() {
  const { session, roomData } = useSession()
  const queue = roomData?.outbox.filter(item => item.sessionId === session.id) ?? []
  if (!queue.length) return null
  return <ScrollArea className="max-h-28" viewportProps={{ className: 'max-h-28' }}>
    {queue.map(({ action, error }) => <div className="flex items-center gap-2 text-xs text-muted" key={action.data.id}>
      <span>{error || t('待发送')}</span>
      <span className="min-w-0 flex-1 truncate">{action.data.text}</span>
      <Button size="xs" variant="ghost" onClick={() => roomData?.retry(action.data.id)}>{t('重试')}</Button>
      <Button size="xs" variant="ghost" onClick={() => roomData?.discard(action.data.id)}>{t('取消发送')}</Button>
    </div>)}
  </ScrollArea>
}
