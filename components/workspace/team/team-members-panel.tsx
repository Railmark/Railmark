'use client'

import { appLocale, t } from '@/lib/i18n'
import { UserPlus } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { Desk } from '@/lib/mygo'
import { usePageArchetype } from '@/lib/page-archetype'
import { cn, readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { useListPane } from '../shared/list-detail-split'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { InviteMemberDialog } from './invite-member-dialog'
import { MemberIslandView } from './member-island-view'
import { MemberStudioView, type MemberAccountFilter } from './member-studio-view'
import { MemberWork } from './member-work'
import { RemoveMemberDialog } from './remove-member-dialog'
import { computeActorWorkloads } from './workload-utils'
import styles from './team-members.module.scss'
import { TeamPageHeader } from './team-page-header'

export function TeamMembersPage({ embedded, active = true }: { embedded?: boolean, active?: boolean } = {}) {
  const archetype = usePageArchetype('members')
  const hasHeader = useHasWorkspaceHeader() && !!embedded
  const { user, teams, activeTeamId, actors, squads, invites, updateMemberRole, createInvite } = useTeamStore()
  const data = useWorkspace(s => s.data)
  const activeTeam = teams.find(item => item.id === activeTeamId)
  const cloud = activeTeam?.source === 'cloud'
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const humans = actors.filter(a => a.kind === 'human' && a.enabled)
  const [person, setPerson] = useState<number>()
  const [reading, setReading] = useState(false)
  const claimedCount = humans.filter(m => !!m.userId).length
  const unclaimedCount = humans.length - claimedCount
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<MemberAccountFilter>('all')
  const [squadFilter, setSquadFilter] = useState('all')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invitesOpen, setInvitesOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [updatingRoleId, setUpdatingRoleId] = useState<number>()
  const [removingTarget, setRemovingTarget] = useState<TeamActor>()
  const [error, setError] = useState('')
  const [copiedKey, setCopiedKey] = useState<string>()
  const inviteTriggerRef = useRef<HTMLElement | null>(null)
  const removeTriggerRef = useRef<HTMLElement | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const memberPrefix = useId()
  const search = useRef<HTMLInputElement>(null)
  const workTitle = useRef<HTMLHeadingElement>(null)
  const showStaffing = person === 0
  const activeMember = showStaffing ? undefined : (humans.find(a => a.id === person) ?? humans[0])
  const pane = useListPane('members', !!activeMember)

  useEffect(() => () => { if (copyTimerRef.current) clearTimeout(copyTimerRef.current) }, [])
  useLayoutEffect(() => {
    if (showStaffing) workTitle.current?.focus()
  }, [showStaffing])

  const workloadsByActor = useMemo(() => computeActorWorkloads(data), [data])
  const loadByActor = useMemo(() => {
    const map = new Map<number, number>()
    for (const [id, wl] of workloadsByActor) map.set(id, wl.percent)
    return map
  }, [workloadsByActor])

  const activeSquadFilter = squads.length >= 2 && squads.some(s => String(s.id) === squadFilter) ? squadFilter : 'all'
  const squadOptions = useMemo(() => ([
    { value: 'all', label: t('全部小团队') },
    ...squads.map(sq => ({ value: String(sq.id), label: `${sq.issuePrefix} · ${sq.name}` })),
  ]), [squads, appLocale])
  const selectedSquad = activeSquadFilter === 'all' ? undefined : squads.find(s => String(s.id) === activeSquadFilter)

  const keyword = query.trim().toLowerCase()
  const visibleHumans = humans.filter(m => {
    if (filter === 'claimed' && !m.userId) return false
    if (filter === 'unclaimed' && !!m.userId) return false
    if (selectedSquad && !selectedSquad.actorIds.includes(m.id)) return false
    if (!keyword) return true
    return [m.displayName, m.email, m.id, ...m.jobs ?? []].join(' ').toLowerCase().includes(keyword)
  })

  function restoreFocus(ref: HTMLElement | null): void {
    if (ref?.isConnected) ref.focus({ preventScroll: true })
    else document.getElementById('team-members-title')?.focus({ preventScroll: true })
  }

  async function copyInviteUrl(token: string, key: string): Promise<void> {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://railmark.app'
    const url = `${origin}/?invite=${token}`
    try {
      await Desk.copyText(url).catch(() => navigator.clipboard.writeText(url))
      setCopiedKey(key)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopiedKey(prev => prev === key ? undefined : prev), 1800)
    } catch (problem) { setError(readableError(problem)) }
  }

  async function issueExclusiveInvite(targetActorId: number): Promise<void> {
    if (busy) return
    setBusy(true); setError('')
    try {
      const squadIds = squads.filter(s => s.actorIds.includes(targetActorId)).map(s => s.id)
      const inv = await createInvite('member', targetActorId, squadIds)
      await copyInviteUrl(inv.token, `claim:${targetActorId}`)
    } catch (problem) { setError(readableError(problem)) } finally { setBusy(false) }
  }

  async function handleRoleChange(actorId: number, role: 'admin' | 'member'): Promise<void> {
    if (updatingRoleId !== undefined) return
    setUpdatingRoleId(actorId); setError('')
    try { await updateMemberRole(actorId, role) } catch (problem) { setError(readableError(problem)) } finally { setUpdatingRoleId(undefined) }
  }

  const actions = (
    <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
      {!embedded && (
        <Button id={`${memberPrefix}-planning`} type="button" size="xs" variant="outline" className="shrink-0 whitespace-nowrap rounded-full"
          onClick={() => setPerson(0)}>{t('人员与版本')}</Button>
      )}
      {isAdmin && (
        <Button type="button" size="xs" className="shrink-0 whitespace-nowrap rounded-full" onClick={event => {
          inviteTriggerRef.current = event.currentTarget; setInviteOpen(true)
        }}>
          <UserPlus aria-hidden="true" />{cloud ? t('邀请 / 添加成员') : t('添加成员')}
        </Button>
      )}
    </div>
  )

  if (showStaffing) {
    return (
      <div className={styles.pageRoot}>
        {hasHeader && <WorkspaceHeaderSlot active={active} actions={actions} />}
        <MemberWork headingRef={workTitle} onBack={() => setPerson(undefined)} />
      </div>
    )
  }

  const viewProps = {
    pane, humans, visibleHumans, selected: activeMember, reading, squads, invites, loadByActor, workloadsByActor,
    filter, claimedCount, unclaimedCount, query, squadFilter: activeSquadFilter, squadOptions,
    cloud, isAdmin, busy, invitesOpen, copiedKey, updatingRoleId, currentUserId: user?.id,
    searchRef: search, headingRef: workTitle,
    onFilterChange: setFilter,
    onQueryChange: setQuery,
    onSquadFilterChange: setSquadFilter,
    onSelect: (id: number) => { setPerson(id); setReading(true) },
    onBack: () => { setReading(false); if (archetype === 'island') setPerson(undefined) },
    onClearFilters: () => { setQuery(''); setFilter('all'); setSquadFilter('all'); search.current?.focus() },
    onToggleInvites: () => setInvitesOpen(prev => !prev),
    onCopyInvite: (token: string, key: string) => void copyInviteUrl(token, key),
    onRoleChange: (id: number, role: 'admin' | 'member') => void handleRoleChange(id, role),
    onExclusiveInvite: (id: number) => void issueExclusiveInvite(id),
    onRemove: (trigger: HTMLElement, target: TeamActor) => { removeTriggerRef.current = trigger; setRemovingTarget(target) },
  }

  return (
    <section aria-labelledby="team-members-title" className={cn(styles.pageRoot, !embedded && 'rm-enter space-y-3')}>
      {embedded ? <>
        <h2 id="team-members-title" tabIndex={-1} className="sr-only">{t('成员名册')}</h2>
        {hasHeader ? <WorkspaceHeaderSlot active={active} actions={actions} /> : <div className={styles.mobileToolbar}>{actions}</div>}
      </> : <TeamPageHeader headingId="team-members-title" title={t('成员')} actions={actions}
        meta={t('{0} 位成员 · {1} 已绑定 · {2} {3}', humans.length, claimedCount, unclaimedCount, cloud ? t('待认领') : t('本地占位'))} />}

      {error && <div className="px-4 pt-2"><ErrorLine message={error} /></div>}

      <div className="flex min-h-0 flex-1 flex-col">
        {archetype === 'island' ? <MemberIslandView {...viewProps} /> : <MemberStudioView {...viewProps} />}
      </div>

      <InviteMemberDialog open={inviteOpen} restoreFocus={() => restoreFocus(inviteTriggerRef.current)} onClose={() => setInviteOpen(false)} />

      {removingTarget && isAdmin && (
        <RemoveMemberDialog
          member={removingTarget}
          memberSquads={squads.filter(s => s.actorIds.includes(removingTarget.id))}
          pendingInvites={invites.filter(inv => inv.targetActorId === removingTarget.id)}
          restoreFocus={() => restoreFocus(removeTriggerRef.current)}
          onClose={() => setRemovingTarget(undefined)}
        />
      )}
    </section>
  )
}
