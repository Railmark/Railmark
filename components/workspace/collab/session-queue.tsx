import { useEffect, useRef, useState } from 'react'
import { Chip } from '@heroui/react/chip'
import { Pencil, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ScrollArea } from '@/components/ui/scroll-area'
import { PopoverContent, PopoverTitle } from '@/components/ui/popover'
import type { CollabSession } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { SeamlessPaneToggle } from '../shared/list-detail-split'
import { actorName, currentStage, date, statusLabel, useWorkspace } from './context'
import styles from './layout.module.scss'

export function QueueToggle() {
  const { pane, openQueue } = useWorkspace()
  if (!pane.desktop) return <Button variant="ghost" size="xs" onClick={openQueue} aria-label={t('打开会话列表')}>{t('会话')}</Button>
  return pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null
}

export function SessionQueue({ close }: { close: () => void }) {
  const view = useWorkspace()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(view.session?.status === 'completed' ? 'archived' : 'active')
  const [editing, setEditing] = useState<string>()
  const [menu, setMenu] = useState<string>()
  const menuRef = useRef<HTMLElement>(null)
  const key = query.trim().toLowerCase()
  const rows = view.sessions.filter(session => {
    if (filter === 'decision' && session.gate?.ownerActorId !== view.myActorId) return false
    if (filter === 'decision' && session.status !== 'blocked') return false
    if ((filter === 'archived') !== (session.status === 'completed')) return false
    return (session.name + ' ' + session.requirementKey).toLowerCase().includes(key)
  })

  function choose(id: string) {
    view.select(id)
    close()
  }

  return <aside className={styles.queue} aria-label={t('会话目录')}>
    <div className={styles.top}>
      <strong className="mr-auto">{t('协作空间')}</strong>
      <Button size="xs" variant="secondary" onClick={view.openPool}><Plus />{t('新协作')}</Button>
      {view.pane.desktop ? <SeamlessPaneToggle pane={view.pane} /> :
        <Button size="icon-xs" variant="ghost" title={t('关闭')} onClick={close}><X /></Button>}
    </div>
    <div className={styles.search}>
      <Input type="search" aria-label={t('搜索会话')} placeholder={t('搜索会话或需求编号')} value={query}
        onChange={event => setQuery(event.target.value)} className="h-8 rounded-full text-xs" />
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList aria-label={t('会话筛选')} className="w-full">
          <TabsTrigger className="flex-1 px-1 text-xs" value="active">{t('进行中')}</TabsTrigger>
          <TabsTrigger className="flex-1 px-1 text-xs" value="decision">{t('待我拍板')}</TabsTrigger>
          <TabsTrigger className="flex-1 px-1 text-xs" value="archived">{t('已归档')}</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
    <ScrollArea className={styles.list} viewportProps={{ className: styles.listBody, 'aria-label': t('会话列表') }}>
      {rows.map(session => {
        const stage = currentStage(session)
        const selected = view.session?.id === session.id
        const tone = { blocked: 'warning', running: 'success', completed: 'default', failed: 'danger' } as const
        return <div key={session.id} className={styles.item} data-selected={selected}
          onContextMenu={event => {
            if (view.readOnly) return
            event.preventDefault()
            menuRef.current = event.currentTarget
            setMenu(session.id)
          }}>
          <div className="flex items-center gap-1">
            {editing === session.id ? <RenameInput session={session} done={() => setEditing(undefined)} /> :
              <Button variant="ghost" className={styles.name} aria-current={selected}
                onClick={() => choose(session.id)}
                onDoubleClick={() => { if (!view.readOnly) setEditing(session.id) }}>
                <span className="truncate" title={session.name}>{session.name}</span>
              </Button>}
            <Chip size="sm" variant="soft" color={tone[session.status]}>
              <Chip.Label className="text-[11px]">{statusLabel(session, view.myActorId)}</Chip.Label>
            </Chip>
          </div>
          <button type="button" className={styles.meta} onClick={() => choose(session.id)}>
            <span className="truncate font-mono text-(--board-link)">{session.requirementKey}</span>
            <span className="flex-1 truncate text-start">{stage && actorName(view, stage.actorId)}</span>
            <time>{date(new Date(session.updatedAt))}</time>
          </button>
        </div>
      })}
      {!rows.length && <p className="p-5 text-center text-xs text-muted">{t('当前筛选下暂无会话')}</p>}
    </ScrollArea>
    <PopoverContent isOpen={!!menu} triggerRef={menuRef} onOpenChange={open => { if (!open) setMenu(undefined) }}
      side="bottom" align="start">
      <PopoverTitle className="sr-only">{t('重命名会话')}</PopoverTitle>
      <Button variant="ghost" size="xs" onClick={() => { setEditing(menu); setMenu(undefined) }}>
        <Pencil />{t('重命名会话')}
      </Button>
    </PopoverContent>
  </aside>
}

export function RenameInput({ session, done }: { session: CollabSession, done: () => void }) {
  const view = useWorkspace()
  const [name, setName] = useState(session.name)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  async function commit() {
    if (saving) return
    if (!name.trim() || name.trim() === session.name) return done()
    setSaving(true)
    try {
      await view.rename(session.id, name.trim())
      done()
    } catch {
      setSaving(false)
      input.current?.focus()
    }
  }

  return <Input ref={input} aria-label={t('重命名会话')} value={name} readOnly={saving}
    onChange={event => setName(event.target.value)} onBlur={commit}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') { event.stopPropagation(); done() }
      if (event.key === 'Enter') { event.preventDefault(); void commit() }
    }}
    className="h-7 min-w-0 flex-1 rounded-full px-2 text-xs" />
}
