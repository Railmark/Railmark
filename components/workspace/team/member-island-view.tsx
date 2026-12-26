'use client'

import type { Selection, SortDescriptor } from 'react-aria-components'
import { Users } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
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
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { MemberSearch } from './directory-search'
import { MemberInvitesPopover } from './member-invites-popover'
import {
  MemberAccountCell,
  MemberIdentityCell,
  MemberLoadCell,
  MemberRoleCell,
  MemberSquadsCell,
  MemberWorkCell,
} from './member-table-cells'
import {
  getMemberOpenRequirements,
  groupMemberRequirements,
  type MemberAccountFilter,
  type MembersViewProps,
} from './member-types'
import { MemberWorkInspector } from './member-work-inspector'
import roster from './member-island.module.scss'
import styles from './team-island.module.scss'

export function MemberIslandView(props: MembersViewProps) {
  const { humans, visibleHumans, selected, squads, loadByActor, workloadsByActor, cloud, isAdmin, currentUserId, headingRef } = props
  const data = useWorkspace(s => s.data)
  const [sort, setSort] = useState<SortDescriptor>({ column: 'name', direction: 'ascending' })
  const invitesTriggerRef = useRef<HTMLButtonElement>(null)

  const namesakes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of humans) counts.set(m.displayName, (counts.get(m.displayName) ?? 0) + 1)
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([name]) => name))
  }, [humans])

  const workByActor = useMemo(() => {
    const versions = data?.versions ?? []
    const map = new Map<number, { count: number; groups: ReturnType<typeof groupMemberRequirements> }>()
    for (const m of visibleHumans) {
      const reqs = getMemberOpenRequirements(data, m)
      map.set(m.id, { count: reqs.length, groups: groupMemberRequirements(reqs, versions, 'direction') })
    }
    return map
  }, [data, visibleHumans])

  const sorted = useMemo(() => {
    const dir = sort.direction === 'descending' ? -1 : 1
    return [...visibleHumans].sort((a, b) => {
      switch (sort.column) {
        case 'load':
          return ((loadByActor.get(a.id) ?? 0) - (loadByActor.get(b.id) ?? 0)) * dir
        case 'work':
          return ((workByActor.get(a.id)?.count ?? 0) - (workByActor.get(b.id)?.count ?? 0)) * dir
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
          return a.displayName.localeCompare(b.displayName, 'zh-CN') * dir || (a.id - b.id) * dir
      }
    })
  }, [visibleHumans, sort, loadByActor, workByActor, squads])

  function onSelectionChange(keys: Selection) {
    if (keys === 'all') return
    const first = [...keys][0]
    if (first !== undefined) props.onSelect(Number(first))
  }

  const toolbar = (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <Tabs value={props.filter} onValueChange={v => props.onFilterChange(v as MemberAccountFilter)} className={styles.accountTabs}>
          <TabsList aria-label={t('成员账号状态筛选')} className="rounded-full">
            <TabsTrigger value="all" className="whitespace-nowrap rounded-full text-xs">{t('全部 (')}{props.humans.length})</TabsTrigger>
            <TabsTrigger value="claimed" className="whitespace-nowrap rounded-full text-xs">{t('已绑定 (')}{props.claimedCount})</TabsTrigger>
            <TabsTrigger value="unclaimed" className="whitespace-nowrap rounded-full text-xs">{cloud ? t('待认领') : t('本地占位')} ({props.unclaimedCount})</TabsTrigger>
          </TabsList>
        </Tabs>
        <MemberSearch members={props} />
      </div>

      {isAdmin && cloud && (
        <div className={styles.toolbarRight}>
          <Button ref={invitesTriggerRef} type="button" size="xs" variant="outline"
            aria-haspopup="dialog" aria-expanded={props.invitesOpen}
            className={`h-7 whitespace-nowrap rounded-full${props.invitesOpen ? ' bg-[var(--accent-soft)] text-[var(--accent-soft-foreground)]' : ''}`}
            onClick={props.onToggleInvites}>
            {t('待接受邀请')} ({props.invites.length})
          </Button>
        </div>
      )}
    </div>
  )

  const table = (
    <div className="flex min-h-0 flex-1 flex-col">
      <Table variant="primary" className={roster.table}>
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
                <TableColumn id="name" className={roster.nameColumn} isRowHeader allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('成员与岗位')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="squads" className={roster.squadColumn} allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('小团队')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="work" className={roster.workColumn} allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('在途业务与需求')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="load" className={roster.loadColumn} allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('实时总负荷')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="status" className={roster.statusColumn} allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('账号状态')}</SortableColumnHeader>}
                </TableColumn>
                <TableColumn id="role" className={roster.roleColumn} allowsSorting>
                  {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('空间权限')}</SortableColumnHeader>}
                </TableColumn>
              </TableHeader>
              <TableBody>
                {sorted.map(member => {
                  const memberSquads = squads.filter(s => s.actorIds.includes(member.id))
                  const work = workByActor.get(member.id) ?? { count: 0, groups: [] }
                  return (
                    <TableRow key={member.id} id={String(member.id)}>
                      <TableCell>
                        <MemberIdentityCell member={member} isNamesake={namesakes.has(member.displayName)}
                          isSelf={Boolean(currentUserId && member.userId === currentUserId)} />
                      </TableCell>
                      <TableCell><MemberSquadsCell squads={memberSquads} /></TableCell>
                      <TableCell><MemberWorkCell count={work.count} groups={work.groups} /></TableCell>
                      <TableCell>
                        <MemberLoadCell workload={workloadsByActor.get(member.id)} load={loadByActor.get(member.id) ?? 0} openCount={work.count} />
                      </TableCell>
                      <TableCell>
                        <MemberAccountCell member={member} cloud={cloud} isAdmin={isAdmin} busy={props.busy}
                          copiedKey={props.copiedKey} onExclusiveInvite={props.onExclusiveInvite} />
                      </TableCell>
                      <TableCell>
                        <MemberRoleCell member={member} isAdmin={isAdmin} updatingRoleId={props.updatingRoleId}
                          onRoleChange={props.onRoleChange} onRemove={props.onRemove} />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </TableContent>
          )}
        </TableScrollContainer>
      </Table>

      {isAdmin && cloud && (
        <MemberInvitesPopover
          open={props.invitesOpen} anchor={invitesTriggerRef} invites={props.invites} squads={squads}
          copiedKey={props.copiedKey} onCopy={props.onCopyInvite} onClose={props.onToggleInvites}
        />
      )}
    </div>
  )

  const inspector = selected ? (
    <MemberWorkInspector
      key={selected.id} actor={selected} namesakes={namesakes} workload={workloadsByActor.get(selected.id)}
      headingRef={headingRef} onClose={props.onBack} onRemove={isAdmin ? props.onRemove : undefined}
    />
  ) : null

  return <FloatingIslandSplit className={roster.split} toolbar={toolbar} table={table} inspector={inspector} />
}
