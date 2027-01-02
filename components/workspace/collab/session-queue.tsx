import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Dropdown } from '@heroui/react/dropdown'
import { Archive, ArchiveRestore, BellOff, Ellipsis, Pencil, Pin, PinOff, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { renderScrollViewport, ScrollArea } from '@/components/ui/scroll-area'
import type { CollabSession, CollabView } from '@/lib/collab/types'
import { effectivePreferences, filtersForSession, isArchived, queueKey, queueResults, queueRows, readPreferences, savePreference } from '@/lib/collab/queue-preferences'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import { SeamlessPaneToggle } from '../shared/list-detail-split'
import { useHasWorkspaceHeader } from '../shell/workspace-header-layout'
import { actorName, currentStage, date, statusLabel, time, useWorkspace } from './context'
import { GroupAvatar } from './group-avatar'
import { NewCollab } from './new-collab'
import { useDraftPreview } from './drafts'
import type { RoomData } from './rooms'
import { flowParticipant, isConsultationCancellation } from '@/lib/collab/consultation'
import { progress } from '@/lib/collab/questions'
import { sessionAttention } from '@/lib/collab/session-progress'
import styles from './queue.module.scss'

export function QueueToggle() {
  const { pane, openQueue } = useWorkspace()
  if (!pane.desktop) return <Button variant="ghost" size="xs" onClick={openQueue} aria-label={t('打开会话列表')}>{t('会话')}</Button>
  return pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null
}

export function useSessionQueue(view: CollabView, roomData?: RoomData) {
  const storageKey = queueKey(useTeamStore(scopeKey), view.myActorId)
  const rooms = roomData?.rooms
  function initial() {
    const local = readPreferences(storageKey)
    const filters = filtersForSession(view, effectivePreferences(local, roomData), rooms)
    return { storageKey, local, filters }
  }
  const [state, setState] = useState(initial)
  if (state.storageKey !== storageKey) setState(initial())
  const { local, filters } = state
  const preferences = effectivePreferences(local, roomData)
  const results = queueResults(view, preferences, filters, rooms)
  const previous = useRef({ id: view.session?.id, anchor: view.anchor, docId: view.docId })

  function clear() {
    setState(current => ({ ...current, filters: filtersForSession(view, preferences, rooms) }))
  }

  // Only navigation can reveal an excluded session. Filter changes never select another row.
  useLayoutEffect(() => {
    const id = view.session?.id
    const target = previous.current
    previous.current = { id, anchor: view.anchor, docId: view.docId }
    const jumped = id !== target.id || (view.anchor && view.anchor !== target.anchor) ||
      (view.docId && view.docId !== target.docId)
    if (id && jumped && !results.selected) clear()
  })

  function update(id: string, change: { pinnedAt?: number, archived?: boolean }) {
    function save() {
      setState(current => current.storageKey !== storageKey ? current :
        { ...current, local: savePreference(storageKey, current.local, id, change) })
    }
    if (rooms?.[id] && roomData) void roomData.prefer(id, change).then(() => {
      if (!roomData.cloud) save()
    }).catch(() => {})
    else save()
  }

  return { ...results, storageKey, preferences, filters, clear, update,
    change: (patch: Partial<typeof filters>) => setState(current => ({ ...current, filters: { ...current.filters, ...patch } })) }
}

export function SessionQueue({ queue, close }: { queue: ReturnType<typeof useSessionQueue>, close: () => void }) {
  const view = useWorkspace()
  const { preferences, filters, rows, mentions, update, change } = queue
  const { filter, query, mine } = filters
  const rooms = view.roomData?.rooms
  const [editing, setEditing] = useState<string>()
  const [menuId, setMenu] = useState<string>()
  const hasHeader = useHasWorkspaceHeader()
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const decisions = queueRows(view, preferences, 'decision', query, rooms, mine).length
  const mentioned = queueRows(view, preferences, 'mentions', query, rooms, mine).length
  const canRename = (session: CollabSession) => !view.readOnly &&
    (!view.roomData?.cloud || !!view.roomData.rooms[session.id]) &&
    flowParticipant(session, view.myActorId, view.roomData?.rooms[session.id]?.invitedIds)

  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [view.session?.id, queue.selected, view.pane.collapsed])

  function choose(session: CollabSession) {
    const action = sessionAttention(session, view.myActorId)
    view.select(session.id, undefined, action?.mine || action?.kind === 'failed' ? action.anchor : undefined)
    close()
  }

  return <aside className={styles.queue} aria-label={t('会话目录')}>
    <div className={styles.top}>
      <div className={styles.search}>
        <Search size={14} aria-hidden />
        <Tip content={t('搜索会话、需求编号、成员或阶段')}><input ref={search} type="search" aria-label={t('搜索会话')}
          placeholder={t('搜索会话或需求编号')} value={query} onChange={event => change({ query: event.target.value })} /></Tip>
        {query && <button type="button" aria-label={t('清空搜索')} onClick={() => { change({ query: '' }); search.current?.focus() }}>
          <X size={13} />
        </button>}
      </div>
      {!hasHeader && view.sessions.length > 0 && <NewCollab compact onEnter={close} />}
      {view.pane.desktop ? <SeamlessPaneToggle pane={view.pane} /> :
        <Button size="icon-xs" variant="ghost" title={t('关闭')} onClick={close}><X /></Button>}
    </div>
    {rooms && <Tabs value={mine ? 'mine' : 'team'} onValueChange={value => change({ mine: value === 'mine' })}
      className="mx-[9px] mb-2 shrink-0">
      <TabsList aria-label={t('群聊范围')} className="h-[29px] w-full rounded-full p-0.5">
        <TabsTrigger className={styles.tab} value="mine">{t('我参与')}</TabsTrigger>
        <TabsTrigger className={styles.tab} value="team">{t('团队')}</TabsTrigger>
      </TabsList>
    </Tabs>}
    <Tabs value={filter} onValueChange={filter => change({ filter })} className="mx-[9px] mb-2 shrink-0">
      <TabsList aria-label={t('会话筛选')} className="h-[29px] w-full rounded-full p-0.5">
        <TabsTrigger className={styles.tab} value="active">{t('进行中')}</TabsTrigger>
        <TabsTrigger className={styles.tab} value="decision">
          {t('待我确认')}{decisions > 0 && <small className="text-warning-soft-foreground">{decisions}</small>}
        </TabsTrigger>
        {rooms && <TabsTrigger className={styles.tab} value="mentions">
          {t('提及我')}{mentioned > 0 && <small>{mentioned}</small>}
        </TabsTrigger>}
        <TabsTrigger className={styles.tab} value="archived">{t('已归档')}</TabsTrigger>
      </TabsList>
    </Tabs>
    <ScrollArea className="flex-1" viewportProps={{ ref: list, className: styles.listBody, 'aria-label': t('会话列表'),
      onScroll: () => setMenu(undefined) }}>
      {mentions ? mentions.map(({ session, message, read }) => <button type="button" key={session.id + ':' + message.id}
        className="grid w-full gap-1 rounded-lg p-3 text-start text-xs hover:bg-default"
        onClick={() => { view.select(session.id, undefined, message.id); close() }}>
        <strong className="truncate">{session.name} · {actorName(view, message.actorId)}</strong>
        <span className="text-muted">{read ? t('已读') : t('未读')} · {new Date(message.createdAt).toLocaleString()}</span>
        <span className="line-clamp-3 wrap-anywhere">{message.text}</span>
      </button>) : rows.map(session => {
        const selected = view.session?.id === session.id
        const archived = isArchived(session, preferences)
        const isPinned = !!preferences[session.id]?.pinnedAt && !archived
        const room = rooms?.[session.id]
        const latest = room?.messages.at(-1)?.createdAt
        const updated = new Date(latest && Date.parse(latest) > Date.parse(session.updatedAt) ? latest : session.updatedAt)
        function showMenu(row: HTMLElement) {
          row.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus({ preventScroll: true })
          setMenu(session.id)
        }
        return <div key={session.id} className={styles.item} data-selected={selected}
          onContextMenu={event => {
            if (editing === session.id || !event.currentTarget.contains(event.target as Node)) return
            event.preventDefault()
            showMenu(event.currentTarget)
          }}
          onKeyDown={event => {
            if (editing === session.id || !event.currentTarget.contains(event.target as Node)) return
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
            event.preventDefault()
            showMenu(event.currentTarget)
          }}>
          {editing === session.id ?
            <><GroupAvatar session={session} size={36} /><RenameInput session={session} done={() => setEditing(undefined)} /></> :
            <>
              <button type="button" className={styles.link} aria-current={selected} aria-label={session.name}
                aria-keyshortcuts="Shift+F10"
                onClick={() => choose(session)} onDoubleClick={() => { if (canRename(session)) setEditing(session.id) }}>
                <GroupAvatar session={session} size={36} />
                <span className={styles.copy}>
                  <span className={styles.name}>
                    <OverflowTip as="strong" className="truncate" text={session.requirementKey + ' · ' + session.name}>{session.name}</OverflowTip>
                    {isPinned && <Pin size={11} aria-label={t('置顶')} />}
                    {room?.preference.muted && <BellOff size={11} aria-label={t('群免打扰')} />}
                    {!!room?.unread && <small aria-label={t('{0} 条未读', room.unread)}>{room.unread}</small>}
                    {(session.status === 'blocked' && session.gate?.ownerActorId !== view.myActorId || session.status === 'failed') &&
                      <small data-failed={session.status === 'failed'}>{statusLabel(session, view.myActorId)}</small>}
                    <time dateTime={session.updatedAt}>{Number.isFinite(updated.valueOf()) &&
                      (updated.toDateString() === new Date().toDateString() ? time(updated) : date(updated))}</time>
                  </span>
                  <Preview session={session} />
                </span>
              </button>
              <Dropdown isOpen={menuId === session.id} onOpenChange={open =>
                setMenu(id => open ? session.id : id === session.id ? undefined : id)}>
                <Button variant="ghost" size="icon-xs" className={styles.more}
                  aria-label={t('{0}的会话操作', session.name)}>
                  <Ellipsis />
                </Button>
                <Dropdown.Popover className={styles.menu} placement="bottom end" offset={4}>
                  <Dropdown.Menu render={renderScrollViewport} aria-label={t('会话操作')}>
                    {!archived && <Dropdown.Item id="pin" textValue={isPinned ? t('取消置顶') : t('置顶')}
                      onAction={() => update(session.id, { pinnedAt: isPinned ? 0 : Date.now() })}>
                      {isPinned ? <PinOff /> : <Pin />}{isPinned ? t('取消置顶') : t('置顶')}
                    </Dropdown.Item>}
                    {canRename(session) && <Dropdown.Item id="rename" textValue={t('重命名会话')}
                      onAction={() => setEditing(session.id)}>
                      <Pencil />{t('重命名会话')}
                    </Dropdown.Item>}
                    <Dropdown.Item id="archive" textValue={archived ? t('恢复会话') : t('归档会话')}
                      onAction={() => update(session.id, { archived: !archived })}>
                      {archived ? <ArchiveRestore /> : <Archive />}{archived ? t('恢复会话') : t('归档会话')}
                    </Dropdown.Item>
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            </>}
        </div>
      })}
      {queue.empty && view.sessions.length > 0 && <div className="grid justify-items-center gap-2 p-5 text-center text-xs text-muted">
        <p>{t('当前筛选下暂无会话')}</p>
        {!view.pane.desktop && <Button size="xs" variant="secondary" onClick={queue.clear}>{t('清除筛选')}</Button>}
      </div>}
    </ScrollArea>
  </aside>
}

function Preview({ session }: { session: CollabSession }) {
  const view = useWorkspace()
  const key = 'railmark.collab.draft.' + view.myActorId + '.' + session.id
  const saved = useDraftPreview(key)
  const draft = view.consultFor?.(session.id)?.question?.trim() || saved
  const discussion = view.roomData?.rooms[session.id]?.messages.at(-1)
  const action = sessionAttention(session, view.myActorId)
  const target = action?.anchor && session.messages.find(m => m.id === action.anchor)
  const owner = action?.gate?.ownerActorId
  const priority = (target && target.questions && progress(session, target).visible[0]?.question) || action?.reason || (target && target.text)
  const latest = session.messages.at(-1)
  const last = discussion && (!latest || Date.parse(discussion.createdAt) >= Date.parse(latest.createdAt)) ? discussion : latest
  return <span className={styles.preview}>
    {action && priority ? <>
      {action.mine ? <span className="text-accent-soft-foreground">{t('待我确认')} · </span>
        : owner ? actorName(view, owner) + ' · ' : null}{priority}
    </> : draft ? <><span className="text-warning-soft-foreground">{t('草稿')}</span> · {draft}</> :
      last && 'type' in last && isConsultationCancellation(last) ? t('已取消咨询') :
      last?.text ? actorName(view, last.actorId) + ' · ' + last.text : currentStage(session)?.title || session.requirementKey}
  </span>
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
