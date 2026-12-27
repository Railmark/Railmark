import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, FileText, Image, Paperclip, Search } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { openExternalUrl } from '@/lib/cloud/runtime'
import type { CollabDoc, CollabSession } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { localizedDateFormat } from '@/lib/i18n/format'
import { time, useSession } from './context'
import { GroupRecords } from './group-records'
import { RoomFile } from './room-files'
import { imageFormats } from '@/lib/collab/attachment'
import { TraceRecords } from './trace-records'
import { NodeRecords } from './node-records'
import styles from './inspector.module.scss'
import canvas from './canvas.module.scss'

type Asset = CollabSession['assets'][number]
const calendarDate = localizedDateFormat({ year: 'numeric', month: 'numeric', day: 'numeric' })

function groupDocs(docs: CollabDoc[], search: string) {
  const groups = new Map<string, CollabDoc[]>()
  const today = new Date().toDateString()
  const filtered = docs.filter(doc => [doc.title, 'v' + doc.version, doc.summary, doc.markdown]
    .some(value => value.toLowerCase().includes(search)))
  for (const doc of filtered.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
    const date = new Date(doc.createdAt)
    const day = date.toDateString() === today ? t('今天') : calendarDate(date)
    const rows = groups.get(day) ?? []
    rows.push(doc)
    groups.set(day, rows)
  }
  return groups
}

export function Library() {
  const { session, openDoc, room } = useSession()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [image, setImage] = useState<Asset>()
  const [docId, setDocId] = useState<string>()
  const viewport = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const origin = useRef<{ button: HTMLButtonElement, top: number } | null>(null)
  const search = query.trim().toLowerCase()
  const doc = session.docs.find(item => item.id === docId)
  const groups = useMemo(() => groupDocs(session.docs, search), [session.docs, search])
  const assets = session.assets.filter(asset => (filter === 'all' || filter === asset.kind)
    && asset.name.toLowerCase().includes(search))
  const showDocs = filter === 'all' || filter === 'page'
  const files = room?.messages.filter(m => m.attachment && m.text.toLowerCase().includes(search) &&
    (filter === 'all' || filter === (imageFormats.includes(m.attachment.format) ? 'image' : 'file'))) ?? []

  useLayoutEffect(() => {
    if (doc) back.current?.focus({ preventScroll: true })
    else if (origin.current && viewport.current) {
      viewport.current.scrollTop = origin.current.top
      const trigger = origin.current.button
      const target = trigger.isConnected ? trigger : viewport.current
      target.focus({ preventScroll: true })
      origin.current = null
    }
  }, [doc?.id])

  return <>
    <div className={styles.library} hidden={!!doc}>
      <label className={styles.search}>
        <Search size={14} />
        <Input type="search" aria-label={t('搜索资料')} placeholder={t('搜索资料名称或内容')} value={query}
          onChange={event => setQuery(event.target.value)} />
      </label>
      <Tabs className={styles.filters} value={filter} onValueChange={setFilter}>
        <TabsList aria-label={t('资料筛选')}>
          <TabsTrigger value="all">{t('全部')}</TabsTrigger>
          <TabsTrigger value="page">{t('文档')}</TabsTrigger>
          <TabsTrigger value="file">{t('文件')}</TabsTrigger>
          <TabsTrigger value="image">{t('截图')}</TabsTrigger>
          <TabsTrigger value="trace">{t('追溯')}</TabsTrigger>
          <TabsTrigger value="records">{t('记录')}</TabsTrigger>
          {session.messages.some(item => item.nodeOutput || item.delivery) && <TabsTrigger value="outputs">{t('产物')}</TabsTrigger>}
        </TabsList>
      </Tabs>
      <ScrollArea className="flex-1" key={filter + ':' + search} viewportProps={{ ref: viewport, tabIndex: 0 }}>
        <div className={styles.results}>
          {filter === 'trace' && <TraceRecords search={search} />}
          {filter === 'records' && <GroupRecords search={search} />}
          {filter === 'outputs' && <NodeRecords search={search} />}
          {showDocs && Array.from(groups, ([day, docs]) => <section key={day}>
            <h4>{day}</h4>
            {docs.map(item => <Button variant="ghost" className={styles.item} key={item.id} onClick={event => {
              origin.current = { button: event.currentTarget, top: viewport.current?.scrollTop ?? 0 }
              setDocId(item.id)
            }}>
              <FileText size={16} />
              <span>{item.title} · v{item.version}</span>
              <time>{time(new Date(item.createdAt))}</time><ChevronRight size={13} />
            </Button>)}
          </section>)}
          {files.map(message => <RoomFile key={message.id} message={message} />)}
          {!!assets.length && <section>
            <h4>{t('未标注时间')}</h4>
            {assets.map(asset => <Button variant="ghost" className={styles.item} key={asset.url}
              disabled={asset.kind === 'file' && !/^https?:\/\//i.test(asset.url)}
              onClick={() => {
                if (asset.kind === 'image') setImage(asset)
                else if (/^https?:\/\//i.test(asset.url)) void openExternalUrl(asset.url)
              }}>
              {asset.kind === 'image' ? <Image size={16} /> : <Paperclip size={16} />}
              <span>{asset.name}</span><ChevronRight size={13} />
            </Button>)}
          </section>}
          {filter !== 'records' && filter !== 'outputs' && filter !== 'trace' && (!showDocs || !groups.size) && !assets.length && !files.length &&
            <p className="p-5 text-center text-xs text-muted">{t('未找到匹配的资料')}</p>}
        </div>
      </ScrollArea>
    </div>
    {doc && <section className={styles.preview} onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
      event.stopPropagation()
      setDocId(undefined)
    }}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button variant="ghost" size="xs" ref={back} className={styles.back} onClick={() => setDocId(undefined)}>
          <ArrowLeft />{t('返回资料列表')}
        </Button>
        <Button variant="secondary" size="xs" onClick={() => openDoc(doc)}>{t('打开画布')}</Button>
      </div>
      <ScrollArea className="flex-1" viewportProps={{ tabIndex: 0 }}>
        <article className={canvas.markdown}>
          <h3>{doc.title} · v{doc.version}</h3>
          <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
            table: ({ children }) => <ScrollViewport orientation="horizontal" tabIndex={0}><table>{children}</table></ScrollViewport>,
            img: ({ alt }) => <span>{alt}</span>,
            a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
          }}>{doc.markdown || doc.summary}</ReactMarkdown>
        </article>
      </ScrollArea>
    </section>}
    <Dialog open={!!image} onOpenChange={open => { if (!open) setImage(undefined) }}>
      <DialogContent aria-label={image?.name} className={styles.lightbox}>
        {image && <img src={image.url} alt={image.name} className="max-h-[80dvh] w-full object-contain" />}
      </DialogContent>
    </Dialog>
  </>
}
