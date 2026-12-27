import { useEffect, useRef, useState } from 'react'
import { FileText, Paperclip, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { acceptedFiles, attachmentLanguage, metadata } from '@/lib/collab/attachment'
import { maxComposerFiles } from '@/lib/collab/composer-files'
import { t } from '@/lib/i18n'
import { RoomFileText } from './room-file-text'
import { FileConsultHint, FileExcerpt, FileOptions } from './composer-file-options'
import type { FileScope } from './composer-file-scope'
import type { ComposerFiles } from './use-composer-files'
import styles from './composer.module.scss'

type Transfer = {
  files: ArrayLike<File>
  items: ArrayLike<Pick<DataTransferItem, 'kind' | 'getAsFile'>>
  types: readonly string[]
}

export function composerFileEvents(files: ComposerFiles) {
  function add(event: { preventDefault(): void }, data: Transfer) {
    const selected = Array.from(data.files)
    if (!selected.length) {
      for (const item of Array.from(data.items)) {
        const file = item.kind === 'file' && item.getAsFile()
        if (file) selected.push(file)
      }
    }
    if (!selected.length && !data.types.includes('Files')) return
    event.preventDefault()
    if (files.allowed && !files.busy && selected.length) files.add(selected)
  }

  return {
    onDragOver(event: { preventDefault(): void, dataTransfer: DataTransfer }) {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = files.allowed && !files.busy ? 'copy' : 'none'
    },
    onDrop: (event: { preventDefault(): void, dataTransfer: Transfer }) => add(event, event.dataTransfer),
    onPaste: (event: { preventDefault(): void, clipboardData: Transfer }) => add(event, event.clipboardData),
  }
}

export function UploadFile({ files }: { files: ComposerFiles }) {
  const input = useRef<HTMLInputElement>(null)
  if (!files.allowed) return null
  const full = files.items.length >= maxComposerFiles
  return <>
    <input ref={input} hidden type="file" accept={acceptedFiles} multiple onChange={event => {
      const selected = Array.from(event.target.files ?? [])
      event.target.value = ''
      if (selected.length) files.add(selected)
    }} />
    <Button size="icon-sm" variant="ghost" aria-label={t('上传附件')} disabled={files.busy || full}
      tooltip={full ? t('每次最多添加 8 个附件') : [
        t('可拖放或粘贴附件，最多 {0} 个', maxComposerFiles),
        t('图片、文档、Markdown、源码及配置文件 · 每个文件最多 2 MB，文本最多 10 万字符'),
      ].join(' · ')}
      onClick={() => input.current?.click()}><Paperclip /></Button>
  </>
}

export function ComposerFileTray({ files, canAuthorize, scope }: {
  files: ComposerFiles, canAuthorize?: boolean, scope?: FileScope
}) {
  if (!files.items.length && !files.error) return null
  const text = files.items.some(item => item.preview?.text)
  const image = files.items.some(item => item.preview?.image)
  return <ScrollArea className={styles.files} viewportProps={{ tabIndex: 0 }}>
    {!!files.items.length && <>
      <div className="grid gap-2">
        {files.items.map(item => <PendingFile key={item.id} item={item} files={files} scope={scope} />)}
      </div>
      <p className="mt-2 text-xs text-muted wrap-anywhere">
        {!scope?.selection && <>
          {fileScope(image)}
          {canAuthorize && text && <span className="block">{t('发送后可在附件预览中授权本节点读取选段')}</span>}
          {canAuthorize && image && <span className="block">{t('发送后可在附件预览中授权本节点读取图片说明')}</span>}
        </>}
        {scope && <FileConsultHint scope={scope} />}
      </p>
    </>}
    {files.error && <p role="alert" className="wrap-anywhere text-xs text-danger">{files.error}</p>}
  </ScrollArea>
}

function fileScope(image: boolean) {
  return image ? t('群成员可下载附件。图片会转换为 PNG，附件不会自动交给 Bot 读取。')
    : t('群成员可下载原文件。不会自动交给 Bot 读取。')
}

function PendingFile({ item, files, scope }: {
  item: ComposerFiles['items'][number], files: ComposerFiles, scope?: FileScope
}) {
  const { file, preview, error } = item
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!preview?.image) return
    const image = URL.createObjectURL(preview.image)
    setUrl(image)
    return () => URL.revokeObjectURL(image)
  }, [preview?.image])

  return <div className="flex min-w-0 items-center gap-1 rounded-xl border border-(--border-subtle) bg-surface-secondary p-1">
    <Button variant="ghost" size="sm" className="h-auto min-w-0 flex-1 justify-start px-1 py-1 text-start"
      aria-label={t('预览附件 {0}', file.name)} disabled={!preview} onClick={() => setOpen(true)}>
      {url ? <img src={url} alt="" className="size-9 shrink-0 rounded-md object-cover" />
        : <FileText className="shrink-0 text-muted" />}
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate">{file.name}</span>
        {error ? <span role="alert" className="wrap-anywhere whitespace-normal text-xs text-danger">{error}</span>
          : <span className="text-xs text-muted whitespace-normal">
            {Math.ceil(file.size / 1024)} KB · {preview ? t('待发送') : t('正在解析附件')}
          </span>}
      </span>
    </Button>
    {scope && files.items.length === 1
      ? <FileOptions scope={scope} disabled={files.busy} preview={() => setOpen(true)} />
      : <span className="shrink-0 text-xs text-(--accent-soft-foreground)">{t('发到群聊')}</span>}
    <Button variant="ghost" size="icon-xs" className="shrink-0" aria-label={t('移除附件 {0}', file.name)}
      disabled={files.busy || scope?.sending} onClick={() => files.remove(item.id)}><X /></Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg" scroll="inside">
        <DialogHeader><DialogTitle className="wrap-anywhere">{file.name}</DialogTitle></DialogHeader>
        {open && <DialogBody className="grid grid-cols-1 gap-3">
          {scope?.selection ? <>
            <div className="text-xs text-muted"><FileConsultHint scope={scope} /></div>
            {scope.selection.content && <>
              <strong className="text-sm">{t('查看咨询内容')}</strong>
              <RoomFileText text={scope.message ?? scope.selection.content} />
            </>}
            {scope.selection.mode === 'excerpt' && preview?.text && !scope.locked &&
              <FileExcerpt text={preview.text} language={attachmentLanguage(metadata(file).format)}
                scope={scope} close={() => setOpen(false)} />}
          </> : <>
            <p className="text-xs text-muted">{fileScope(!!preview?.image)}</p>
            {url && <img src={url} alt={file.name} className="max-h-[45vh] object-contain" />}
            {preview?.text && <RoomFileText text={preview.text} language={attachmentLanguage(metadata(file).format)} />}
          </>}
        </DialogBody>}
      </DialogContent>
    </Dialog>
  </div>
}
