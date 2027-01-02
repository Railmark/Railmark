'use client'

import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { ListBox } from '@heroui/react/list-box'
import { useState, type ReactNode } from 'react'
import type { DropItem, Key } from 'react-aria-components'
import { DropIndicator, isTextDropItem, useDragAndDrop } from 'react-aria-components'
import { directionsByVersion } from '@/lib/business-lines'
import type { Requirement, Version } from '@/lib/mygo'
import { cn, readableError } from '@/lib/utils'
import { isVersionSortMode, moveVersionToState, moveVersions, placementsFrom, sidebarVersions, versionStates, versionsInState } from '@/lib/version-order'
import type { VersionSortMode } from '@/lib/version-order'
import { useWorkspace } from '@/lib/workspace-store'
import { ReleaseCheckDialog } from '../version/release-check-dialog'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { VersionEditor } from '@/components/editors/version-editor'
import { availableOwner } from '@/lib/planning/lifecycle'
import { Spinner } from '@/components/ui/spinner'
import { SidebarVersionItem } from './sidebar-version-item'
import { SidebarSection } from './sidebar-section'
import styles from './sidebar.module.scss'

const versionType = 'railmark/version'

export function SidebarVersionList({ versions, requirements = [], versionId, mode, onOpen, onEdit, onDelete, actions, archiveOnly }: {
  versions: Version[]
  requirements?: Requirement[]
  versionId: number
  mode: string
  actions?: ReactNode
  archiveOnly?: boolean
  onOpen: (id: number) => void
  onEdit: (id: number) => void
  onDelete: (version: Version, trigger: HTMLElement | null) => void
}) {
  const sortMode: VersionSortMode = isVersionSortMode(mode) ? mode : 'custom'
  const reorderVersions = useWorkspace(state => state.reorderVersions)
  const pinVersion = useWorkspace(state => state.pinVersion)
  const [renamingId, setRenamingId] = useState(0)
  const [error, setError] = useState('')
  const revision = useWorkspace(s=>s.data?.planning?.revision)
  const [opening, setOpening] = useState<Version>()
  const [releasing, setReleasing] = useState<{ version: Version, next: Version[], expected?:number }>()
  const [releaseReady, setReleaseReady] = useState(false)
  const ordered = sidebarVersions(versions, sortMode)
  const versionDirections = directionsByVersion(requirements)
  const canDrag = sortMode === 'custom' && !renamingId && !releasing && !archiveOnly

  async function commit(next: Version[],expected=revision): Promise<void> {
    try {
      await reorderVersions(placementsFrom(next),expected)
      setError('')
    } catch (error) {
      setError(readableError(error))
    }
  }

  function requestMove(next: Version[], ids: number[], nextState: string) {
    if (releasing || opening) return
    const inactive = ordered.find(v => ids.includes(v.id) && v.state === 'released' && v.ownerId && !availableOwner(v.ownerId))
    if (nextState === 'open' && inactive) {
      setOpening(inactive)
      return
    }
    const version = nextState === 'released'
      ? ordered.find(item => ids.includes(item.id) && item.state === 'open')
      : undefined
    if (version) {
      setReleaseReady(false)
      setReleasing({ version, next, expected: revision })
    } else void commit(next)
  }

  return (
    <div className="grid">
      {versionStates.filter(group => !archiveOnly || group.id === 'released').map(group => (
        <SidebarVersionGroup key={group.id} label={group.label} released={group.id === 'released'}
          actions={group.id === 'open' ? actions : undefined}
          items={versionsInState(ordered, group.id, sortMode)} versionDirections={versionDirections} versionId={versionId} canDrag={canDrag}
          renamingId={renamingId} moveDisabled={!!releasing} onOpen={onOpen} onEdit={onEdit} onDelete={onDelete}
          onRename={setRenamingId} onMove={(ids, target) => requestMove(moveVersions(ordered, ids, group.id, target), ids, group.id)}
          onMoveState={(id, state) => requestMove(moveVersionToState(ordered, id, state), [id], state)}
          onPin={async (id, pinned) => {
            try {
              const target = versions.find(v => v.id === id)
              await pinVersion(id, pinned, target?.revision)
              setError('')
            } catch (error) {
              setError(readableError(error))
            }
          }} />
      ))}
      {error && <p role="alert" className="px-2 py-1 text-xs text-danger">{error}</p>}
      {releasing && !releaseReady && <p role="status" className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted">
        <Spinner aria-hidden="true" className="size-3" />{t('正在核对发布条件…')}
      </p>}
      {opening && <VersionEditor reopen version={opening} onClose={() => setOpening(undefined)}
        onSaved={() => { setOpening(undefined); void useWorkspace.getState().reload() }} />}
      {releasing && <ReleaseCheckDialog versionId={releasing.version.id} name={releasing.version.name} onReady={() => setReleaseReady(true)} onDone={confirmed => {
        const pending = releasing
        setReleasing(undefined)
        setReleaseReady(false)
        if (confirmed) void commit(pending.next,pending.expected)
      }} />}
    </div>
  )
}

function SidebarVersionGroup({ label, released, actions, items, versionDirections, versionId, canDrag, renamingId, moveDisabled, onOpen, onEdit, onDelete, onRename, onMove, onMoveState, onPin }: {
  label: string
  released: boolean
  actions?: ReactNode
  items: Version[]
  versionDirections: Map<number, Array<{ name: string, count: number }>>
  versionId: number
  canDrag: boolean
  renamingId: number
  moveDisabled: boolean
  error?: string
  onOpen: (id: number) => void
  onEdit: (id: number) => void
  onDelete: (version: Version, trigger: HTMLElement | null) => void
  onRename: (id: number) => void
  onMove: (ids: number[], target?: { id: number, position: 'before' | 'after' }) => void
  onMoveState: (id: number, state: string) => void
  onPin: (id: number, pinned: boolean) => void
}) {
  const locale = useLocale()
  const { dragAndDropHooks } = useDragAndDrop({
    isDisabled: !canDrag,
    acceptedDragTypes: [versionType],
    getItems: keys => [...keys].map(key => ({ [versionType]: String(key) })),
    onReorder(event) {
      onMove(keysToIds(event.keys), { id: Number(event.target.key), position: event.target.dropPosition === 'after' ? 'after' : 'before' })
    },
    async onInsert(event) {
      onMove(await idsFromItems(event.items), { id: Number(event.target.key), position: event.target.dropPosition === 'after' ? 'after' : 'before' })
    },
    async onRootDrop(event) {
      onMove(await idsFromItems(event.items))
    },
    renderDropIndicator: target => (
      <DropIndicator target={target} className={({ isDropTarget }) => cn('pointer-events-none relative z-10 mx-2 -my-[2px] h-0.5 rounded-full', isDropTarget && 'bg-foreground')} />
    ),
  })

  if (released && !items.length && !canDrag) return null
  const selected = selectedKey(versionId, items)

  return (
    <SidebarSection label={t('{0}版本', label)} actions={actions} active={selected[0]} collapsed={released}>
      <ListBox aria-label={label} items={items} dependencies={[locale]} selectionMode="single" selectionBehavior="replace"
        selectedKeys={selected}
        dragAndDropHooks={dragAndDropHooks} renderEmptyState={({ isDropTarget }) => (
          <p className={cn('min-h-8 px-2 py-2 text-xs text-muted', isDropTarget && 'text-foreground')}>
            {canDrag && isDropTarget ? t('拖到这里即可移入此分组') : t(released ? '暂无已发布版本' : '暂无进行中版本')}
          </p>
        )}
        className="workspace-list min-h-8 gap-0.5 border-0 bg-transparent p-0 shadow-none outline-none"
        onSelectionChange={keys => openSelection(keys, renamingId, onOpen)}
        onAction={key => openVersion(key, renamingId, onOpen)}>
        {item => (
          <ListBox.Item id={item.id} textValue={item.name} className={cn(
            styles.version,
            'flex items-center rounded-lg px-2 text-sm font-normal transition-colors',
            'data-[dragging=true]:opacity-60 data-[pressed=true]:scale-100',
          )} render={props => (
            <ContextMenu>
              <ContextMenuTrigger asChild disabled={renamingId === item.id}>
                {'href' in props ? <a {...props} /> : <div {...props} />}
              </ContextMenuTrigger>
            </ContextMenu>
          )}>
            <SidebarVersionItem version={item} directions={versionDirections.get(item.id) ?? []} canDrag={canDrag} renaming={renamingId === item.id}
              onEdit={() => onEdit(item.id)} onDelete={trigger => onDelete(item, trigger)}
              onRename={() => onRename(item.id)} onRenamed={() => onRename(0)} onCancelRename={() => onRename(0)}
              onPin={pinned => onPin(item.id, pinned)}
              moveDisabled={moveDisabled}
              onMoveState={state => onMoveState(item.id, state)} />
          </ListBox.Item>
        )}
      </ListBox>
    </SidebarSection>
  )
}

function selectedKey(versionId: number, items: Version[]): number[] {
  return items.some(item => item.id === versionId) ? [versionId] : []
}

function openVersion(key: Key, renamingId: number, onOpen: (id: number) => void) {
  const id = Number(key)
  if (id > 0 && id !== renamingId) onOpen(id)
}

function openSelection(keys: 'all' | Set<Key>, renamingId: number, onOpen: (id: number) => void) {
  if (keys === 'all') return
  const key = keys.values().next().value
  if (key != null) openVersion(key, renamingId, onOpen)
}

function keysToIds(keys: Set<Key>): number[] {
  return [...keys].map(key => Number(key)).filter(id => id > 0)
}

async function idsFromItems(items: DropItem[]): Promise<number[]> {
  const ids: number[] = []
  for (const item of items) {
    if (isTextDropItem(item)) {
      const value = Number(await item.getText(versionType))
      if (value > 0) ids.push(value)
    }
  }
  return ids
}
