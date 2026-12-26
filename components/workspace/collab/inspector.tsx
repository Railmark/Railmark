import { useState } from 'react'
import { FileText, Image, Paperclip, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { openExternalUrl } from '@/lib/cloud/runtime'
import type { CollabSession } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
import { useSession, type Drawer } from './context'
import { WorkActivity } from './activity'
import styles from './inspector.module.scss'

export function Inspector() {
  const { drawer, setDrawer, island } = useSession()
  const head = <div className={styles.head}>
    <Tabs value={drawer} onValueChange={value => setDrawer(value as Drawer)}>
      <TabsList aria-label={t('动态与资料')}>
        <TabsTrigger value="activity">{t('工作动态')}</TabsTrigger>
        <TabsTrigger value="library">{t('资料库')}</TabsTrigger>
      </TabsList>
    </Tabs>
    <Button variant="ghost" size="icon-xs" title={t('收起右侧抽屉')} onClick={() => setDrawer()}><X /></Button>
  </div>
  const body = drawer === 'activity' ? <WorkActivity /> : <Library />
  return island ? <FloatingInspectorTray fillHeight flush className={styles.inspector} header={head}
    ariaLabel={t('动态与资料')}>{body}</FloatingInspectorTray> :
    <aside className={styles.inspector} aria-label={t('动态与资料')}>
      {head}
      <ScrollArea className="flex-1">{body}</ScrollArea>
    </aside>
}

type Asset = CollabSession['assets'][number]

function Library() {
  const { session, openDoc } = useSession()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState<Asset>()
  const search = query.trim().toLowerCase()
  const docs = session.docs.filter(doc => (filter === 'all' || filter === 'page')
    && (doc.title + ' v' + doc.version + ' ' + doc.summary).toLowerCase().includes(search))
  const assets = session.assets.filter(asset => (filter === 'all' || filter === asset.kind)
    && asset.name.toLowerCase().includes(search))
  return <div className={styles.list}>
    <Input type="search" aria-label={t('搜索资料')} placeholder={t('搜索资料')} value={query}
      onChange={event => setQuery(event.target.value)} className="h-8 rounded-full text-xs" />
    <Tabs value={filter} onValueChange={setFilter}>
      <TabsList className="w-full" aria-label={t('资料筛选')}>
        <TabsTrigger className="flex-1 px-1 text-xs" value="all">{t('全部')}</TabsTrigger>
        <TabsTrigger className="flex-1 px-1 text-xs" value="page">{t('页面')}</TabsTrigger>
        <TabsTrigger className="flex-1 px-1 text-xs" value="image">{t('截图证据')}</TabsTrigger>
        <TabsTrigger className="flex-1 px-1 text-xs" value="file">{t('文件')}</TabsTrigger>
      </TabsList>
    </Tabs>
    {docs.map(doc => <Button variant="ghost" className={styles.item} key={doc.id} onClick={() => openDoc(doc)}>
      <FileText size={16} /><span className="min-w-0 flex-1">
        <strong className="block truncate">{doc.title} v{doc.version}</strong>
        <span className="block truncate text-xs text-muted">{doc.summary}</span>
      </span>
    </Button>)}
    {assets.map(asset => <Button variant="ghost" className={styles.item} key={asset.url}
      onClick={() => {
        if (asset.kind === 'image') setPreview(asset)
        else if (/^https?:\/\//i.test(asset.url)) void openExternalUrl(asset.url)
      }}>
      {asset.kind === 'image' ? <Image size={16} /> : <Paperclip size={16} />}
      <span className="truncate">{asset.name}</span>
    </Button>)}
    {docs.length === 0 && assets.length === 0 && <p className="p-5 text-center text-xs text-muted">{t('未找到匹配的资料')}</p>}
    <Dialog open={!!preview} onOpenChange={open => { if (!open) setPreview(undefined) }}>
      <DialogContent aria-label={preview?.name} className={styles.lightbox}>
        {preview && <img src={preview.url} alt={preview.name} className="max-h-[80dvh] w-full object-contain" />}
      </DialogContent>
    </Dialog>
  </div>
}
