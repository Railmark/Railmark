'use client'

import { Avatar } from '@heroui/react/avatar'
import type { Selection, SortDescriptor } from 'react-aria-components'
import { Check, Copy, Link2, Search, Trash2, Users, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import {
  SortableColumnHeader,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EmptyPanel } from '../shared/empty-panel'
import { FloatingInspectorTray, FloatingIslandSplit } from '../shared/floating-island-tray'
import { MemberInvitesSection } from './member-invites-section'
import type { MemberAccountFilter, MembersViewProps } from './member-studio-view'
import { MemberWorkInspector } from './member-work-inspector'
import { actorInitials } from './squad-actor-picker'
import styles from './team-island.module.scss'

const ROLE_OPTIONS = [
  { value: 'member', get label() { return t('成员') } },
  { value: 'admin', get label() { return t('管理员') } },
]

export function MemberIslandView(props: MembersViewProps) {
  const { visibleHumans, selected, squads, loadByActor, cloud, isAdmin, searchRef, headingRef } = props
  const [sort, setSort] = useState<SortDescriptor>({ column: 'name', direction: 'ascending' })

  const sorted = useMemo(() => {
    const dir = sort.direction === 'descending' ? -1 : 1
    return [...visibleHumans].sort((a, b) => {
      switch (sort.column) {
        case 'load':
          return ((loadByActor.get(a.id) ?? 0) - (loadByActor.get(b.id) ?? 0)) * dir
        case 'squads': {
          const sa = squads.filter(s => s.actorIds.includes(a.id)).length
          const sb = squads.filter(s => s.actorIds.includes(b.id)).length
          return (sa - sb) * dir
        }
        case 'status':
          return (Number(Boolean(a.userId)) - Number(Boolean(b.userId))) * dir
        case 'role':
          return (a.role ?? 'member').localeCompare(b.role ?? 'member') * dir
        case 'name':
        default:
          return a.displayName.localeCompare(b.displayName, 'zh-CN') * dir
      }
    })
  }, [visibleHumans, sort, loadByActor, squads])

  function onSelectionChange(keys: Selection) {
    if (keys === 'all') return
    const first = [...keys][0]
    if (first !== undefined) props.onSelect(Number(first))
  }

  const toolbar = (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <Tabs value={props.filter} onValueChange={v => props.onFilterChange(v as MemberAccountFilter)} className="shrink-0">
          <TabsList aria-label={t('成员账号状态筛选')} className="rounded-full">
            <TabsTrigger value="all" className="whitespace-nowrap rounded-full text-xs">{t('全部 (')}{props.humans.length})</TabsTrigger>
            <TabsTrigger value="claimed" className="whitespace-nowrap rounded-full text-xs">{t('已绑定 (')}{props.claimedCount})</TabsTrigger>
            <TabsTrigger value="unclaimed" className="whitespace-nowrap rounded-full text-xs">{cloud ? t('待认领') : t('本地占位')} ({props.unclaimedCount})</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className={styles.searchCapsule}>
          <Search className="size-3.5 shrink-0" aria-hidden />
          <input ref={searchRef} type="text" aria-label={t('搜索成员')} placeholder={t('姓名、岗位、邮箱或编号')}
            value={props.query} onChange={e => props.onQueryChange(e.target.value)} />
          {props.query && (
            <button type="button" className={styles.clearBtn} aria-label={t('清空成员搜索')}
              onClick={() => { props.onQueryChange(''); searchRef.current?.focus() }}>
              <X className="size-3" aria-hidden />
            </button>
          )}
        </div>

        {squads.length >= 2 && (
          <OptionSelect aria-label={t('按小团队筛选')} className={styles.filterPill}
            value={props.squadFilter} options={props.squadOptions} onChange={props.onSquadFilterChange} />
        )}
      </div>

      {isAdmin && cloud && (
        <div className={styles.toolbarRight}>
          <Button type="button" size="xs" variant={props.invitesOpen ? 'secondary' : 'outline'} className="rounded-full"
            onClick={props.onToggleInvites}>
            {t('待接受邀请')} ({props.invites.length})
          </Button>
        </div>
      )}
    </div>
  )

  const table = (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Table variant="primary" className="min-h-0 flex-1">
        <TableScrollContainer>
          {!sorted.length ? (
            <div className="p-8">
              <EmptyPanel variant="inline" className="border-0 bg-transparent shadow-none" icon={<Users className="size-4" />}
                title={props.humans.length ? t('没有匹配的成员') : t('还没有团队成员')}
                body={props.humans.length ? t('试试其他关键词，或清除筛选条件。') : t('添加占位成员后，可以安排版本投入。')}
                action={props.humans.length > 0 ? <Button type="button" size="xs" variant="secondary" className="rounded-full" onClick={props.onClearFilters}>{t('查看全部成员')}</Button> : undefined} />
            </div>
          ) : (
            <TableContent
              aria-label={t('成员名册')}
              selectionMode="single"
              selectedKeys={selected ? new Set([String(selected.id)]) : new Set()}
              onSelectionChange={onSelectionChange}
              sortDescriptor={sort}
              onSortChange={setSort}
            >
              <TableHeader>
                <TableColumn id="name" isRowHeader allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('成员与岗位')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="squads" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('所属小团队')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="load" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('实时总负荷')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="status" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('账号状态与邀请码')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="role" allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('空间权限')}</SortableColumnHeader>}
                </TableColumn>
              </TableHeader>
              <TableBody>
                {sorted.map(member => {
                  const load = loadByActor.get(member.id) ?? 0
                  const memberSquads = squads.filter(s => s.actorIds.includes(member.id))
                  return (
                    <TableRow key={member.id} id={String(member.id)}>
                      <TableCell>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="size-7 shrink-0">
                            <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
                          </Avatar>
                          <div className={styles.cellStack}>
                            <span className={styles.cellTitle}>{member.displayName}</span>
                            <span className={styles.cellSub}>{member.jobs?.join(' · ') || member.email || `#${member.id}`}</span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {memberSquads.slice(0, 2).map(sq => <span key={sq.id} className={styles.prefixPill}>{sq.issuePrefix}</span>)}
                          {memberSquads.length > 2 && <span className="text-[11px] text-muted">+{memberSquads.length - 2}</span>}
                          {memberSquads.length === 0 && <span className={styles.emptyCell}>—</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className={styles.loadCell} title={props.workloadsByActor.get(member.id)?.breakdown || undefined}>
                          <span className={styles.loadTrack} aria-hidden>
                            <span className={styles.loadFill} data-over={load > 100 || undefined} data-zero={load === 0 || undefined}
                              style={{ width: `${Math.min(100, load)}%` }} />
                          </span>
                          <span className={styles.loadNum} data-over={load > 100 || undefined}>{load}%</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className={styles.statusPill} data-tone={member.userId ? 'ok' : 'warn'}>
                            {member.userId ? t('已绑定') : cloud ? t('待认领') : t('本地占位')}
                          </span>
                          {cloud && !member.userId && isAdmin && (
                            <Button type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-[11px]" disabled={props.busy}
                              onClick={e => { e.stopPropagation(); props.onExclusiveInvite(member.id) }}>
                              {props.copiedKey === `claim:${member.id}` ? <Check className="size-3" /> : <Link2 className="size-3" />}
                              <span>{props.copiedKey === `claim:${member.id}` ? t('已复制') : t('专属邀请')}</span>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-between gap-2" onClick={e => e.stopPropagation()}>
                          {isAdmin && member.role !== 'owner' ? (
                            <OptionSelect aria-label={t('调整 {0} 空间权限', member.displayName)} className={styles.filterPill}
                              value={member.role === 'admin' ? 'admin' : 'member'} options={ROLE_OPTIONS}
                              onChange={val => props.onRoleChange(member.id, val === 'admin' ? 'admin' : 'member')} />
                          ) : (
                            <span className={styles.statusPill} data-tone={member.role === 'owner' ? 'accent' : undefined}>
                              {member.role === 'owner' ? t('所有者') : member.role === 'admin' ? t('管理员') : t('成员')}
                            </span>
                          )}
                          {isAdmin && member.role !== 'owner' && (
                            <Button type="button" size="icon-xs" variant="ghost" className="rounded-full text-muted hover:text-danger"
                              aria-label={t('移除 {0}', member.displayName)} onClick={e => props.onRemove(e.currentTarget, member)}>
                              <Trash2 className="size-3.5" aria-hidden />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </TableContent>
          )}
        </TableScrollContainer>
      </Table>
      {isAdmin && cloud && props.invitesOpen && (
        <MemberInvitesSection invites={props.invites} squads={squads} open={props.invitesOpen} copiedKey={props.copiedKey}
          onToggle={props.onToggleInvites} onCopy={props.onCopyInvite} />
      )}
    </div>
  )

  const inspector = selected ? (
    <FloatingInspectorTray ariaLabel={t('成员检视')} bodyClassName="p-0 flex flex-col min-h-0">
      <MemberWorkInspector key={selected.id} actor={selected} headingRef={headingRef} onClose={props.onBack} embedded />
    </FloatingInspectorTray>
  ) : null

  return <FloatingIslandSplit toolbar={toolbar} table={table} inspector={inspector} inspectorWidth={368} />
}
