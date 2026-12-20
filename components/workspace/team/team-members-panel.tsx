'use client'

import { t } from '../../../lib/i18n'
import { Search, UserPlus, Users, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamActor } from '../../../lib/cloud/types'
import { Desk } from '../../../lib/mygo'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { ErrorLine } from '../../ui/form-parts'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { OptionSelect } from '../../ui/option-select'
import { Separator } from '../../ui/separator'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { EmptyPanel } from '../shared/empty-panel'
import { InviteMemberDialog } from './invite-member-dialog'
import { MemberDirectoryRow } from './member-directory-row'
import { MemberInvitesSection } from './member-invites-section'
import { MemberWork } from './member-work'
import { RemoveMemberDialog } from './remove-member-dialog'
import styles from './team-members.module.scss'
import { TeamPageHeader } from './team-page-header'

type MemberFilter = 'all' | 'claimed' | 'unclaimed'

export function TeamMembersPage() {
  const { user, teams, activeTeamId, actors, squads, invites, updateMemberRole, createInvite } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const cloud = activeTeam?.source === 'cloud'
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const humans = actors.filter(a => a.kind === 'human' && a.enabled)
  const me = humans.find(a => a.userId && a.userId === (cloud ? user?.id : 'local-owner'))
  const [person, setPerson] = useState<number>()
  const claimedCount = humans.filter(m => !!m.userId).length
  const unclaimedCount = humans.length - claimedCount

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<MemberFilter>('all')
  const [squadFilter, setSquadFilter] = useState('all')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invitesOpen, setInvitesOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [animateCards, setAnimateCards] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setAnimateCards(false), 700)
    return () => clearTimeout(timer)
  }, [])
  const [updatingRoleId, setUpdatingRoleId] = useState<number>()
  const [removingTarget, setRemovingTarget] = useState<TeamActor>()
  const [error, setError] = useState('')
  const [copiedKey, setCopiedKey] = useState<string>()
  const inviteTriggerRef = useRef<HTMLElement | null>(null)
  const removeTriggerRef = useRef<HTMLElement | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  const activeSquadFilter = squads.length >= 2 && squads.some(s => String(s.id) === squadFilter)
    ? squadFilter
    : 'all'
  const squadOptions = useMemo(() => ([
    { value: 'all', label: t('全部小团队') },
    ...squads.map(sq => ({ value: String(sq.id), label: `${sq.issuePrefix} · ${sq.name}` })),
  ]), [squads])
  const selectedSquad = activeSquadFilter === 'all'
    ? undefined
    : squads.find(s => String(s.id) === activeSquadFilter)

  const keyword = query.trim().toLowerCase()
  const visibleHumans = humans.filter(m => {
    if (filter === 'claimed' && !m.userId) return false
    if (filter === 'unclaimed' && !!m.userId) return false
    if (selectedSquad && !selectedSquad.actorIds.includes(m.id)) return false
    if (!keyword) return true
    return [m.displayName, m.email, m.id, ...m.jobs ?? []].join(' ').toLowerCase().includes(keyword)
  })

  function restoreInviteFocus(): void {
    if (inviteTriggerRef.current?.isConnected) inviteTriggerRef.current.focus({ preventScroll: true })
    else document.getElementById('team-members-title')?.focus({ preventScroll: true })
  }

  function restoreRemoveFocus(): void {
    if (removeTriggerRef.current?.isConnected) removeTriggerRef.current.focus({ preventScroll: true })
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
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  async function issueExclusiveInvite(targetActorId: number): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const squadIds = squads.filter(s => s.actorIds.includes(targetActorId)).map(s => s.id)
      const inv = await createInvite('member', targetActorId, squadIds)
      await copyInviteUrl(inv.token, `claim:${targetActorId}`)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  async function handleRoleChange(actorId: number, role: 'admin' | 'member'): Promise<void> {
    if (updatingRoleId !== undefined) return
    setUpdatingRoleId(actorId)
    setError('')
    try {
      await updateMemberRole(actorId, role)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setUpdatingRoleId(undefined)
    }
  }

  const selected = humans.find(a => a.id === person)
  if (person === 0 || selected) return <MemberWork actor={selected} onBack={() => setPerson(undefined)} />

  const hasFilters = keyword.length > 0 || filter !== 'all' || activeSquadFilter !== 'all'

  return (
    <section aria-labelledby="team-members-title" className="@container rm-enter space-y-3.5">
      <TeamPageHeader
        headingId="team-members-title"
        title={t('成员')}
        meta={t('{0} 位成员 · {1} 已绑定 · {2} {3}', humans.length, claimedCount, unclaimedCount, cloud ? t('待认领') : t('本地占位'))}
        actions={<>
          {me && <Button type="button" size="sm" variant="outline" onClick={() => setPerson(me.id)}>{t('我的工作')}</Button>}
          <Button type="button" size="sm" variant="outline" onClick={() => setPerson(0)}>{t('人员与版本')}</Button>
          {isAdmin && (
            <Button
              type="button"
              size="sm"
              onClick={event => {
                inviteTriggerRef.current = event.currentTarget
                setInviteOpen(true)
              }}
            >
              <UserPlus aria-hidden="true" />{cloud ? t('邀请 / 添加成员') : t('添加成员')}
            </Button>
          )}
        </>}
      />

      <ErrorLine message={error} />

      <div className={styles.toolbarBand}>
        <Tabs value={filter} onValueChange={v => setFilter(v as MemberFilter)} className="w-full @min-[48rem]:w-auto">
          <TabsList aria-label={t('成员账号状态筛选')} className="w-full @min-[48rem]:w-fit">
            <TabsTrigger value="all" className="flex-1 @min-[48rem]:flex-initial">{t('全部 (')}{humans.length})</TabsTrigger>
            <TabsTrigger value="claimed" className="flex-1 @min-[48rem]:flex-initial">{t('已绑定 (')}{claimedCount})</TabsTrigger>
            <TabsTrigger value="unclaimed" className="flex-1 @min-[48rem]:flex-initial">{cloud ? t('待认领') : t('本地占位')} ({unclaimedCount})</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[48rem]:justify-end">
          {squads.length >= 2 && (
            <OptionSelect
              aria-label={t('按小团队筛选')}
              className="w-40 shrink-0"
              value={activeSquadFilter}
              options={squadOptions}
              onChange={setSquadFilter}
            />
          )}
          <InputGroup variant="secondary" className="w-full min-w-0 flex-1 @min-[48rem]:w-56 @min-[48rem]:flex-initial">
            <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
            <InputGroupInput
              aria-label={t('搜索成员')}
              placeholder={t('姓名、岗位、邮箱或编号')}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {query.trim().length > 0 && (
              <InputGroupAddon align="inline-end">
                <Button type="button" size="icon-xs" variant="ghost" aria-label={t('清空成员搜索')} onClick={() => setQuery('')}>
                  <X aria-hidden="true" className="size-3.5" />
                </Button>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>
      </div>

      <Card variant="default" className={cn(styles.directoryCard, 'max-w-[96rem] gap-0 overflow-hidden border p-0')}>
        {!visibleHumans.length ? (
          <div className="p-6">
            <EmptyPanel
              variant="inline"
              surface="outline"
              icon={<Users className="size-4" />}
              title={humans.length ? t('没有匹配的成员') : t('还没有团队成员')}
              body={humans.length ? t('调整搜索词或筛选条件查看全部成员。') : t('添加占位成员后，可以安排版本投入。')}
              action={humans.length && hasFilters ? (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    setQuery('')
                    setFilter('all')
                    setSquadFilter('all')
                  }}
                >
                  {t('查看全部成员')}
                </Button>
              ) : undefined}
            />
          </div>
        ) : (
          <>
            <div aria-hidden="true" className={styles.tableHeader}>
              <span>{t('成员')}</span>
              <span>{t('所属小团队')}</span>
              <span>{t('状态')}</span>
              <span className="flex items-center justify-between gap-2">
                <span>{t('角色')}</span>
                {visibleHumans.some(m => isAdmin && m.role !== 'owner') && <span>{t('操作')}</span>}
              </span>
            </div>
            <Separator className="hidden @min-[48rem]:block" />
            <div role="list" className="divide-y divide-border">
              {visibleHumans.map((member, index) => (
                <MemberDirectoryRow
                  key={member.id}
                  member={member}
                  onOpen={() => setPerson(member.id)}
                  index={index}
                  animate={animateCards}
                  squads={squads.filter(s => s.actorIds.includes(member.id))}
                  cloud={cloud}
                  isAdmin={isAdmin}
                  isSelf={!!member.userId && member.userId === user?.id && !member.displayName.startsWith(t('我'))}
                  busy={busy}
                  updatingRole={updatingRoleId === member.id}
                  removing={removingTarget?.id === member.id}
                  copied={copiedKey === `claim:${member.id}`}
                  onRoleChange={(id, role) => void handleRoleChange(id, role)}
                  onExclusiveInvite={id => void issueExclusiveInvite(id)}
                  onRemove={(trigger, target) => {
                    removeTriggerRef.current = trigger
                    setRemovingTarget(target)
                  }}
                />
              ))}
            </div>
          </>
        )}
      </Card>

      {isAdmin && cloud && (
        <MemberInvitesSection
          invites={invites}
          squads={squads}
          open={invitesOpen}
          copiedKey={copiedKey}
          onToggle={() => setInvitesOpen(prev => !prev)}
          onCopy={(token, key) => void copyInviteUrl(token, key)}
        />
      )}

      <InviteMemberDialog open={inviteOpen} restoreFocus={restoreInviteFocus} onClose={() => setInviteOpen(false)} />

      {removingTarget && isAdmin && <RemoveMemberDialog
        member={removingTarget}
        memberSquads={squads.filter(s => s.actorIds.includes(removingTarget.id))}
        pendingInvites={invites.filter(inv => inv.targetActorId === removingTarget.id)}
        restoreFocus={restoreRemoveFocus}
        onClose={() => setRemovingTarget(undefined)}
      />}
    </section>
  )
}
