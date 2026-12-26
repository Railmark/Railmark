'use client'

import { Avatar } from '@heroui/react/avatar'
import { ChevronLeft, Copy, Link2, Pencil, Search, Trash2, Users, X } from 'lucide-react'
import { useEffect, useMemo, useState, type Ref, type RefObject } from 'react'
import type { TeamActor, TeamInvite, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { EmptyPanel } from '../shared/empty-panel'
import { ListDetailSplit, SeamlessPaneToggle, type ListPane } from '../shared/list-detail-split'
import { HandoffInbox } from '../requirement/handoff-inbox'
import { MemberInvitesSection } from './member-invites-section'
import { MemberSquadsPopover } from './member-squads-popover'
import { MemberProfile } from './member-work'
import { actorInitials } from './squad-actor-picker'
import { isOpenTask, memberLabel } from './staffing-data'
import { StaffingPanel } from './staffing-panel'
import type { ActorWorkload } from './workload-utils'
import styles from './team-island.module.scss'

export type MemberAccountFilter = 'all' | 'claimed' | 'unclaimed'

const ROLE_OPTIONS = [
  { value: 'member', get label() { return t('成员') } },
  { value: 'admin', get label() { return t('管理员') } },
]

export interface MembersViewProps {
  pane: ListPane
  humans: TeamActor[]
  visibleHumans: TeamActor[]
  selected?: TeamActor
  reading: boolean
  squads: TeamSquad[]
  invites: TeamInvite[]
  loadByActor: Map<number, number>
  workloadsByActor: Map<number, ActorWorkload>
  filter: MemberAccountFilter
  claimedCount: number
  unclaimedCount: number
  query: string
  squadFilter: string
  squadOptions: { value: string; label: string }[]
  cloud: boolean
  isAdmin: boolean
  busy: boolean
  invitesOpen: boolean
  copiedKey?: string
  updatingRoleId?: number
  currentUserId?: string
  searchRef: RefObject<HTMLInputElement | null>
  headingRef: Ref<HTMLHeadingElement>
  onFilterChange: (f: MemberAccountFilter) => void
  onQueryChange: (q: string) => void
  onSquadFilterChange: (sq: string) => void
  onSelect: (id: number) => void
  onBack: () => void
  onClearFilters: () => void
  onToggleInvites: () => void
  onCopyInvite: (token: string, key: string) => void
  onRoleChange: (id: number, role: 'admin' | 'member') => void
  onExclusiveInvite: (id: number) => void
  onRemove: (trigger: HTMLElement, member: TeamActor) => void
}

export function MemberStudioView(props: MembersViewProps) {
  const { pane, visibleHumans, selected, reading, squads, loadByActor, query, searchRef, headingRef } = props
  const data = useWorkspace(s => s.data)
  const [editing, setEditing] = useState(false)
  useEffect(() => { setEditing(false) }, [selected?.id])

  const grouped = useMemo(() => {
    const groups: { key: string; label: string; members: TeamActor[] }[] = []
    const placed = new Set<number>()
    for (const sq of squads) {
      const members = visibleHumans.filter(m => !placed.has(m.id) && sq.actorIds.includes(m.id))
      if (members.length) { groups.push({ key: `sq-${sq.id}`, label: `${sq.issuePrefix} · ${sq.name}`, members }); members.forEach(m => placed.add(m.id)) }
    }
    const unassigned = visibleHumans.filter(m => !placed.has(m.id))
    if (unassigned.length) groups.push({ key: 'unassigned', label: t('未编组'), members: unassigned })
    return groups
  }, [squads, visibleHumans])

  const metrics = useMemo(() => {
    if (!selected) return { load: 0, openIssues: 0, handoffs: 0 }
    const load = loadByActor.get(selected.id) ?? 0
    const openIssues = (data?.requirements ?? []).filter(r =>
      isOpenTask(r) && !r.parentId && (r.assigneeActorId === selected.id || (!r.assigneeActorId && r.assignee === selected.displayName)),
    ).length
    const handoffs = (data?.planning?.handoffs ?? []).filter(h =>
      (h.status === 'product' && h.productActorId === selected.id)
      || ((h.status === 'confirmed' || h.status === 'returned') && h.engineerId === selected.id),
    ).length
    return { load, openIssues, handoffs }
  }, [data, selected, loadByActor])

  const listHeader = (
    <div className={styles.searchCapsule} style={{ flex: 1, maxWidth: 'none', minWidth: 0 }}>
      <Search className="size-3.5 shrink-0" aria-hidden />
      <input ref={searchRef} type="search" aria-label={t('搜索成员')} placeholder={t('姓名、岗位、邮箱或编号')}
        value={query} onChange={e => props.onQueryChange(e.target.value)} />
      {query && (
        <button type="button" className={styles.clearBtn} aria-label={t('清空成员搜索')}
          onClick={() => { props.onQueryChange(''); searchRef.current?.focus() }}>
          <X className="size-3" aria-hidden />
        </button>
      )}
    </div>
  )

  const list = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1 pb-2 pl-[var(--workspace-pad-x)] pr-2">
        {(['all', 'claimed', 'unclaimed'] as const).map(key => {
          const label = key === 'all' ? `${t('全部 (')}${props.humans.length})`
            : key === 'claimed' ? `${t('已绑定 (')}${props.claimedCount})`
              : `${props.cloud ? t('待认领') : t('本地占位')} (${props.unclaimedCount})`
          const active = props.filter === key
          return <button key={key} type="button" aria-pressed={active} className="rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors"
            style={{ background: active ? 'var(--accent-soft)' : 'transparent', color: active ? 'var(--accent-soft-foreground)' : 'var(--muted)' }}
            onClick={() => props.onFilterChange(key)}>{label}</button>
        })}
      </div>
      {squads.length >= 2 && (
        <div className="pb-2 pl-[var(--workspace-pad-x)] pr-2">
          <OptionSelect aria-label={t('按小团队筛选')} className={styles.filterPill}
            value={props.squadFilter} options={props.squadOptions} onChange={props.onSquadFilterChange} />
        </div>
      )}
      <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
        {!visibleHumans.length ? (
          <div className="p-4">
            <EmptyPanel variant="inline" className="border-0 bg-transparent shadow-none" icon={<Users className="size-4" />}
              title={props.humans.length ? t('没有匹配的成员') : t('还没有团队成员')}
              body={props.humans.length ? t('试试其他关键词，或清除筛选条件。') : t('添加占位成员后，可以安排版本投入。')}
              action={props.humans.length > 0 ? <Button type="button" size="xs" variant="secondary" className="rounded-full" onClick={props.onClearFilters}>{t('查看全部成员')}</Button> : undefined} />
          </div>
        ) : (
          <div className="space-y-3 pb-4 pl-[var(--workspace-pad-x)] pr-1.5">
            {grouped.map(group => (
              <div key={group.key}>
                <div className="sticky top-0 z-10 flex items-center justify-between bg-[var(--surface-canvas)] px-2 pb-1 pt-1 text-[11px] font-medium text-muted">
                  <span className="truncate">{group.label}</span>
                  <span className="tabular-nums">{group.members.length}</span>
                </div>
                <div className="space-y-0.5">
                  {group.members.map(member => {
                    const load = loadByActor.get(member.id) ?? 0
                    const isCur = selected?.id === member.id
                    return (
                      <button key={member.id} type="button" aria-current={isCur ? 'true' : undefined}
                        aria-label={t('查看 {0} 的工作', memberLabel(member))}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors"
                        style={{ background: isCur ? 'var(--accent-soft)' : 'transparent' }}
                        onClick={() => props.onSelect(member.id)}>
                        <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="size-7 shrink-0">
                          <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-[12.5px] font-medium text-foreground">{member.displayName}</span>
                            <span className={styles.loadNum} title={props.workloadsByActor.get(member.id)?.breakdown || undefined} data-over={load > 100 || undefined}>{load}%</span>
                          </div>
                          <div className="truncate text-[11px] text-muted">{member.jobs?.join(' · ') || (member.userId ? t('已绑定') : props.cloud ? t('待认领') : t('本地占位'))}</div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
      {props.isAdmin && props.cloud && (
        <MemberInvitesSection invites={props.invites} squads={squads} open={props.invitesOpen} copiedKey={props.copiedKey}
          onToggle={props.onToggleInvites} onCopy={props.onCopyInvite} />
      )}
    </div>
  )

  return (
    <ListDetailSplit pane={pane} seamless mobileDetail={reading} listHeader={listHeader} list={list} className="min-h-0 flex-1">
      {selected ? (
        <div className="flex h-full min-h-0 flex-col bg-[var(--surface-canvas)]">
          <header className={`flex h-11 shrink-0 items-center justify-between gap-2 pr-[var(--workspace-pad-x)] ${pane.collapsed ? 'pl-[var(--workspace-pad-x)]' : 'pl-2'}`}>
            <div className="flex min-w-0 items-center gap-2">
              {!pane.desktop && (
                <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={props.onBack}>
                  <ChevronLeft className="size-3.5" aria-hidden />{t('成员目录')}
                </Button>
              )}
              {pane.collapsed && <SeamlessPaneToggle pane={pane} />}
              <h2 ref={headingRef} tabIndex={-1} className="truncate text-[14px] font-semibold text-foreground outline-none">
                {memberLabel(selected)}
              </h2>
            </div>
            {props.isAdmin && !editing && (
              <Button type="button" size="xs" variant="outline" className="shrink-0 rounded-full" onClick={() => setEditing(true)}>
                <Pencil className="size-3" aria-hidden />{t('编辑资料')}
              </Button>
            )}
          </header>

          <div className={`grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden pb-4 pr-[var(--workspace-pad-x)] lg:grid-cols-[minmax(0,1fr)_288px] ${pane.collapsed ? 'pl-[var(--workspace-pad-x)]' : 'pl-2'}`}>
            <ScrollArea className="min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
              <div className="space-y-4 pr-1">
                {props.isAdmin && editing && <MemberProfile actor={selected} onClose={() => setEditing(false)} />}
                <HandoffInbox actorId={selected.id} />
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-muted">{t('版本投入与待办')}</h3>
                  <StaffingPanel actorId={selected.id} />
                </div>
              </div>
            </ScrollArea>

            <aside aria-label={t('成员资料与负荷')} className="flex min-h-0 flex-col overflow-hidden rounded-[18px] bg-[var(--table-tray-bg)]">
              <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ size: 0 }}>
              <div className={styles.inspectorSection}>
                <div className="flex items-center gap-2.5">
                  <Avatar size="md" variant="soft" color={selected.userId ? 'accent' : 'default'} className="shrink-0">
                    <Avatar.Fallback>{actorInitials(selected.displayName)}</Avatar.Fallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">{selected.displayName}</div>
                    <div className="truncate text-xs text-muted">{selected.email || t('未绑定邮箱')}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className={styles.statusPill} data-tone={selected.userId ? 'ok' : 'warn'}>
                    {selected.userId ? t('已绑定') : props.cloud ? t('待认领') : t('本地占位')}
                  </span>
                  <span className={styles.statusPill} data-tone={selected.role === 'owner' ? 'accent' : undefined}>
                    {selected.role === 'owner' ? t('所有者') : selected.role === 'admin' ? t('管理员') : t('成员')}
                  </span>
                </div>
              </div>

              <div className={styles.inspectorSection}>
                <div className={styles.sectionLabel} title={props.workloadsByActor.get(selected.id)?.breakdown || undefined}>
                  <span>{t('实时负荷')}</span><span className={styles.loadNum} data-over={metrics.load > 100 || undefined}>{metrics.load}%</span>
                </div>
                <div className={styles.loadTrack} style={{ maxWidth: 'none' }} aria-hidden>
                  <div className={styles.loadFill} data-over={metrics.load > 100 || undefined} data-zero={metrics.load === 0 || undefined} style={{ width: `${Math.min(100, metrics.load)}%` }} />
                </div>
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{t('负责需求')} {metrics.openIssues}</span>
                  <span>{t('待接交接')} {metrics.handoffs}</span>
                </div>
              </div>

              <div className={styles.inspectorSection}>
                <div className={styles.sectionLabel}>
                  <span>{t('所属小团队')}</span>
                  {props.isAdmin && <MemberSquadsPopover member={selected} hasSquads={squads.some(s => s.actorIds.includes(selected.id))} />}
                </div>
                <div className="flex flex-wrap gap-1">
                  {squads.filter(s => s.actorIds.includes(selected.id)).map(sq => (
                    <span key={sq.id} className={styles.prefixPill}>{sq.issuePrefix} · {sq.name}</span>
                  ))}
                  {squads.filter(s => s.actorIds.includes(selected.id)).length === 0 && <span className={styles.emptyCell}>{t('未加入小团队')}</span>}
                </div>
              </div>

              {props.isAdmin && selected.role !== 'owner' && (
                <div className={styles.inspectorSection}>
                  <div className={styles.sectionLabel}><span>{t('权限与账号操作')}</span></div>
                  <OptionSelect aria-label={t('调整 {0} 空间权限', selected.displayName)} className={styles.filterPill}
                    value={selected.role === 'admin' ? 'admin' : 'member'} options={ROLE_OPTIONS}
                    onChange={val => props.onRoleChange(selected.id, val === 'admin' ? 'admin' : 'member')} />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {props.cloud && !selected.userId && (
                      <Button type="button" size="xs" variant="outline" className="rounded-full" disabled={props.busy}
                        onClick={() => props.onExclusiveInvite(selected.id)}>
                        {props.copiedKey === `claim:${selected.id}` ? <Copy className="size-3" /> : <Link2 className="size-3" />}
                        <span>{t('专属邀请')}</span>
                      </Button>
                    )}
                    <Button type="button" size="xs" variant="ghost" className="rounded-full text-danger"
                      aria-label={t('移除 {0}', selected.displayName)} onClick={e => props.onRemove(e.currentTarget, selected)}>
                      <Trash2 className="size-3" aria-hidden /><span>{t('移除成员')}</span>
                    </Button>
                  </div>
                </div>
              )}
              </ScrollArea>
            </aside>
          </div>
        </div>
      ) : null}
    </ListDetailSplit>
  )
}
